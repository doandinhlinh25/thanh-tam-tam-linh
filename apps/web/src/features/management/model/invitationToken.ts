/**
 * The token from an invitation link, kept in memory only. It survives the trip to the login page
 * inside this tab and is never written to storage, logs or the address bar.
 */
let pending = "";

export const invitationPath = "/accept-invitation";

export function captureInvitationToken(location: { hash: string; pathname: string }, replace: (url: string) => void): string {
  const found = /^#token=([A-Za-z0-9_-]{43})$/.exec(location.hash);
  if (found) pending = found[1];
  if (location.hash) replace(location.pathname);
  return pending;
}
export const pendingInvitation = () => pending;
export const clearInvitation = () => { pending = ""; };
