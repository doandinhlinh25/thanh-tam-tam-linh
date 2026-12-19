import { HttpError } from "@saas/http";

/** Timeout, bounded JSON and safe error semantics for trusted service calls. */
export async function servicePost(url: string, token: string, body: unknown, proof: Record<string, string> = {}) {
  if (!token || token.length < 32) throw new HttpError(503, "SERVICE_CONFIGURATION_INVALID", "Thiếu cấu hình dịch vụ");
  let response: Response;
  try {
    response = await fetch(url, { method: "POST", redirect: "error", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", ...proof }, body: JSON.stringify(body), signal: AbortSignal.timeout(4000) });
  } catch (error) {
    const timedOut = (error as Error).name === "TimeoutError";
    throw new HttpError(timedOut ? 504 : 503, timedOut ? "DEPENDENCY_TIMEOUT" : "DEPENDENCY_UNAVAILABLE", "Dịch vụ phụ thuộc chưa sẵn sàng");
  }
  let data: any;
  const reader = response.body?.getReader();
  try {
    if (!reader) throw new Error();
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.length;
      if (bytes > 65536) throw new Error();
      chunks.push(part.value);
    }
    data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch (error) {
    if (["TimeoutError", "AbortError"].includes((error as Error).name)) throw new HttpError(504, "DEPENDENCY_TIMEOUT", "Dịch vụ phụ thuộc phản hồi quá hạn");
    throw new HttpError(502, "DEPENDENCY_RESPONSE_INVALID", "Phản hồi dịch vụ không hợp lệ");
  }
  finally { await reader?.cancel().catch(() => undefined); }
  if (!response.ok) {
    if (response.status === 401 && data?.reasonCode === "SESSION_INVALID") throw new HttpError(401, "SESSION_INVALID", "Vui lòng đăng nhập lại");
    if (response.status === 403 && data?.reasonCode === "CSRF_INVALID") throw new HttpError(403, "CSRF_INVALID", "CSRF token không hợp lệ");
    throw new HttpError(503, "DEPENDENCY_UNAVAILABLE", "Dịch vụ phụ thuộc chưa sẵn sàng");
  }
  if (!data || typeof data !== "object" || Array.isArray(data) || data.code !== "success" || !data.data || typeof data.data !== "object") throw new HttpError(502, "DEPENDENCY_RESPONSE_INVALID", "Phản hồi dịch vụ không hợp lệ");
  return data.data;
}
