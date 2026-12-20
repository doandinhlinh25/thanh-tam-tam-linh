from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.api.schemas.retrieval import ApiFailureResponse


class ServiceError(Exception):
    def __init__(
        self,
        status_code: int,
        error_code: str,
        message: str,
        field_errors: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.error_code = error_code
        self.message = message
        self.field_errors = field_errors or {}


class ActorVerificationUnavailableError(ServiceError):
    def __init__(self) -> None:
        super().__init__(
            503,
            "ACTOR_VERIFICATION_UNAVAILABLE",
            "Actor verification is unavailable.",
        )


class ServiceAuthenticationUnavailableError(ServiceError):
    def __init__(self) -> None:
        super().__init__(
            503,
            "SERVICE_AUTH_UNAVAILABLE",
            "Service authentication is unavailable.",
        )


class ServiceUnauthenticatedError(ServiceError):
    def __init__(self) -> None:
        super().__init__(401, "SERVICE_UNAUTHENTICATED", "Service authentication failed.")


class AccessDeniedError(ServiceError):
    def __init__(self) -> None:
        super().__init__(403, "ACCESS_DENIED", "The requested course scope is not authorized.")


class RetrievalUnavailableError(ServiceError):
    def __init__(self) -> None:
        super().__init__(503, "DEPENDENCY_UNAVAILABLE", "A required dependency is unavailable.")


class IndexVersionMismatchError(ServiceError):
    """Document switched index versions. Temporary, so 503 rather than a caller error."""

    def __init__(self) -> None:
        super().__init__(
            503,
            "INDEX_VERSION_MISMATCH",
            "The requested search index version is no longer active.",
        )


class UpstreamInvalidResponseError(ServiceError):
    def __init__(self) -> None:
        super().__init__(
            502,
            "UPSTREAM_INVALID_RESPONSE",
            "A required upstream response could not be validated.",
        )


class UpstreamTimeoutError(ServiceError):
    def __init__(self) -> None:
        super().__init__(504, "UPSTREAM_TIMEOUT", "A required dependency timed out.")


def _error_response(
    status_code: int,
    error_code: str,
    message: str,
    field_errors: dict[str, str] | None = None,
) -> JSONResponse:
    payload = ApiFailureResponse(
        successful=False,
        data=None,
        error={
            "errorCode": error_code,
            "errorMessage": message,
            "fieldErrors": field_errors or {},
        },
    )
    return JSONResponse(status_code=status_code, content=payload.model_dump(by_alias=True))


async def _service_error_handler(request: Request, exc: ServiceError) -> JSONResponse:
    request.state.retrieval_error_code = exc.error_code
    return _error_response(exc.status_code, exc.error_code, exc.message, exc.field_errors)


async def _request_validation_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    errors = exc.errors()
    if any(error.get("type") == "json_invalid" for error in errors):
        request.state.retrieval_error_code = "INVALID_JSON"
        return _error_response(400, "INVALID_JSON", "Request body is not valid JSON.")

    request.state.retrieval_error_code = "REQUEST_VALIDATION_FAILED"
    field_errors: dict[str, str] = {}
    for error in errors:
        location = error.get("loc", ())
        field = str(location[-1]) if location else "request"
        field_errors[field] = "Invalid value."
    return _error_response(
        422,
        "REQUEST_VALIDATION_FAILED",
        "Request fields are invalid.",
        field_errors,
    )


async def _http_error_handler(request: Request, exc: StarletteHTTPException) -> JSONResponse:
    if exc.status_code == 404:
        code, message = "NOT_FOUND", "The requested route was not found."
    else:
        code, message = "HTTP_ERROR", "The request could not be completed."
    request.state.retrieval_error_code = code
    return _error_response(exc.status_code, code, message)


async def _unexpected_error_handler(request: Request, _exc: Exception) -> JSONResponse:
    request.state.retrieval_error_code = "INTERNAL_ERROR"
    return _error_response(500, "INTERNAL_ERROR", "The retrieval request could not be completed.")


def register_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(ServiceError, _service_error_handler)
    app.add_exception_handler(RequestValidationError, _request_validation_handler)
    app.add_exception_handler(StarletteHTTPException, _http_error_handler)
    app.add_exception_handler(Exception, _unexpected_error_handler)
