import { performance } from "node:perf_hooks";
import { PUBLIC_READ, PUBLIC_ERRORS, PublicReadErrorCode } from "../configs/public-tenant-course.config";
import { PublicReadError } from "../exceptions/public-tenant-course.exception";
import { ServiceError } from "./error.helper";

/** Request-local monotonic budget. All owned operations share its abort signal. */
export class PublicReadBudget {
  private readonly deadline: number;
  private readonly controller = new AbortController();
  private readonly timer: ReturnType<typeof setTimeout>;
  readonly signal = this.controller.signal;

  /** @param timeoutMs Maximum total duration, bounded by the public contract. */
  constructor(timeoutMs: number = PUBLIC_READ.timeoutMs) {
    this.deadline = performance.now() + timeoutMs;
    this.timer = setTimeout(() => this.cancel(), timeoutMs);
    this.timer.unref();
  }

  /** @returns Remaining whole milliseconds. @throws PublicReadError on expiry/disconnect. */
  remaining(): number {
    if (this.signal.aborted || performance.now() >= this.deadline) {
      this.cancel();
      throw new PublicReadError("DEPENDENCY_UNAVAILABLE");
    }
    return Math.max(1, Math.floor(this.deadline - performance.now()));
  }
  /** Abort owned work on timeout or client disconnect. */
  cancel(): void { this.controller.abort(); }
  /** Release the deadline timer after all work has settled. */
  close(): void { clearTimeout(this.timer); }
}

/** @param error Unknown boundary failure. @returns A safe public error, preserving explicit codes only. */
export function publicReadFailure(error: unknown): PublicReadError {
  if (error instanceof PublicReadError) return error;
  if (error instanceof ServiceError) {
    if (error.status === 401 && error.reasonCode === "SESSION_INVALID") return new PublicReadError("SESSION_INVALID");
    if (error.status === 503 && error.reasonCode && Object.hasOwn(PUBLIC_ERRORS, error.reasonCode))
      return new PublicReadError(error.reasonCode as PublicReadErrorCode);
    return new PublicReadError("AUTH_RESPONSE_INVALID");
  }
  return new PublicReadError("INTERNAL_ERROR");
}
