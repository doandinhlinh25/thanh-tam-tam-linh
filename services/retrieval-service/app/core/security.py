import secrets
from dataclasses import dataclass

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.config import Settings, get_settings
from app.core.errors import ServiceAuthenticationUnavailableError, ServiceUnauthenticatedError
from app.core.token_policy import is_token68

_bearer = HTTPBearer(auto_error=False, scheme_name="ChatServiceBearer")


@dataclass(frozen=True, slots=True)
class ServicePrincipal:
    service_name: str


async def authenticate_service(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    settings: Settings = Depends(get_settings),
) -> ServicePrincipal:
    tracer = request.app.state.tracing.tracer
    with tracer.start_as_current_span(
        "retrieval.authentication", record_exception=False, set_status_on_exception=False
    ) as span:
        try:
            principal = await _authenticate_service(request, credentials, settings)
        except (ServiceAuthenticationUnavailableError, ServiceUnauthenticatedError) as exc:
            span.set_attribute("retrieval.auth.outcome", "rejected")
            span.set_attribute("error.type", exc.error_code)
            raise
        span.set_attribute("retrieval.auth.outcome", "authenticated")
        return principal


async def _authenticate_service(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None,
    settings: Settings,
) -> ServicePrincipal:
    if not settings.service_auth_configured:
        raise ServiceAuthenticationUnavailableError()

    authorization_values = request.headers.getlist("authorization")
    if len(authorization_values) > 1:
        raise ServiceUnauthenticatedError()

    if credentials is None or credentials.scheme.lower() != "bearer":
        raise ServiceUnauthenticatedError()

    if not is_token68(credentials.credentials):
        raise ServiceUnauthenticatedError()

    expected = settings.chat_to_retrieval_service_token
    if expected is None:
        raise ServiceAuthenticationUnavailableError()

    supplied_bytes = credentials.credentials.encode("utf-8")
    expected_bytes = expected.get_secret_value().encode("utf-8")
    if not secrets.compare_digest(supplied_bytes, expected_bytes):
        raise ServiceUnauthenticatedError()

    return ServicePrincipal(service_name="chat-service")
