from __future__ import annotations

import asyncio
import time
from time import perf_counter

from fastapi import APIRouter, Depends, Request

from app.api.schemas.retrieval import (
    ApiFailureResponse,
    RetrievalSearchRequest,
    RetrievalSearchSuccessEnvelope,
)
from app.clients.document_provider import require_document_capability
from app.core.actor_context import ActorContextVerifier
from app.core.actor_delegation_headers import extract_actor_delegation
from app.core.delegated_actor_context import (
    ActorContextVerificationError,
    DelegatedVerifiedActorContext,
    DelegationTransportContext,
    RequestedActorContext,
    VerificationFailure,
)
from app.core.errors import (
    AccessDeniedError,
    ActorVerificationUnavailableError,
    RetrievalUnavailableError,
    ServiceError,
    UpstreamInvalidResponseError,
    UpstreamTimeoutError,
)
from app.core.security import ServicePrincipal, authenticate_service

# Left after the rerank deadline for falling back and building the evidence.
_RERANK_FALLBACK_MARGIN_SECONDS = 0.1

router = APIRouter(prefix="/internal/v1/retrieval", tags=["internal-retrieval"])


def _actor_verifier(request: Request) -> ActorContextVerifier:
    return request.app.state.actor_context_verifier


def _map_verification_error(error: ActorContextVerificationError) -> Exception:
    if error.kind in {
        VerificationFailure.MISSING_PROOF,
        VerificationFailure.INVALID_PROOF,
        VerificationFailure.AMBIGUOUS_PROOF,
        VerificationFailure.INVALID_REQUESTED_CONTEXT,
        VerificationFailure.ACTOR_BINDING_MISMATCH,
        VerificationFailure.AUTHORITY_DENIED,
        VerificationFailure.AUTHORITY_EXPIRED,
        VerificationFailure.AUTHORITY_STALE,
    }:
        return AccessDeniedError()
    if error.kind is VerificationFailure.AUTHORITY_INVALID_RESPONSE:
        return UpstreamInvalidResponseError()
    if error.kind in {
        VerificationFailure.AUTHORITY_UNAVAILABLE,
        VerificationFailure.AUTHORITY_CREDENTIAL_FAILURE,
        VerificationFailure.INTERNAL_VERIFICATION_FAILURE,
    }:
        return RetrievalUnavailableError()
    if error.kind in {
        VerificationFailure.AUTHORITY_TIMEOUT,
        VerificationFailure.GATEWAY_TIMEOUT,
        VerificationFailure.DEADLINE_EXCEEDED,
    }:
        return UpstreamTimeoutError()
    if error.kind is VerificationFailure.INVALID_DEADLINE:
        return UpstreamTimeoutError()
    return ActorVerificationUnavailableError()


async def _verify(
    request: Request,
    verifier: ActorContextVerifier,
    requested: RequestedActorContext,
    transport: DelegationTransportContext,
    deadline: float,
) -> DelegatedVerifiedActorContext:
    started = perf_counter()
    outcome = "success"
    error_code = None
    try:
        async with asyncio.timeout(max(0.0, deadline - time.monotonic())):
            verified = await verifier.verify(requested, transport, deadline=deadline)
        if not isinstance(verified, DelegatedVerifiedActorContext):
            raise UpstreamInvalidResponseError()
        return verified
    except asyncio.CancelledError:
        outcome = "failure"
        error_code = "INTERNAL_ERROR"
        raise
    except TimeoutError:
        outcome = "timeout"
        error_code = "UPSTREAM_TIMEOUT"
        raise UpstreamTimeoutError() from None
    except ActorContextVerificationError as exc:
        mapped = _map_verification_error(exc)
        outcome = (
            "denied"
            if isinstance(mapped, AccessDeniedError)
            else ("timeout" if isinstance(mapped, UpstreamTimeoutError) else "failure")
        )
        error_code = getattr(mapped, "error_code", "INTERNAL_ERROR")
        raise mapped from None
    except ServiceError as exc:
        outcome = (
            "denied"
            if exc.status_code == 403
            else ("timeout" if exc.status_code == 504 else "failure")
        )
        error_code = exc.error_code
        raise
    except Exception as exc:
        if getattr(exc, "status_code", None) == 502:
            outcome = "failure"
            error_code = "UPSTREAM_INVALID_RESPONSE"
        raise
    finally:
        request.app.state.metrics.observe_upstream(
            "tenant", outcome, perf_counter() - started, error_code
        )


def _same_authority(
    first: DelegatedVerifiedActorContext,
    second: DelegatedVerifiedActorContext,
) -> bool:
    return (
        first.request_id == second.request_id
        and first.actor_user_id == second.actor_user_id
        and first.tenant_id == second.tenant_id
        and first.course_id == second.course_id
        and first.scope == second.scope
        and first.action == second.action
        and first.audience == second.audience
    )


@router.post(
    "/search",
    operation_id="searchAuthorizedCourseEvidence",
    response_model=RetrievalSearchSuccessEnvelope,
    responses={
        400: {"model": ApiFailureResponse, "description": "Malformed JSON request body."},
        401: {"model": ApiFailureResponse, "description": "Invalid service credential."},
        403: {"model": ApiFailureResponse, "description": "Actor proof or course access denied."},
        413: {"model": ApiFailureResponse, "description": "Request body is too large."},
        422: {"model": ApiFailureResponse, "description": "Request schema or bounds are invalid."},
        500: {"model": ApiFailureResponse, "description": "Unexpected internal error."},
        502: {"model": ApiFailureResponse, "description": "Invalid upstream response."},
        503: {"model": ApiFailureResponse, "description": "Required dependency unavailable."},
        504: {"model": ApiFailureResponse, "description": "Request deadline exceeded."},
    },
)
async def search(
    request: Request,
    body: RetrievalSearchRequest,
    _caller: ServicePrincipal = Depends(authenticate_service),
    verifier: ActorContextVerifier = Depends(_actor_verifier),
) -> RetrievalSearchSuccessEnvelope:
    try:
        proof = extract_actor_delegation(request.scope.get("headers"))
    except ActorContextVerificationError:
        raise AccessDeniedError() from None
    transport = DelegationTransportContext(proof)
    try:
        requested = RequestedActorContext(
            request_id=body.request_id,
            actor_user_id=body.actor_user_id,
            tenant_id=body.tenant_id,
            course_id=body.course_id,
            scope=body.scope,
            action=body.action,
        )
    except (TypeError, ValueError):
        raise AccessDeniedError() from None

    settings = request.app.state.settings
    started = time.monotonic()
    total_deadline = started + settings.retrieval_total_timeout_seconds
    pre_deadline = min(
        total_deadline
        - settings.retrieval_document_phase_timeout_seconds
        - settings.retrieval_prerelease_reserve_seconds,
        started + settings.retrieval_tenant_phase_timeout_seconds,
    )
    if pre_deadline <= started:
        raise UpstreamTimeoutError()

    tracer = request.app.state.tracing.tracer
    with tracer.start_as_current_span(
        "retrieval.actor_verification", record_exception=False, set_status_on_exception=False
    ) as span:
        verified = await _verify(request, verifier, requested, transport, pre_deadline)
        span.set_attribute("retrieval.actor_verification.outcome", "verified")

    retrieval_service = request.app.state.retrieval_service
    if retrieval_service is None or not request.app.state.runtime_configured:
        raise RetrievalUnavailableError()

    document_deadline = min(
        time.monotonic() + settings.retrieval_document_phase_timeout_seconds,
        total_deadline - settings.retrieval_prerelease_reserve_seconds - 1.0,
    )
    if document_deadline <= time.monotonic():
        raise UpstreamTimeoutError()
    # Variants B and C may also use the budget Document left over. Variant A keeps its own bound.
    evidence_deadline = document_deadline
    rerank_deadline = None
    if body.pipeline_variant in {"B", "C"}:
        evidence_deadline = total_deadline - settings.retrieval_prerelease_reserve_seconds - 1.0
        rerank_deadline = evidence_deadline - _RERANK_FALLBACK_MARGIN_SECONDS
    try:
        async with asyncio.timeout(evidence_deadline - time.monotonic()):
            if request.app.state.document_capability is not None:
                await require_document_capability(
                    request.app.state.document_capability, document_deadline - time.monotonic()
                )
            result = await retrieval_service.search(
                body,
                verified,
                transport,
                deadline=document_deadline,
                rerank_deadline=rerank_deadline,
            )
    except TimeoutError:
        raise UpstreamTimeoutError() from None

    release_deadline = min(
        time.monotonic() + settings.retrieval_tenant_phase_timeout_seconds,
        total_deadline - 1.0,
    )
    if release_deadline <= time.monotonic():
        raise UpstreamTimeoutError()
    reverified = await _verify(request, verifier, requested, transport, release_deadline)
    if not _same_authority(verified, reverified):
        raise AccessDeniedError()
    return result
