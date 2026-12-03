from dataclasses import replace

import pytest

from app.clients.document_schemas import DocumentCandidateResult
from app.core.errors import UpstreamInvalidResponseError
from app.retrieval.ranking import canonical_candidate_identity, deduplicate_candidates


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
        "text": "Evidence",
        "retrieval_score": 0.5,
        "rank": 1,
    }
    values.update(overrides)
    return DocumentCandidateResult(**values)


def test_identity_uses_tenant_course_document_version_and_chunk():
    assert canonical_candidate_identity(candidate()) == (
        "tenant-a",
        "course-a",
        "document-a",
        1,
        "chunk-a",
    )


def test_no_duplicates_preserves_provider_sequence_and_does_not_mutate():
    source = (candidate(chunk_id="a"), candidate(chunk_id="b"))
    assert deduplicate_candidates(source) == source
    assert source[0].chunk_id == "a"


def test_non_adjacent_duplicate_keeps_first_and_preserves_order():
    first = candidate(chunk_id="a", rank=9, retrieval_score=0.4)
    duplicate = replace(first, rank=2, retrieval_score=99.0)
    source = (first, candidate(chunk_id="b"), duplicate, candidate(chunk_id="c"))
    result = deduplicate_candidates(source)
    assert [item.chunk_id for item in result] == ["a", "b", "c"]
    assert result[0] is first
    assert result[0].rank == 9
    assert result[0].retrieval_score == 0.4


def test_all_candidates_with_same_identity_reduce_to_first():
    first = candidate()
    assert deduplicate_candidates((first, replace(first, rank=3))) == (first,)


@pytest.mark.parametrize(
    "field,value",
    [
        ("page_from", 3),
        ("page_to", 3),
        ("text", "different text"),
        ("document_name", "renamed.pdf"),
    ],
)
def test_conflicting_immutable_provenance_rejects_whole_set(field, value):
    first = candidate()
    conflict = replace(first, **{field: value})
    with pytest.raises(UpstreamInvalidResponseError):
        deduplicate_candidates((first, candidate(chunk_id="other"), conflict))


@pytest.mark.parametrize(
    "overrides",
    [
        {"document_id": "document-b"},
        {"document_version": 2},
        {"tenant_id": "tenant-b"},
        {"course_id": "course-b"},
    ],
)
def test_same_chunk_id_with_distinct_canonical_identity_is_not_deduplicated(overrides):
    first = candidate()
    second = replace(first, **overrides)
    assert deduplicate_candidates((first, second)) == (first, second)


def test_duplicate_conflict_after_final_top_k_boundary_is_still_seen_by_deduplication():
    first = candidate(chunk_id="first")
    source = (
        first,
        candidate(chunk_id="second"),
        candidate(chunk_id="third"),
        replace(first, text="conflict"),
    )
    with pytest.raises(UpstreamInvalidResponseError):
        deduplicate_candidates(source)
