import { PUBLIC_ERRORS, PublicReadErrorCode } from "../configs/public-tenant-course.config";

/** A public read failure whose code and message are safe to serialize. */
export class PublicReadError extends Error {
  /** @param code Contract error category. @param fieldErrors Safe field descriptions. */
  constructor(readonly code: PublicReadErrorCode, readonly fieldErrors: Record<string, string> = {}) {
    super(PUBLIC_ERRORS[code].message);
  }
}
