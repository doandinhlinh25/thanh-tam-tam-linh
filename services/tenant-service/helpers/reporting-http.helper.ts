import { ServiceError } from "./error.helper";

/** Bounded server-to-server call. A malformed or failed credential response is a dependency error. */
export async function reportingPost(base: string | undefined, path: string, secret: string | undefined, body: unknown, headers: Record<string, string> = {}, timeoutMs = 3000) {
  if (!base || !secret || secret.length < 32) throw new ServiceError("Thiếu cấu hình service!", 503, "DEPENDENCY_UNAVAILABLE");
  let response: Response;
  try {
    response = await fetch(new URL(path, base), { method: "POST", signal: AbortSignal.timeout(timeoutMs),
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + secret, ...headers }, body: JSON.stringify(body) });
  } catch { throw new ServiceError("Service không sẵn sàng!", 503, "DEPENDENCY_UNAVAILABLE"); }
  let value: any;
  try { value = await response.json(); } catch { throw new ServiceError("Phản hồi service không hợp lệ!", 503, "DEPENDENCY_UNAVAILABLE"); }
  if (!response.ok) {
    if ([401, 403, 404].includes(response.status) && value.reasonCode === "SESSION_INVALID")
      throw new ServiceError("Phiên không còn hiệu lực!", 401, "SESSION_INVALID");
    throw new ServiceError("Service không sẵn sàng!", 503, "DEPENDENCY_UNAVAILABLE");
  }
  if (value.code !== "success" || !value.data || typeof value.data !== "object")
    throw new ServiceError("Phản hồi service không hợp lệ!", 503, "DEPENDENCY_UNAVAILABLE");
  return value.data;
}
