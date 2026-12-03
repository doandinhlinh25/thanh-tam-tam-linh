from math import isfinite

from app.clients.document_schemas import DocumentCandidateResult, DocumentSearchResult
from app.core.actor_context import VerifiedActorContext
from app.core.errors import UpstreamInvalidResponseError


def _valid_nonblank(value: object) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _finite_number(value: object) -> bool:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    try:
        return isfinite(float(value))
    except (OverflowError, ValueError):
        return False


def validate_provider_result(
    result: object,
    *,
    request_id: str,
    candidate_k: int,
    actor_context: VerifiedActorContext,
) -> DocumentSearchResult:
    """Validate normalized provider invariants for the complete candidate set."""
    if not isinstance(result, DocumentSearchResult):
        raise UpstreamInvalidResponseError()
    if (
        not _valid_nonblank(result.request_id)
        or result.request_id != request_id
        or not _valid_nonblank(result.index_version)
        or not _valid_nonblank(result.embedding_model_version)
        or not isinstance(result.candidates, tuple)
        or len(result.candidates) > candidate_k
    ):
        raise UpstreamInvalidResponseError()

    for candidate in result.candidates:
        _validate_candidate(candidate, actor_context)

    return result


def _validate_candidate(
    candidate: object,
    actor_context: VerifiedActorContext,
) -> None:
    if not isinstance(candidate, DocumentCandidateResult):
        raise UpstreamInvalidResponseError()

    string_fields = (
        candidate.tenant_id,
        candidate.course_id,
        candidate.chunk_id,
        candidate.document_id,
        candidate.document_name,
        candidate.text,
    )
    if any(not _valid_nonblank(value) for value in string_fields):
        raise UpstreamInvalidResponseError()
    if (
        candidate.tenant_id != actor_context.tenant_id
        or candidate.course_id != actor_context.course_id
    ):
        raise UpstreamInvalidResponseError()

    if (
        isinstance(candidate.document_version, bool)
        or not isinstance(candidate.document_version, int)
        or candidate.document_version < 1
        or isinstance(candidate.page_from, bool)
        or not isinstance(candidate.page_from, int)
        or candidate.page_from < 1
        or isinstance(candidate.page_to, bool)
        or not isinstance(candidate.page_to, int)
        or candidate.page_to < candidate.page_from
        or isinstance(candidate.rank, bool)
        or not isinstance(candidate.rank, int)
        or candidate.rank < 1
        or not _finite_number(candidate.retrieval_score)
    ):
        raise UpstreamInvalidResponseError()
