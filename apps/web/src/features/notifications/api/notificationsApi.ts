import { ApiError } from "../../../shared/api/apiError";
import { isAborted, sendHttp, type HttpOptions } from "../../../shared/api/httpTransport";
import {
  NotificationError,
  type DescribedNotificationError,
  type NotificationItem,
  type NotificationType,
  type NotificationsListParams,
  type NotificationsPageData,
} from "./notificationsApi.types";

const NOTIFICATION_ID_RE = /^[a-f0-9]{64}$/;
const NOTIFICATION_TYPES: readonly NotificationType[] = [
  "document.completed",
  "document.failed",
  "document.deleted",
  "tenant.invitation",
];

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isNonEmptyText = (v: unknown): v is string =>
  typeof v === "string" && v.length > 0;
const isNullableText = (v: unknown): v is string | null =>
  v === null || isNonEmptyText(v);

function decodeFieldErrors(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === "string") result[k] = v;
  }
  return result;
}

function invalidResponse(status?: number) {
  return new NotificationError(
    "Phản hồi dịch vụ thông báo không đúng định dạng.",
    "invalid-response",
    status,
  );
}

function decodeNotification(value: unknown, status: number): NotificationItem {
  if (!isRecord(value)) throw invalidResponse(status);
  const {
    id,
    type,
    message,
    tenantId,
    courseId,
    resourceId,
    occurredAt,
    createdAt,
    read,
    readAt,
  } = value;
  if (
    typeof id !== "string" ||
    !NOTIFICATION_ID_RE.test(id) ||
    typeof type !== "string" ||
    !(NOTIFICATION_TYPES as readonly string[]).includes(type) ||
    typeof message !== "string" ||
    !isNonEmptyText(tenantId) ||
    !isNullableText(courseId) ||
    !isNonEmptyText(resourceId) ||
    !isNonEmptyText(occurredAt) ||
    !isNonEmptyText(createdAt) ||
    typeof read !== "boolean" ||
    !isNullableText(readAt)
  ) {
    throw invalidResponse(status);
  }
  return {
    id,
    type: type as NotificationType,
    message,
    tenantId,
    courseId,
    resourceId,
    occurredAt,
    createdAt,
    read,
    readAt,
  };
}

function decodePage(value: unknown, status: number): NotificationsPageData {
  if (!isRecord(value) || !Array.isArray(value.items)) {
    throw invalidResponse(status);
  }
  if (value.nextCursor !== null && !isNonEmptyText(value.nextCursor)) {
    throw invalidResponse(status);
  }
  return {
    items: value.items.map((item) => decodeNotification(item, status)),
    nextCursor: value.nextCursor,
  };
}

function assertValidNotificationId(notificationId: string) {
  if (!NOTIFICATION_ID_RE.test(notificationId)) {
    throw new NotificationError(
      "Mã thông báo không hợp lệ.",
      "api",
      400,
      "VALIDATION_FAILED",
    );
  }
}

export function createNotificationsApi(options: HttpOptions = {}) {
  // In-memory CSRF cache scoped per userId; never persisted to web storage.
  let cachedCsrf: { userId: string; token: string } | null = null;

  function clearCsrfCache(userId?: string) {
    if (!userId || cachedCsrf?.userId === userId) {
      cachedCsrf = null;
    }
  }

  async function fetchCsrfToken(
    userId: string,
    forceRefresh: boolean,
    signal?: AbortSignal,
  ): Promise<string> {
    if (!forceRefresh && cachedCsrf && cachedCsrf.userId === userId) {
      return cachedCsrf.token;
    }
    const response = await sendHttp(
      "/api/v1/auth/csrf",
      { method: "GET", cache: "no-store", signal },
      options,
    );
    let body: unknown;
    try {
      body = await response.json();
    } catch (error) {
      if (isAborted(error, signal)) {
        throw new NotificationError("Yêu cầu đã bị hủy.", "aborted", response.status);
      }
      if (response.status === 401) {
        throw new NotificationError(
          "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.",
          "api",
          401,
          "SESSION_INVALID",
        );
      }
      throw new NotificationError(
        "Không thể lấy mã bảo mật CSRF. Vui lòng thử lại.",
        response.ok ? "invalid-response" : "http",
        response.status,
      );
    }
    if (!response.ok) {
      const code =
        isRecord(body) && isNonEmptyText(body.reasonCode)
          ? body.reasonCode
          : response.status === 401
            ? "SESSION_INVALID"
            : undefined;
      throw new NotificationError(
        response.status === 401
          ? "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."
          : "Không thể lấy mã bảo mật CSRF. Vui lòng thử lại.",
        code ? "api" : "http",
        response.status,
        code,
      );
    }
    if (!isRecord(body) || body.code !== "success" || !isNonEmptyText(body.csrfToken)) {
      throw invalidResponse(response.status);
    }
    cachedCsrf = { userId, token: body.csrfToken };
    return body.csrfToken;
  }

  async function requestEnvelope(path: string, init: RequestInit = {}) {
    const response = await sendHttp(path, { ...init, cache: "no-store" }, options);
    let body: unknown;
    try {
      body = await response.json();
    } catch (error) {
      if (isAborted(error, init.signal)) {
        throw new NotificationError("Yêu cầu đã bị hủy.", "aborted", response.status);
      }
      if (!response.ok) {
        throw new NotificationError(
          "Dịch vụ thông báo hiện chưa sẵn sàng.",
          "http",
          response.status,
        );
      }
      throw invalidResponse(response.status);
    }

    if (
      isRecord(body) &&
      body.successful === false &&
      isRecord(body.error) &&
      isNonEmptyText(body.error.errorCode)
    ) {
      throw new NotificationError(
        isNonEmptyText(body.error.errorMessage)
          ? body.error.errorMessage
          : "Không thể xử lý yêu cầu thông báo.",
        "api",
        response.status,
        body.error.errorCode,
        decodeFieldErrors(body.error.fieldErrors),
      );
    }
    if (!response.ok) {
      throw new NotificationError(
        "Dịch vụ thông báo hiện chưa sẵn sàng.",
        "http",
        response.status,
      );
    }
    if (!isRecord(body) || body.successful !== true || body.error !== null) {
      throw invalidResponse(response.status);
    }
    return { data: body.data, status: response.status };
  }

  async function patchReadOnce(
    notificationId: string,
    read: boolean,
    csrfToken: string,
    signal?: AbortSignal,
  ): Promise<NotificationItem> {
    const { data, status } = await requestEnvelope(
      `/api/v1/notifications/${notificationId}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken,
        },
        body: JSON.stringify({ read }),
        signal,
      },
    );
    return decodeNotification(data, status);
  }

  return {
    clearCsrfCache,

    async list(params: NotificationsListParams = {}): Promise<NotificationsPageData> {
      const search = new URLSearchParams();
      if (params.limit !== undefined) {
        if (!Number.isInteger(params.limit) || params.limit < 1 || params.limit > 50) {
          throw new NotificationError(
            "Giới hạn trang thông báo không hợp lệ.",
            "api",
            400,
            "VALIDATION_FAILED",
          );
        }
        search.set("limit", String(params.limit));
      }
      if (params.unreadOnly !== undefined) {
        search.set("unreadOnly", params.unreadOnly ? "true" : "false");
      }
      if (params.cursor !== undefined) {
        if (params.cursor.length === 0 || params.cursor.length > 512) {
          throw new NotificationError(
            "Con trỏ phân trang không hợp lệ.",
            "api",
            400,
            "VALIDATION_FAILED",
          );
        }
        search.set("cursor", params.cursor);
      }
      const query = search.toString();
      const { data, status } = await requestEnvelope(
        `/api/v1/notifications${query ? `?${query}` : ""}`,
        { method: "GET", signal: params.signal },
      );
      return decodePage(data, status);
    },

    async get(notificationId: string, signal?: AbortSignal): Promise<NotificationItem> {
      assertValidNotificationId(notificationId);
      const { data, status } = await requestEnvelope(
        `/api/v1/notifications/${notificationId}`,
        { method: "GET", signal },
      );
      return decodeNotification(data, status);
    },

    async setRead(
      userId: string,
      notificationId: string,
      read: boolean,
      signal?: AbortSignal,
    ): Promise<NotificationItem> {
      assertValidNotificationId(notificationId);
      const token = await fetchCsrfToken(userId, false, signal);
      try {
        return await patchReadOnce(notificationId, read, token, signal);
      } catch (error) {
        if (
          error instanceof NotificationError &&
          error.status === 403 &&
          error.errorCode === "CSRF_INVALID"
        ) {
          clearCsrfCache(userId);
          const freshToken = await fetchCsrfToken(userId, true, signal);
          return await patchReadOnce(notificationId, read, freshToken, signal);
        }
        throw error;
      }
    },
  };
}

export const notificationsApi = createNotificationsApi();

export function describeNotificationError(error: unknown): DescribedNotificationError {
  if (error instanceof ApiError) {
    if (error.status === 403 && error.errorCode === "FEATURE_DISABLED") {
      return {
        category: "feature-disabled",
        message: "Tính năng thông báo hiện chưa được bật trên hệ thống.",
        canRetry: false,
      };
    }
    if (error.status === 401 || error.errorCode === "SESSION_INVALID") {
      return {
        category: "session-invalid",
        message: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để xem thông báo.",
        canRetry: false,
      };
    }
    if (error.status === 403 && error.errorCode === "CSRF_INVALID") {
      return {
        category: "csrf-invalid",
        message: "Mã bảo mật CSRF không hợp lệ hoặc đã hết hạn. Vui lòng thử lại.",
        canRetry: true,
      };
    }
    if (error.status === 403 && error.errorCode === "ORIGIN_INVALID") {
      return {
        category: "origin-invalid",
        message: "Nguồn truy cập (Origin) không được phép thực hiện thao tác này.",
        canRetry: false,
      };
    }
    if (error.status === 404 || error.errorCode === "RESOURCE_NOT_FOUND") {
      return {
        category: "not-found",
        message: "Thông báo không còn khả dụng hoặc bạn không còn quyền truy cập.",
        canRetry: false,
      };
    }
    if (error.status === 502 || error.status === 503 || error.status === 504) {
      return {
        category: "retryable",
        message: "Dịch vụ thông báo tạm thời chưa sẵn sàng. Phiên đăng nhập vẫn được giữ nguyên — vui lòng thử lại.",
        canRetry: true,
      };
    }
    if (error.kind === "network") {
      return {
        category: "retryable",
        message: "Không thể kết nối dịch vụ thông báo. Vui lòng kiểm tra mạng và thử lại.",
        canRetry: true,
      };
    }
    if (error.kind === "invalid-response") {
      return {
        category: "retryable",
        message: "Dữ liệu thông báo trả về không hợp lệ. Vui lòng thử lại.",
        canRetry: true,
      };
    }
  }
  return {
    category: "retryable",
    message: "Không thể tải thông báo lúc này. Vui lòng thử lại.",
    canRetry: true,
  };
}
