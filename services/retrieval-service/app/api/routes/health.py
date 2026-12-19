from fastapi import APIRouter, Depends, Request

from app.clients.document_provider import require_document_capability
from app.core.actor_context import ActorContextVerifier, UnavailableActorContextVerifier
from app.core.config import Settings, get_settings
from app.core.errors import (
    ActorVerificationUnavailableError,
    RetrievalUnavailableError,
    ServiceAuthenticationUnavailableError,
)

router = APIRouter(tags=["health"])


def _actor_verifier(request: Request) -> ActorContextVerifier:
    return request.app.state.actor_context_verifier


@router.get("/health/live", operation_id="liveness")
async def liveness() -> dict[str, str]:
    return {"status": "live"}


@router.get("/health/ready", operation_id="readiness")
async def readiness(
    request: Request,
    settings: Settings = Depends(get_settings),
    verifier: ActorContextVerifier = Depends(_actor_verifier),
) -> dict[str, str]:
    if not settings.service_auth_configured:
        raise ServiceAuthenticationUnavailableError()
    if not verifier.is_available or isinstance(verifier, UnavailableActorContextVerifier):
        raise ActorVerificationUnavailableError()
    if not request.app.state.runtime_configured or request.app.state.retrieval_service is None:
        raise RetrievalUnavailableError()
    if request.app.state.document_capability is not None:
        await require_document_capability(
            request.app.state.document_capability, settings.retrieval_document_phase_timeout_seconds
        )
    return {"status": "ready"}
