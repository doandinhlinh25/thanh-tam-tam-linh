import hashlib
import json

from app.api.schemas.retrieval import EvidenceCandidate
from app.clients.document_schemas import DocumentCandidateResult
from app.core.actor_context import VerifiedActorContext
from app.core.errors import ServiceError
from app.retrieval.ranking import canonical_candidate_identity


def canonical_evidence_payload(
    *,
    request_id: str,
    actor_context: VerifiedActorContext,
    candidate: DocumentCandidateResult,
    index_version: str,
) -> dict[str, object]:
    return {
        "schema_version": "evidence-id-v1",
        "request_id": request_id,
        "tenant_id": actor_context.tenant_id,
        "course_id": actor_context.course_id,
        "document_id": candidate.document_id,
        "document_version": candidate.document_version,
        "chunk_id": candidate.chunk_id,
        "page_from": candidate.page_from,
        "page_to": candidate.page_to,
        "index_version": index_version,
    }


def generate_evidence_id(
    *,
    request_id: str,
    actor_context: VerifiedActorContext,
    candidate: DocumentCandidateResult,
    index_version: str,
) -> str:
    canonical_bytes = json.dumps(
        canonical_evidence_payload(
            request_id=request_id,
            actor_context=actor_context,
            candidate=candidate,
            index_version=index_version,
        ),
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
        allow_nan=False,
    ).encode("utf-8")
    return f"ev1_{hashlib.sha256(canonical_bytes).hexdigest()}"


def build_evidence_candidates(
    candidates: tuple[DocumentCandidateResult, ...],
    *,
    request_id: str,
    actor_context: VerifiedActorContext,
    index_version: str,
) -> list[EvidenceCandidate]:
    mapped: list[EvidenceCandidate] = []
    identity_by_evidence_id: dict[str, tuple[str, str, str, int, str]] = {}

    for final_rank, candidate in enumerate(candidates, start=1):
        identity = canonical_candidate_identity(candidate)
        evidence_id = generate_evidence_id(
            request_id=request_id,
            actor_context=actor_context,
            candidate=candidate,
            index_version=index_version,
        )
        if evidence_id in identity_by_evidence_id:
            raise ServiceError(
                500,
                "INTERNAL_ERROR",
                "The retrieval result could not be completed.",
            )
        identity_by_evidence_id[evidence_id] = identity

        mapped.append(
            EvidenceCandidate(
                evidence_id=evidence_id,
                chunk_id=candidate.chunk_id,
                document_id=candidate.document_id,
                document_version=candidate.document_version,
                document_name=candidate.document_name,
                page_from=candidate.page_from,
                page_to=candidate.page_to,
                text=candidate.text,
                retrieval_score=candidate.retrieval_score,
                rank=final_rank,
            )
        )

    return mapped
