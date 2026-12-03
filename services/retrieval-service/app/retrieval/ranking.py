from app.clients.document_schemas import DocumentCandidateResult
from app.core.errors import UpstreamInvalidResponseError

CandidateIdentity = tuple[str, str, str, int, str]


def canonical_candidate_identity(candidate: DocumentCandidateResult) -> CandidateIdentity:
    """Identity is scoped to tenant, course, document version and stable chunk ID."""
    return (
        candidate.tenant_id,
        candidate.course_id,
        candidate.document_id,
        candidate.document_version,
        candidate.chunk_id,
    )


def _immutable_provenance(
    candidate: DocumentCandidateResult,
) -> tuple[str, int, int, str]:
    return (
        candidate.document_name,
        candidate.page_from,
        candidate.page_to,
        candidate.text,
    )


def deduplicate_candidates(
    candidates: tuple[DocumentCandidateResult, ...],
) -> tuple[DocumentCandidateResult, ...]:
    """Keep the first provider occurrence; reject conflicting copies of one identity."""
    first_by_identity: dict[CandidateIdentity, DocumentCandidateResult] = {}
    ordered: list[DocumentCandidateResult] = []

    for candidate in candidates:
        identity = canonical_candidate_identity(candidate)
        first = first_by_identity.get(identity)
        if first is None:
            first_by_identity[identity] = candidate
            ordered.append(candidate)
            continue
        if _immutable_provenance(first) != _immutable_provenance(candidate):
            raise UpstreamInvalidResponseError()

    return tuple(ordered)
