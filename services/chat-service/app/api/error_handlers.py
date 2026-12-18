"""Global error handlers mapping exceptions to standard API failure responses."""

import uuid

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.core.exceptions import AppBaseException
from app.core.logging import logger
from app.services.errors import LLMServiceError


def _request_id(request: Request) -> str:
    """Lấy request ID hợp lệ hoặc tạo mới cho lỗi validation/service."""
    req_state_id = getattr(getattr(request, "state", None), "request_id", None)
    if req_state_id:
        try:
            return str(uuid.UUID(req_state_id))
        except ValueError:
            pass
    val = request.headers.get("X-Request-ID", "")
    if val:
        try:
            return str(uuid.UUID(val))
        except ValueError:
            pass
    return str(uuid.uuid4())


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppBaseException)
    async def app_exception_handler(request: Request, exc: AppBaseException):
        field_errors = exc.details if isinstance(exc.details, dict) else {}
        retry_after = getattr(exc, "retry_after_seconds", None)
        headers = (
            {"Retry-After": str(int(retry_after))}
            if isinstance(retry_after, int) and retry_after >= 0
            else None
        )
        return JSONResponse(
            status_code=exc.status_code,
            headers=headers,
            content={
                "successful": False,
                "data": None,
                "error": {
                    "errorCode": exc.error_code,
                    "errorMessage": exc.message,
                    "fieldErrors": field_errors,
                    # Backward compatibility aliases
                    "code": exc.error_code,
                    "message": exc.message,
                    "details": exc.details,
                },
                "success": False,
            },
        )

    @app.exception_handler(LLMServiceError)
    async def llm_service_error_handler(
        request: Request, exc: LLMServiceError
    ) -> JSONResponse:
        if request.url.path.startswith("/api/"):
            return JSONResponse(
                status_code=exc.status_code,
                headers=getattr(exc, "headers", None),
                content={
                    "successful": False,
                    "data": None,
                    "error": {
                        "errorCode": exc.code,
                        "errorMessage": exc.message,
                        "fieldErrors": {},
                        "code": exc.code,
                        "message": exc.message,
                        "details": {},
                    },
                    "success": False,
                },
            )
        req_id = getattr(exc, "request_id", None) or _request_id(request)
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "request_id": req_id,
                "error": {
                    "code": exc.code,
                    "message": exc.message,
                },
            },
        )

    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        """Trả lỗi validation an toàn, không phản hồi secret hoặc raw body."""
        if "/internal/llm" in request.url.path:
            return JSONResponse(
                status_code=422,
                content={
                    "request_id": _request_id(request),
                    "error": {
                        "code": "LLM_INVALID_REQUEST",
                        "message": "Request không hợp lệ",
                    },
                },
            )
        if request.url.path.startswith("/api/"):
            field_errors = {}
            for error in exc.errors():
                location = ".".join(
                    str(part)
                    for part in error.get("loc", ())
                    if part not in {"body", "query", "path"}
                )
                field_errors[location or "request"] = str(
                    error.get("msg", "Invalid value")
                )
            return JSONResponse(
                status_code=422,
                content={
                    "successful": False,
                    "data": None,
                    "error": {
                        "errorCode": "VALIDATION_ERROR",
                        "errorMessage": "Request validation failed.",
                        "fieldErrors": field_errors,
                        "code": "VALIDATION_ERROR",
                        "message": "Request validation failed.",
                        "details": {},
                    },
                    "success": False,
                },
            )
        from fastapi.encoders import jsonable_encoder

        return JSONResponse(
            status_code=422, content={"detail": jsonable_encoder(exc.errors())}
        )

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(
        request: Request, exc: Exception
    ) -> JSONResponse:
        """Handle unexpected exceptions gracefully without leaking sensitive info."""
        logger.exception(
            "Unhandled exception on %s %s", request.method, request.url.path
        )
        if "/internal/llm" in request.url.path:
            return JSONResponse(
                status_code=500,
                content={
                    "request_id": _request_id(request),
                    "error": {
                        "code": "LLM_INTERNAL_ERROR",
                        "message": "Lỗi máy chủ nội bộ",
                    },
                },
            )
        if request.url.path.startswith("/api/"):
            return JSONResponse(
                status_code=500,
                content={
                    "successful": False,
                    "data": None,
                    "error": {
                        "errorCode": "INTERNAL_SERVER_ERROR",
                        "errorMessage": "Internal server error.",
                        "fieldErrors": {},
                        "code": "INTERNAL_SERVER_ERROR",
                        "message": "Internal server error.",
                        "details": {},
                    },
                    "success": False,
                },
            )
        return JSONResponse(
            status_code=500, content={"detail": "Internal Server Error"}
        )
