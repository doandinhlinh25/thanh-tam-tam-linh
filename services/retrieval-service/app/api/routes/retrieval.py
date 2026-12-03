from fastapi import APIRouter, Depends, Request

from app.api.schemas.retrieval import (
    ApiFailureResponse,
    RetrievalSearchRequest,
    RetrievalSearchSuccessEnvelope,
)
from app.core.actor_context import ActorContextClaims, ActorContextVerifier
from app.core.errors import RetrievalUnavailableError
from app.core.security import ServicePrincipal, authenticate_service

router = APIRouter(prefix="/internal/v1/retrieval", tags=["internal-retrieval"])


def _actor_verifier(request: Request) -> ActorContextVerifier:
    return request.app.state.actor_context_verifier


@router.post(
    "/search",
    operation_id="searchAuthorizedCourseEvidence",
    response_model=RetrievalSearchSuccessEnvelope,
    responses={
        400: {"model": ApiFailureResponse, "description": "Malformed JSON request body."},
        401: {"model": ApiFailureResponse, "description": "Missing or invalid service credential."},
        403: {
            "model": ApiFailureResponse,
            "description": "Current actor/course authorization denied.",
        },
        422: {
            "model": ApiFailureResponse,
            "description": "Request schema or configured bounds are invalid.",
        },
        500: {"model": ApiFailureResponse, "description": "Unexpected internal error."},
        502: {
            "model": ApiFailureResponse,
            "description": "Invalid Document provider response; reserved for a later task.",
        },
        503: {
            "model": ApiFailureResponse,
            "description": "Actor verification or a required dependency is unavailable.",
        },
        504: {
            "model": ApiFailureResponse,
            "description": "Upstream deadline exceeded; reserved for a later task.",
        },
    },
)
async def search(
    request: Request,
    body: RetrievalSearchRequest,
    _caller: ServicePrincipal = Depends(authenticate_service),
    verifier: ActorContextVerifier = Depends(_actor_verifier),
) -> RetrievalSearchSuccessEnvelope:
    tracer = request.app.state.tracing.tracer
    with tracer.start_as_current_span(
        "retrieval.actor_verification", record_exception=False, set_status_on_exception=False
    ) as span:
        await verifier.verify(
            ActorContextClaims(
                tenant_id=body.tenant_id,
                course_id=body.course_id,
                actor_user_id=body.actor_user_id,
                action=body.action,
            )
        )
        span.set_attribute("retrieval.actor_verification.outcome", "verified")
    # This skeleton intentionally has no Document client or retrieval implementation.
    raise RetrievalUnavailableError()
