import { isIP } from "node:net";

/** Chỉ tin địa chỉ peer Kong cụ thể; không tin subnet, số hop hay header từ client. */
export const getTrustedProxy = (value = process.env.AUTH_TRUSTED_PROXY_CIDRS): false | string[] => {
  if (!value?.trim()) return false;
  const peers = value.split(",").map((peer) => peer.trim());
  for (const peer of peers) {
    const [address, prefix, ...extra] = peer.split("/");
    const family = isIP(address);
    const bits = family === 4 ? "32" : "128";
    if (!family || extra.length || (prefix !== undefined && prefix !== bits) ||
        address === "0.0.0.0" || address === "::") {
      throw new Error("AUTH_TRUSTED_PROXY_CIDRS chỉ chấp nhận IP proxy cụ thể (/32 hoặc /128)!");
    }
  }
  return [...new Set(peers)];
};
