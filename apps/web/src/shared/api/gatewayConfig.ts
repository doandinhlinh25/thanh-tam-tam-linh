/** Resolves an optional public origin; contains no browser globals or secrets. */
export function resolveGatewayOrigin(value: string | undefined, fallbackOrigin: string): string {
  const raw = value?.trim() || fallbackOrigin.trim();
  if (/[\s\\?#]/.test(raw)) throw new Error("Gateway must be a public HTTP(S) origin without a path or credentials.");
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error("Gateway origin is invalid."); }
  if (!["http:", "https:"].includes(url.protocol) || !url.hostname || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Gateway must be a public HTTP(S) origin without a path or credentials.");
  }
  return url.origin;
}
