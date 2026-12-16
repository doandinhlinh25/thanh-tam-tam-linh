"""Stop a test-owned Redis process at entry to an armed AOF fsync syscall.

Linux x86_64 only. The marker proves a sync syscall was about to run; a
process crash does not discard the host kernel's page cache.
"""

import ctypes
import os
import signal
import sys


class Registers(ctypes.Structure):
    """Linux x86_64 user_regs_struct."""

    _fields_ = [(name, ctypes.c_ulonglong) for name in (
        "r15 r14 r13 r12 rbp rbx r11 r10 r9 r8 rax rcx rdx rsi rdi "
        "orig_rax rip cs eflags rsp ss fs_base gs_base ds es fs gs"
    ).split()]


libc = ctypes.CDLL(None, use_errno=True)
libc.ptrace.restype = ctypes.c_long


def trace(request, pid, address=0, data=0):
    """Issue a ptrace request or surface the actual kernel error."""
    ctypes.set_errno(0)
    result = libc.ptrace(ctypes.c_uint(request), ctypes.c_uint(pid),
                         ctypes.c_void_p(address), ctypes.c_void_p(data))
    if result == -1 and ctypes.get_errno():
        raise OSError(ctypes.get_errno(), os.strerror(ctypes.get_errno()))
    return result


def main():
    """Trace only the child launched with the supplied sandbox arguments."""
    arm, evidence = sys.argv[1:3]
    command = sys.argv[3:]
    if not command or os.uname().machine != "x86_64":
        raise ValueError("x86_64 sandbox command required")
    signal.alarm(90)
    child = os.fork()
    if child == 0:
        trace(0, 0)  # PTRACE_TRACEME
        os.kill(os.getpid(), signal.SIGSTOP)
        os.execv(command[0], command)
    _, status = os.waitpid(child, 0)
    if not os.WIFSTOPPED(status):
        raise RuntimeError("Redis child did not enter tracing")
    trace(0x4200, child, 0, 1 | 8 | (1 << 20))  # SYSGOOD, TRACECLONE, EXITKILL
    trace(24, child)  # PTRACE_SYSCALL
    while True:
        tid, status = os.waitpid(-1, 0x40000000)  # __WALL includes Redis threads
        if os.WIFEXITED(status) or os.WIFSIGNALED(status):
            if tid == child:
                raise RuntimeError("Redis exited before the armed AOF sync")
            continue
        stop = os.WSTOPSIG(status)
        if stop == (signal.SIGTRAP | 0x80):
            regs = Registers()
            trace(12, tid, 0, ctypes.addressof(regs))  # PTRACE_GETREGS
            if regs.orig_rax in (74, 75) and regs.rax == (1 << 64) - 38 and os.path.exists(arm):
                try:
                    fd_path = f"/proc/{tid}/fd/{regs.rdi}"
                    target = os.readlink(fd_path)
                    size = os.stat(fd_path).st_size
                    with open(arm, encoding="ascii") as armed:
                        baseline = int(armed.read())
                    if target.endswith(".incr.aof") and size > baseline:
                        with open(evidence, "x", encoding="utf-8") as output:
                            output.write(f"{regs.orig_rax}\n{size}\n{baseline}\n")
                        os.kill(child, signal.SIGKILL)
                        while True:
                            reaped, _ = os.waitpid(-1, 0x40000000)
                            if reaped == child:
                                return
                except FileNotFoundError:
                    pass
            trace(24, tid)
        elif stop in (signal.SIGTRAP, signal.SIGSTOP):
            trace(24, tid)
        else:
            trace(24, tid, 0, stop)


if __name__ == "__main__":
    main()
