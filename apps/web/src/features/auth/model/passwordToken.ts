/**
 * The token from a set-password or reset-password link, kept in memory only and removed from the
 * address bar at once. It is never written to storage or logs.
 */
let pending = "";

/** Turn on once the server can send email; until then nobody could receive a reset link. */
export const passwordEmailAvailable: boolean = false;
export const forgotPasswordPath = "/forgot-password";
export const resetPasswordPath = "/reset-password";

export function capturePasswordToken(location: { hash: string; pathname: string }, replace: (url: string) => void): string {
  if (location.hash) {
    // A newer link always wins, and a damaged one must not fall back to an older token.
    pending = /^#token=([A-Za-z0-9_-]{43})$/.exec(location.hash)?.[1] ?? "";
    replace(location.pathname);
  }
  return pending;
}
export const clearPasswordToken = () => { pending = ""; };
