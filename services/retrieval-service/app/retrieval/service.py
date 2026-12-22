import asyncio
import time
from datetime import UTC, datetime

from app.api.schemas.retrieval import (
    RerankedSearchData,
    RetrievalSearchData,
    RetrievalSearchRequest,
    RetrievalSearchSuccessEnvelope,
)
from app.clients.document_provider import DocumentProvider
from app.clients.document_schemas import DocumentSearchInput
from app.core.config import get_settings
from app.core.delegated_actor_context import (
    DelegatedVerifiedActorContext,
    DelegationTransportContext,
)
from app.core.errors import AccessDeniedError, ServiceError
from app.observability.metrics import RetrievalMetrics
from app.retrieval.candidate_validator import validate_provider_result
from app.retrieval.evidence import build_evidence_candidates
from app.retrieval.ranking import deduplicate_candidates
from app.retrieval.reranker import Reranker, rerank_or_fallback

RETRIEVER_VERSION = "dense-a-v1"


class RetrievalService:
    """Stateless orchestration over the DocumentProvider abstraction.

    Variant A keeps the Document order. Variants B and C reorder the same validated
    candidates when their corresponding reranker is configured.
    """

    def __init__(
        self,
        provider: DocumentProvider,
        metrics: RetrievalMetrics | None = None,
        reranker: Reranker | None = None,
        tuned: Reranker | None = None,
    ) -> None:
        self._provider = provider
        self._metrics = metrics
        self._rerankers = {"B": reranker, "C": tuned}

    async def search(
        self,
        request: RetrievalSearchRequest,
        actor_context: DelegatedVerifiedActorContext,
        transport: DelegationTransportContext,
        *,
        deadline: float,
        rerank_deadline: float | None = None,
    ) -> RetrievalSearchSuccessEnvelope:
        """Search within ``deadline`` (Document) and ``rerank_deadline`` (Variant B).

        Both are absolute ``time.monotonic()`` values. Missing the Document deadline
        fails the request; missing the rerank deadline keeps the Document order.
        """
        self._validate_request(request)
        selected_reranker = self._rerankers.get(request.pipeline_variant)
        if request.pipeline_variant != "A" and selected_reranker is None:
            raise self._invalid_request()
        self._validate_actor_binding(request, actor_context)

        try:
            provider_input = DocumentSearchInput(
                request_id=request.request_id,
                query=request.query,
                candidate_k=request.candidate_k,
            )
        except (TypeError, ValueError):
            raise self._invalid_request() from None

        # The caller's own timeout also covers reranking, so bound this call separately.
        async with asyncio.timeout(deadline - time.monotonic()):
            provider_result = await self._provider.search(
                provider_input, actor_context, transport, deadline=deadline
            )
        validated_result = validate_provider_result(
            provider_result,
            request_id=request.request_id,
            candidate_k=request.candidate_k,
            actor_context=actor_context,
        )
        unique_candidates = deduplicate_candidates(validated_result.candidates)
        decision = None
        ordered = unique_candidates
        if selected_reranker is not None:
            decision = await rerank_or_fallback(
                selected_reranker,
                request.query,
                unique_candidates,
                metrics=self._metrics,
                deadline=rerank_deadline,
            )
            ordered = decision.candidates
        selected = ordered[: request.final_k]
        if self._metrics is not None:
            self._metrics.observe_candidate_counts(len(validated_result.candidates), len(selected))

        evidence = build_evidence_candidates(
            selected,
            request_id=request.request_id,
            actor_context=actor_context,
            index_version=validated_result.index_version,
        )

        common = {
            "request_id": request.request_id,
            "retriever_version": RETRIEVER_VERSION,
            "index_version": validated_result.index_version,
            "embedding_model_version": validated_result.embedding_model_version,
            "candidates": evidence,
        }
        if decision is None:
            data = RetrievalSearchData(pipeline_variant="A", **common)
        else:
            data = RerankedSearchData(
                pipeline_variant=request.pipeline_variant,
                reranker_version=decision.reranker_version,
                reranker_applied=decision.reranker_applied,
                reranker_degraded=decision.reranker_degraded,
                degraded_reason=decision.degraded_reason,
                **common,
            )
        return RetrievalSearchSuccessEnvelope(successful=True, data=data, error=None)

    @staticmethod
    def _invalid_request() -> ServiceError:
        return ServiceError(
            422,
            "REQUEST_VALIDATION_FAILED",
            "Request fields are invalid.",
        )

    @classmethod
    def _validate_request(cls, request: RetrievalSearchRequest) -> None:
        if not isinstance(request, RetrievalSearchRequest):
            raise cls._invalid_request()
        settings = get_settings()
        if (
            request.scope != "course_only"
            or request.action != "chat:ask"
            or request.pipeline_variant not in {"A", "B", "C"}
            or not request.request_id.strip()
            or not request.query.strip()
            or len(request.query) > settings.retrieval_max_query_length
            or isinstance(request.candidate_k, bool)
            or not isinstance(request.candidate_k, int)
            or isinstance(request.final_k, bool)
            or not isinstance(request.final_k, int)
            or request.final_k < 1
            or request.candidate_k < request.final_k
            or request.candidate_k > settings.retrieval_max_k
        ):
            raise cls._invalid_request()

    @classmethod
    def _validate_actor_binding(
        cls,
        request: RetrievalSearchRequest,
        actor_context: DelegatedVerifiedActorContext,
    ) -> None:
        if not isinstance(actor_context, DelegatedVerifiedActorContext):
            raise AccessDeniedError()
        actor_values = (
            actor_context.tenant_id,
            actor_context.course_id,
            actor_context.actor_user_id,
            actor_context.action,
        )
        if any(not isinstance(value, str) or not value.strip() for value in actor_values):
            raise AccessDeniedError()
        now = datetime.now(UTC)
        for timestamp in (actor_context.checked_at, actor_context.expires_at):
            if (
                not isinstance(timestamp, datetime)
                or timestamp.tzinfo is None
                or timestamp.utcoffset() is None
            ):
                raise AccessDeniedError()
        if (
            request.request_id != actor_context.request_id
            or request.tenant_id != actor_context.tenant_id
            or request.course_id != actor_context.course_id
            or request.actor_user_id != actor_context.actor_user_id
            or request.action != actor_context.action
            or actor_context.action != "chat:ask"
            or actor_context.scope != "course_only"
            or actor_context.audience != "retrieval"
            or actor_context.expires_at <= now
        ):
            raise AccessDeniedError()
