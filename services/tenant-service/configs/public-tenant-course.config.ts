/** Contract constants for the isolated public read boundary. */
export const PUBLIC_READ = {
  prefix: "/api/v1/tenants",
  methods: ["GET", "HEAD", "OPTIONS"],
  allow: "GET, HEAD, OPTIONS",
  defaultPage: 1,
  defaultLimit: 20,
  maxPage: 1000000,
  maxLimit: 100,
  maxSearch: 100,
  timeoutMs: 8000,
  authTimeoutMs: 3000,
  roles: ["tenant_owner", "tenant_admin", "lecturer", "student"],
  managers: ["tenant_owner", "tenant_admin"],
  statuses: ["active", "draft", "archived"]
} as const;

/** Status/message allowlist; untrusted upstream messages are never forwarded. */
export const PUBLIC_ERRORS = {
  VALIDATION_FAILED: { status: 400, message: "Dữ liệu yêu cầu không hợp lệ." },
  SESSION_INVALID: { status: 401, message: "Phiên đăng nhập không hợp lệ." },
  RESOURCE_NOT_FOUND: { status: 404, message: "Không tìm thấy tài nguyên." },
  METHOD_NOT_ALLOWED: { status: 405, message: "Phương thức không được hỗ trợ." },
  AUTH_SERVICE_UNAVAILABLE: { status: 503, message: "Dịch vụ xác thực chưa khả dụng." },
  AUTH_SERVICE_CREDENTIAL_INVALID: { status: 503, message: "Không thể xác minh danh tính." },
  AUTH_RESPONSE_INVALID: { status: 503, message: "Không thể xác minh danh tính." },
  DEPENDENCY_UNAVAILABLE: { status: 503, message: "Dịch vụ dữ liệu chưa khả dụng." },
  INTERNAL_ERROR: { status: 500, message: "Lỗi máy chủ." }
} as const;

/** The only four operations handled by the new router. */
export type PublicReadOperation = "tenantList" | "tenantDetail" | "courseList" | "courseDetail";
/** Stable public error category. */
export type PublicReadErrorCode = keyof typeof PUBLIC_ERRORS;
