/** Fixture-only decoder; normal Auth API responses remain strict JSON. */
export const MAX_GATEWAY_TEST_RESPONSE_BYTES = 64 * 1024;

export function decodeGatewayTestResponse(data, status, { nonJsonStatuses = [] } = {}) {
  if (!Array.isArray(nonJsonStatuses) || nonJsonStatuses.some((code) => ![502, 503, 504].includes(code)))
    throw new Error("Only expected upstream failure statuses may allow non-JSON bodies");
  if (Buffer.byteLength(data, "utf8") > MAX_GATEWAY_TEST_RESPONSE_BYTES)
    throw new Error("Gateway fixture response exceeds size limit");
  try {
    return { body: data ? JSON.parse(data) : null, bodyFormat: data ? "json" : "empty" };
  } catch {
    if (nonJsonStatuses.includes(status)) return { body: null, bodyFormat: "non-json" };
    throw new Error("Expected JSON or empty gateway response");
  }
}
