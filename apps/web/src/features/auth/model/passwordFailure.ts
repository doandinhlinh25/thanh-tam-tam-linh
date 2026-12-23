import { AuthError } from "../api/authApi";

export function describeRateLimit(error: unknown): string | undefined {
  if (!(error instanceof AuthError) || error.status !== 429) return undefined;
  const minutes = error.retryAfter ? Math.ceil(error.retryAfter / 60) : undefined;
  return minutes ? `Bạn đã thử quá nhiều lần. Hãy thử lại sau khoảng ${minutes} phút.` : "Bạn đã thử quá nhiều lần. Hãy thử lại sau ít phút.";
}

/** A result replaces the form, so move focus to it: screen readers miss a region that appears filled. */
export const focusResult = (node: HTMLElement | null) => node?.focus();
