"""Sanitized failures at the Auth Actor Delegation boundary."""

from app.core.exceptions import AppBaseException


class ActorDelegationException(AppBaseException):
    status_code = 503
    error_code = "AUTH_DEPENDENCY_FAILURE"


class ActorDelegationTimeoutException(ActorDelegationException):
    status_code = 504
    error_code = "AUTH_DEPENDENCY_TIMEOUT"


class DelegationCleanupException(ActorDelegationException):
    error_code = "AUTH_DEPENDENCY_FAILURE"


class ActorDelegationInvalidResponseException(ActorDelegationException):
    status_code = 502
    error_code = "AUTH_DEPENDENCY_INVALID_RESPONSE"


def mapped_auth_error(status: int, code: str) -> AppBaseException:
    """Map only recognized Auth codes; never expose the upstream body."""
    messages = {
        "SESSION_INVALID": (401, "SESSION_INVALID", "Vui lòng đăng nhập lại."),
        "CSRF_INVALID": (403, "CSRF_INVALID", "CSRF token không hợp lệ."),
        "COURSE_ACCESS_DENIED": (
            403,
            "COURSE_ACCESS_DENIED",
            "Không có quyền truy cập khóa học.",
        ),
        "SERVICE_CREDENTIAL_INVALID": (
            503,
            "AUTH_DEPENDENCY_FAILURE",
            "Dịch vụ xác thực hiện không sẵn sàng.",
        ),
        "AUTH_SERVICE_CREDENTIAL_INVALID": (
            503,
            "AUTH_DEPENDENCY_FAILURE",
            "Dịch vụ xác thực hiện không sẵn sàng.",
        ),
        "AUTH_DEPENDENCY_UNAVAILABLE": (
            503,
            "AUTH_DEPENDENCY_FAILURE",
            "Dịch vụ xác thực hiện không sẵn sàng.",
        ),
        "AUTH_RESPONSE_INVALID": (
            502,
            "AUTH_DEPENDENCY_INVALID_RESPONSE",
            "Dịch vụ xác thực trả về phản hồi không hợp lệ.",
        ),
    }
    mapped = messages.get(code)
    if mapped is None:
        if status == 504:
            mapped = (
                504,
                "AUTH_DEPENDENCY_TIMEOUT",
                "Dịch vụ xác thực phản hồi quá thời gian cho phép.",
            )
        elif status >= 500:
            mapped = (
                503,
                "AUTH_DEPENDENCY_FAILURE",
                "Dịch vụ xác thực hiện không sẵn sàng.",
            )
        else:
            mapped = (
                502,
                "AUTH_DEPENDENCY_INVALID_RESPONSE",
                "Dịch vụ xác thực trả về phản hồi không hợp lệ.",
            )
    error = ActorDelegationException(mapped[2])
    error.status_code, error.error_code = mapped[0], mapped[1]
    return error
