"""Controller for internal LLM generation endpoint."""

import secrets
import time
import uuid
from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends, Header, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.ai.llm.base import LLMProvider
from app.ai.llm.providers.openai_provider import OpenAIProvider
from app.core.config import Settings, get_settings, secret_value
from app.schemas.llm import ErrorBody, GenerateRequest, GenerateResponse, Output
from app.services.errors import LLMServiceError
from app.services.llm_service import LLMService

router = APIRouter(tags=["LLM"])
bearer = HTTPBearer(auto_error=False)
_SETTINGS_DEPENDENCY = Depends(get_settings)
_BEARER_DEPENDENCY = Depends(bearer)


async def get_provider(
    request: Request,
    settings: Settings = _SETTINGS_DEPENDENCY,
) -> AsyncIterator[LLMProvider]:
    """Reuse app-scoped LLM provider when available; otherwise create and close per request."""
    app_provider = getattr(request.app.state, "llm_provider", None)
    if app_provider is not None:
        yield app_provider
        return
    provider = OpenAIProvider(settings)
    try:
        yield provider
    finally:
        await provider.aclose()


_PROVIDER_DEPENDENCY = Depends(get_provider)


def request_id_from_header(value: str | None) -> str:
    """Chỉ dùng X-Request-ID nếu có dạng UUID hợp lệ."""
    if value:
        try:
            return str(uuid.UUID(value))
        except ValueError:
            pass
    return str(uuid.uuid4())


def resolve_request_id(request: Request, x_request_id: str | None = None) -> str:
    """Ưu tiên request_id từ middleware state để đồng bộ header và body."""
    state_id = getattr(getattr(request, "state", None), "request_id", None)
    if state_id:
        try:
            return str(uuid.UUID(state_id))
        except ValueError:
            pass
    return request_id_from_header(x_request_id)


class LLMServiceErrorWithStatus(LLMServiceError):
    """Lỗi xác thực có request ID để handler dùng."""

    def __init__(
        self, code: str, status_code: int, message: str, request_id: str
    ) -> None:
        self.code, self.status_code, self.message, self.request_id = (
            code,
            status_code,
            message,
            request_id,
        )


@router.post(
    "/internal/llm/generate",
    response_model=GenerateResponse,
    responses={
        401: {"model": ErrorBody},
        422: {"model": ErrorBody},
        502: {"model": ErrorBody},
        503: {"model": ErrorBody},
        504: {"model": ErrorBody},
    },
    summary="Generate text",
)
async def generate(
    payload: GenerateRequest,
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = _BEARER_DEPENDENCY,
    settings: Settings = _SETTINGS_DEPENDENCY,
    provider: LLMProvider = _PROVIDER_DEPENDENCY,
    x_request_id: str | None = Header(default=None),
) -> GenerateResponse:
    """Xác thực bearer token rồi gọi application service."""
    request_id = resolve_request_id(request, x_request_id)

    expected_token = secret_value(settings.llm_api_access_token)
    if (
        credentials is None
        or credentials.scheme.lower() != "bearer"
        or not expected_token
        or not secrets.compare_digest(credentials.credentials, expected_token)
    ):
        raise LLMServiceErrorWithStatus(
            "LLM_UNAUTHORIZED", 401, "Bearer token không hợp lệ", request_id
        )
    started = time.perf_counter()
    result = await LLMService(provider, settings).generate(payload)
    return GenerateResponse(
        request_id=request_id,
        model=result.model,
        output=Output(text=result.text, finish_reason=result.finish_reason),
        usage=result.usage,
        latency_ms=max(0, int((time.perf_counter() - started) * 1000)),
    )
