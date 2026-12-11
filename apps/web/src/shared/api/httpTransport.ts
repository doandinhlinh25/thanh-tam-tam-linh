import { ApiError } from "./apiError";
import { resolveGatewayOrigin } from "./gatewayConfig";

export interface HttpOptions { baseUrl?: string; fetcher?: typeof fetch }

/** Recognizes fetch and body-read cancellation, including custom signal reasons. */
export function isAborted(error: unknown, signal?: AbortSignal | null): boolean {
  return signal?.aborted === true || (typeof error === "object" && error !== null && "name" in error && error.name === "AbortError");
}

/** Sends only credentialed requests on the configured public gateway origin. */
export async function sendHttp(path: string, init: RequestInit = {}, options: HttpOptions = {}): Promise<Response> {
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) {
    throw new ApiError("Đường dẫn API phải là đường dẫn tương đối trên gateway.", "invalid-response");
  }
  let url: URL;
  try {
    const base = new URL(resolveGatewayOrigin(options.baseUrl ?? import.meta.env.VITE_PUBLIC_API_BASE_URL, window.location.origin));
    url = new URL(path, base);
    if (!["https:", "http:"].includes(base.protocol) || base.username || base.password || url.origin !== base.origin) throw new Error();
  } catch { throw new ApiError("Địa chỉ gateway không hợp lệ.", "invalid-response"); }
  if (init.signal?.aborted) throw new ApiError("Yêu cầu đã bị hủy.", "aborted");
  try {
    return await (options.fetcher ?? fetch)(url, { ...init, credentials: "include", redirect: "error" });
  } catch (error) {
    if (isAborted(error, init.signal)) throw new ApiError("Yêu cầu đã bị hủy.", "aborted");
    throw new ApiError("Không thể kết nối dịch vụ. Vui lòng thử lại.", "network");
  }
}
