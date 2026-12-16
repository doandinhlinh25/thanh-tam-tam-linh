"""Các lỗi nội bộ được ánh xạ thành response ổn định."""


class LLMServiceError(Exception):
    """Lỗi có mã và HTTP status an toàn để trả cho client."""

    code = "LLM_ERROR"
    status_code = 502
    message = "LLM request failed"


class RequestLimitError(LLMServiceError):
    code = "LLM_INVALID_REQUEST"
    status_code = 422
    message = "Request vượt quá giới hạn cấu hình"


class InvalidJSONOutputError(LLMServiceError):
    code = "LLM_INVALID_RESPONSE"
    status_code = 502
    message = "Nhà cung cấp trả về JSON object không hợp lệ"


class ProviderTimeoutError(LLMServiceError):
    code = "LLM_UPSTREAM_TIMEOUT"
    status_code = 504
    message = "Nhà cung cấp LLM đã hết thời gian phản hồi"


class ProviderRateLimitError(LLMServiceError):
    code = "LLM_PROVIDER_RATE_LIMITED"
    status_code = 503
    message = "Nhà cung cấp LLM đang giới hạn tốc độ"


class ProviderAuthError(LLMServiceError):
    code = "LLM_PROVIDER_AUTH_FAILED"
    status_code = 502
    message = "Xác thực với nhà cung cấp LLM thất bại"


class ProviderUnavailableError(LLMServiceError):
    code = "LLM_PROVIDER_UNAVAILABLE"
    status_code = 502
    message = "Nhà cung cấp LLM hiện không khả dụng"


class ProviderInvalidResponseError(LLMServiceError):
    code = "LLM_INVALID_RESPONSE"
    status_code = 502
    message = "Phản hồi từ nhà cung cấp LLM không hợp lệ"


class FinalAuthorityUnavailableError(LLMServiceError):
    code = "FINAL_SOURCE_AUTHORITY_UNAVAILABLE"
    status_code = 503
    message = "Không thể xác minh quyền truy cập nguồn tại thời điểm trả lời."


class FinalAuthorityDeniedError(LLMServiceError):
    code = "FINAL_SOURCE_AUTHORITY_DENIED"
    status_code = 403
    message = "Quyền truy cập nguồn đã thay đổi trong khi xử lý câu hỏi."


class IdempotencyConflictError(LLMServiceError):
    code = "IDEMPOTENCY_CONFLICT"
    status_code = 409
    message = "Idempotency-Key đã được dùng với nội dung request khác."


class IdempotencyInProgressError(LLMServiceError):
    code = "IDEMPOTENCY_IN_PROGRESS"
    status_code = 409
    message = "Request cùng Idempotency-Key đang được xử lý."

    def __init__(self):
        super().__init__()
        self.headers = {"Retry-After": "1"}


class IdempotencyConfigurationError(LLMServiceError):
    code = "IDEMPOTENCY_UNAVAILABLE"
    status_code = 503
    message = "Idempotency hiện chưa được cấu hình an toàn."


class IdempotencyOutcomeUnresolvedError(LLMServiceError):
    code = "IDEMPOTENCY_OUTCOME_UNRESOLVED"
    status_code = 409
    message = "Kết quả request chưa thể được replay an toàn."


class ProviderBadGatewayError(ProviderUnavailableError):
    code = "LLM_UPSTREAM_BAD_GATEWAY"
    status_code = 502
    message = "Nhà cung cấp LLM gặp lỗi cổng (Bad Gateway)"


class LLMUpstreamBadGatewayError(ProviderBadGatewayError):
    code = "LLM_UPSTREAM_BAD_GATEWAY"
    status_code = 502
    message = "Nhà cung cấp LLM gặp lỗi cổng (Bad Gateway)"


class LLMUnavailableError(ProviderUnavailableError):
    code = "LLM_UNAVAILABLE"
    status_code = 502
    message = "Nhà cung cấp LLM hiện không khả dụng"


