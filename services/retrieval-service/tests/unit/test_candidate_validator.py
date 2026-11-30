import pytest

from app.clients.document_schemas import DocumentCandidateResult, DocumentSearchResult
from app.core.actor_context import VerifiedActorContext
from app.core.errors import UpstreamInvalidResponseError
from app.retrieval.candidate_validator import validate_provider_result


def candidate(**overrides: object) -> DocumentCandidateResult:
    values: dict[str, object] = {
        "tenant_id": "tenant-a",
        "course_id": "course-a",
        "chunk_id": "chunk-a",
        "document_id": "document-a",
        "document_version": 1,
        "document_name": "lecture.pdf",
        "page_from": 1,
        "page_to": 2,
        "text": "Evidence text",
        "retrieval_score": 0.5,
        "rank": 1,
    }
    values.update(overrides)
    return DocumentCandidateResult(**values)


def result(candidates: tuple[object, ...], **overrides: object) -> object:
    values: dict[str, object] = {
        "request_id": "req-a",
        "index_version": "idx-v1",
        "embedding_model_version": "embed-v1",
        "candidates": candidates,
    }
    values.update(overrides)
    return DocumentSearchResult(**values)


def actor() -> VerifiedActorContext:
    return VerifiedActorContext("tenant-a", "course-a", "user-a", "chat:ask")


def validate(value: object, *, candidate_k: int = 20):
    return validate_provider_result(
        value,
        request_id="req-a",
        candidate_k=candidate_k,
        actor_context=actor(),
    )


def test_valid_and_empty_provider_results_are_accepted():
    assert validate(result((candidate(),))).candidates[0].chunk_id == "chunk-a"
    assert validate(result(())).candidates == ()


@pytest.mark.parametrize(
    "overrides",
    [
        {"request_id": "wrong"},
        {"index_version": " "},
        {"embedding_model_version": ""},
    ],
)
def test_invalid_result_metadata_is_rejected(overrides):
    with pytest.raises(UpstreamInvalidResponseError):
        validate(result((candidate(),), **overrides))


def test_candidate_count_cannot_exceed_requested_candidate_k():
    with pytest.raises(UpstreamInvalidResponseError):
        validate(result((candidate(), candidate(chunk_id="chunk-b"))), candidate_k=1)


@pytest.mark.parametrize(
    "overrides",
    [
        {"tenant_id": "tenant-other"},
        {"course_id": "course-other"},
        {"chunk_id": " "},
        {"document_id": ""},
        {"document_version": 0},
        {"document_version": True},
        {"document_name": " "},
        {"page_from": 0},
        {"page_to": 0},
        {"page_from": 3, "page_to": 2},
        {"text": "  "},
        {"retrieval_score": float("nan")},
        {"retrieval_score": float("inf")},
        {"retrieval_score": 10**400},
        {"retrieval_score": True},
        {"retrieval_score": "0.5"},
        {"rank": 0},
        {"rank": False},
    ],
)
def test_candidate_invariant_violations_reject_result(overrides):
    with pytest.raises(UpstreamInvalidResponseError):
        validate(result((candidate(**overrides),)))


def test_malformed_candidate_after_final_k_is_still_rejected():
    items = tuple(candidate(chunk_id=f"chunk-{index}") for index in range(8))
    malformed = candidate(chunk_id="late", tenant_id="tenant-other")
    with pytest.raises(UpstreamInvalidResponseError):
        validate(result((*items, malformed)), candidate_k=20)


def test_non_normalized_candidate_object_is_rejected():
    with pytest.raises(UpstreamInvalidResponseError):
        validate(result((object(),)))


def test_non_tuple_candidate_collection_is_rejected():
    malformed = DocumentSearchResult("req-a", "idx-v1", "embed-v1", [candidate()])
    with pytest.raises(UpstreamInvalidResponseError):
        validate(malformed)


def test_candidate_values_are_not_mutated():
    original = candidate()
    source = (original,)
    validated = validate(result(source))
    assert validated.candidates is source
