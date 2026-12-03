from app.api.schemas.retrieval import (
    RetrievalSearchData,
    RetrievalSearchRequest,
    RetrievalSearchSuccessEnvelope,
)
from app.clients.document_provider import DocumentProvider
from app.clients.document_schemas import DocumentSearchInput
from app.core.actor_context import VerifiedActorContext
from app.core.config import get_settings
from app.core.errors import AccessDeniedError, ServiceError
from app.observability.metrics import RetrievalMetrics
from app.retrieval.candidate_validator import validate_provider_result
from app.retrieval.evidence import build_evidence_candidates
from app.retrieval.ranking import deduplicate_candidates

RETRIEVER_VERSION = "dense-a-v1"


class RetrievalService:
    """Stateless Variant A orchestration over the DocumentProvider abstraction."""

    def __init__(self, provider: DocumentProvider, metrics: RetrievalMetrics | None = None) -> None:
        self._provider = provider
        self._metrics = metrics

    async def search(
        self,
        request: RetrievalSearchRequest,
        actor_context: VerifiedActorContext,
    ) -> RetrievalSearchSuccessEnvelope:
        self._validate_request(request)
        self._validate_actor_binding(request, actor_context)

        try:
            provider_input = DocumentSearchInput(
                request_id=request.request_id,
                query=request.query,
                candidate_k=request.candidate_k,
            )
        except (TypeError, ValueError):
            raise self._invalid_request() from None

        provider_result = await self._provider.search(provider_input, actor_context)
        validated_result = validate_provider_result(
            provider_result,
            request_id=request.request_id,
            candidate_k=request.candidate_k,
            actor_context=actor_context,
        )
        unique_candidates = deduplicate_candidates(validated_result.candidates)
        selected = unique_candidates[: request.final_k]
        if self._metrics is not None:
            self._metrics.observe_candidate_counts(len(validated_result.candidates), len(selected))

        evidence = build_evidence_candidates(
            selected,
            request_id=request.request_id,
            actor_context=actor_context,
            index_version=validated_result.index_version,
        )

        return RetrievalSearchSuccessEnvelope(
            successful=True,
            data=RetrievalSearchData(
                request_id=request.request_id,
                pipeline_variant=request.pipeline_variant,
                retriever_version=RETRIEVER_VERSION,
                index_version=validated_result.index_version,
                embedding_model_version=validated_result.embedding_model_version,
                candidates=evidence,
            ),
            error=None,
        )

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
            or request.pipeline_variant != "A"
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
        actor_context: VerifiedActorContext,
    ) -> None:
        if not isinstance(actor_context, VerifiedActorContext):
            raise AccessDeniedError()
        actor_values = (
            actor_context.tenant_id,
            actor_context.course_id,
            actor_context.actor_user_id,
            actor_context.action,
        )
        if any(not isinstance(value, str) or not value.strip() for value in actor_values):
            raise AccessDeniedError()
        if (
            request.tenant_id != actor_context.tenant_id
            or request.course_id != actor_context.course_id
            or request.actor_user_id != actor_context.actor_user_id
            or request.action != actor_context.action
            or actor_context.action != "chat:ask"
        ):
            raise AccessDeniedError()
