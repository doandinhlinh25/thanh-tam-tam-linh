"""Verify the isolated D03 Compose target; retain its volume and private ACL file."""

import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import socket
import subprocess
import sys
import time
import uuid


def command(connection, *arguments):
    """Execute a Redis command and decode its RESP2 response on this connection."""
    encoded = [str(argument).encode() for argument in arguments]
    connection.write(b"*%d\r\n" % len(encoded) + b"".join(
        b"$%d\r\n" % len(argument) + argument + b"\r\n" for argument in encoded))
    connection.flush()
    return response(connection)


def response(connection):
    """Read one RESP2 reply, including nested stream responses."""
    line = connection.readline()
    if not line.endswith(b"\r\n"):
        raise ConnectionError("Incomplete Redis response")
    kind, value = line[:1], line[1:-2]
    if kind == b"-":
        raise PermissionError(value.decode())
    if kind == b"+":
        return value.decode()
    if kind == b":":
        return int(value)
    if kind == b"$":
        size = int(value)
        if size < 0:
            return None
        data = connection.read(size + 2)
        if len(data) != size + 2:
            raise ConnectionError("Incomplete Redis bulk response")
        return data[:-2].decode()
    if kind == b"*":
        return [response(connection) for _ in range(max(0, int(value)))]
    raise ValueError("Unexpected Redis response type")


def connect(role, password):
    """Authenticate a dedicated physical connection for the requested role."""
    sock = socket.create_connection(("127.0.0.1", 16395), timeout=3)
    connection = sock.makefile("rwb")
    sock.close()
    command(connection, "AUTH", role, password)
    return connection


def denied(connection, *arguments):
    """Require an ACL denial without accepting unrelated server failures."""
    try:
        command(connection, *arguments)
    except PermissionError as error:
        if "NOPERM" in str(error):
            return
        raise
    raise AssertionError("Expected Redis ACL denial")


def publication_script(compose_path):
    """Read the production Lua script so target checks follow the deployed publisher."""
    repository = Path(compose_path).resolve().parents[2]
    source = repository / "services/document-service/src/main/java/com/linh/document/services/queue/impl/TerminalStreamPublisher.java"
    declaration = source.read_text(encoding="utf-8").split("private static final String PUBLISH_SCRIPT =", 1)[1]
    declaration = declaration.split(";\n    private final", 1)[0]
    return "".join(json.loads(literal) for literal in re.findall(r'"(?:\\.|[^"\\])*"', declaration))


def verify(passwords, script):
    """Check delegated terminal publication, same-connection durability and isolation."""
    with connect("publisher", passwords["publisher"]) as publisher, connect("worker", passwords["worker"]) as worker:
        keys = ("document-terminal:published:fixture", "document-ingestion-dlq")
        assert command(publisher, "EVAL", script, 2, *keys, "fixture", "minimal") == 1
        assert command(publisher, "EVAL", script, 2, *keys, "fixture", "minimal") == 1
        assert command(publisher, "WAITAOF", 1, 0, 3000)[0] == 1
        denied(worker, "XADD", "document-ingestion-dlq", "*", "identity", "forbidden")
        denied(worker, "XRANGE", "document-ingestion-dlq", "-", "+")
        denied(worker, "CONFIG", "GET", "*")
        denied(publisher, "XRANGE", "document-ingestion-dlq", "-", "+")
    with connect("operator", passwords["operator"]) as operator:
        assert len(command(operator, "XRANGE", "document-ingestion-dlq", "-", "+")) == 1
        denied(operator, "XACK", "document-ingestion", "group", "0-0")


def main():
    """Start and restart only a uniquely named Compose project in the approved root."""
    root = Path(os.environ["D03_REDIS_TARGET_ROOT"]).resolve(strict=True)
    project = "d03-target-" + uuid.uuid4().hex
    directory = root / project
    directory.mkdir()
    passwords = {role: secrets.token_hex(32) for role in ("worker", "publisher", "operator")}
    acl = directory / "users.acl"
    rules = ["user default off"]
    permissions = {
        "worker": "+ping +hello +client|setinfo +xreadgroup +xack +xpending +xclaim +xautoclaim +xrange ~document-ingestion",
        "publisher": "+ping +hello +client|setinfo +eval +exists +set +xadd +waitaof ~document-terminal:published:* ~document-ingestion-dlq",
        "operator": "+ping +hello +client|setinfo +xrange ~document-ingestion-dlq",
    }
    for role, password in passwords.items():
        digest = hashlib.sha256(password.encode()).hexdigest()
        rules.append(f"user {role} on #{digest} -@all {permissions[role]}")
    acl.write_text("\n".join(rules) + "\n", encoding="ascii")
    environment = dict(os.environ, D03_REDIS_ACL_FILE=str(acl), D03_REDIS_PORT="16395")
    compose = ["docker", "compose", "-f", sys.argv[1], "-p", project]
    try:
        subprocess.run(compose + ["up", "-d", "--pull", "never", "--no-build"], env=environment,
                       check=True, timeout=60, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for cycle in range(2):
            for attempt in range(60):
                try:
                    with connect("worker", passwords["worker"]) as worker:
                        assert command(worker, "PING") == "PONG"
                    break
                except (OSError, ConnectionError):
                    time.sleep(0.5)
            else:
                raise RuntimeError("Redis target did not become ready")
            if cycle == 0:
                verify(passwords, publication_script(sys.argv[1]))
                subprocess.run(compose + ["restart", "redis"], env=environment, check=True, timeout=60,
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            else:
                with connect("operator", passwords["operator"]) as operator:
                    assert len(command(operator, "XRANGE", "document-ingestion-dlq", "-", "+")) == 1
                with connect("worker", passwords["worker"]) as worker:
                    denied(worker, "XRANGE", "document-ingestion-dlq", "-", "+")
        print(f"PASS target={project}; ACL and AOF retained after restart")
    finally:
        subprocess.run(compose + ["stop"], env=environment, timeout=30,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


if __name__ == "__main__":
    main()
