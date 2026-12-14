/** Cancellation is distinct from failures; callers can suppress obsolete-request feedback. */
export type ApiErrorKind = "network" | "http" | "api" | "invalid-response" | "aborted";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly kind: ApiErrorKind,
    readonly status?: number,
    readonly errorCode?: string,
    readonly fieldErrors: Record<string, string> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }
}
