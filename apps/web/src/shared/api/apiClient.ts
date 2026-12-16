import { ApiError } from "./apiError";
import { sendHttp, isAborted, type HttpOptions } from "./httpTransport";

type ApiSuccess<T> = { successful: true; data: T; error: null };
type ApiFailure = { successful: false; data: null; error: { errorCode: string; errorMessage: string; fieldErrors: Record<string, string> } };
type ApiEnvelope<T> = ApiSuccess<T> | ApiFailure;

export type ApiClientOptions = HttpOptions;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}


function parseEnvelope<T>(value: unknown, status: number): ApiEnvelope<T> {
  if (!isRecord(value) || typeof value.successful !== "boolean") {
    throw new ApiError("Phản hồi máy chủ không đúng định dạng.", "invalid-response", status);
  }
  if (value.successful) {
    if (!("data" in value) || value.error !== null) {
      throw new ApiError("Phản hồi thành công không đúng định dạng.", "invalid-response", status);
    }
    return value as ApiSuccess<T>;
  }
  if (value.data !== null || !isRecord(value.error)
    || typeof value.error.errorCode !== "string"
    || typeof value.error.errorMessage !== "string"
    || !isRecord(value.error.fieldErrors)
    || !Object.values(value.error.fieldErrors).every((error) => typeof error === "string")) {
    throw new ApiError("Phản hồi lỗi không đúng định dạng.", "invalid-response", status);
  }
  return value as ApiFailure;
}

/**
 * Makes a credentialed public-gateway request using only the shared response envelope.
 * Preserves business failures at any HTTP status; cancellation has kind "aborted".
 */
export async function requestApi<T>(path: string, init: RequestInit = {}, options: ApiClientOptions = {}): Promise<T> {
  const response = await sendHttp(path, init, options);

  let envelope: ApiEnvelope<T>;
  try {
    const payload: unknown = await response.json();
    envelope = parseEnvelope<T>(payload, response.status);
  } catch (error) {
    if (isAborted(error, init.signal)) {
      throw new ApiError("Yêu cầu đã bị hủy.", "aborted", response.status);
    }
    if (!response.ok) {
      throw new ApiError(`Yêu cầu thất bại (HTTP ${response.status}).`, "http", response.status);
    }
    if (error instanceof ApiError) throw error;
    throw new ApiError("Dịch vụ trả về dữ liệu không đọc được.", "invalid-response", response.status);
  }
  if (!envelope.successful) {
    throw new ApiError(envelope.error.errorMessage, "api", response.status, envelope.error.errorCode, envelope.error.fieldErrors);
  }
  if (!response.ok) throw new ApiError(`Yêu cầu thất bại (HTTP ${response.status}).`, "http", response.status);
  return envelope.data;
}
