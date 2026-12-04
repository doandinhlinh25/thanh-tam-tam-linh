import pytest

from app.ai.retrieval.mapper import RetrievalMapper
from app.ai.retrieval.schemas import SearchRequest
from app.integrations.retrieval_service.exceptions import (
    RetrievalInvalidResponseException,
)


def payload(candidates):
    return {
        "successful": True,
        "error": None,
        "data": {
            "request_id": "r1",
            "pipeline_variant": "A",
            "retriever_version": "retriever-v1",
            "index_version": "index-v2",
            "embedding_model_version": "embed-v3",
            "candidates": candidates,
        },
    }


def candidate(**overrides):
    item = {
        "evidence_id": "e1",
        "chunk_id": "c1",
        "document_id": "d1",
        "document_version": 1,
        "document_name": "Doc",
        "page_from": 1,
        "page_to": 1,
        "text": "Evidence",
        "retrieval_score": -0.4,
        "rank": 1,
    }
    return {**item, **overrides}


def test_strict_canonical_batch_preserves_provider_order_and_score():
    one = candidate(rank=9, retrieval_score=-0.4)
    two = candidate(evidence_id="e2", chunk_id="c2", rank=3, retrieval_score=1.4)
    batch = RetrievalMapper.to_batch(
        payload([one, two]), expected_request_id="r1", expected_final_k=8
    )
    assert [item.evidence_id for item in batch.candidates] == ["e1", "e2"]
    assert [item.chunk_id for item in batch.candidates] == ["c1", "c2"]
    assert [item.rank for item in batch.candidates] == [9, 3]
    assert batch.candidates[0].retrieval_score == -0.4
    assert batch.candidates[1].retrieval_score == 1.4
    assert batch.request_id == "r1"
    assert batch.pipeline_variant == "A"
    assert batch.retriever_version == "retriever-v1"
    assert batch.index_version == "index-v2"
    assert batch.embedding_model_version == "embed-v3"


@pytest.mark.parametrize(
    "bad",
    [
        {"extra": "field"},
        {"rank": 0},
        {"rank": True},
        {"text": ""},
        {"page_to": 0},
        {"page_from": 2, "page_to": 1},
        {"retrieval_score": float("nan")},
    ],
)
def test_malformed_candidate_rejects_whole_batch(bad):
    with pytest.raises(RetrievalInvalidResponseException):
        RetrievalMapper.to_batch(
            payload([candidate(**bad)]),
            expected_request_id="r1",
            expected_final_k=8,
        )


def test_candidate_count_cannot_exceed_requested_final_k():
    candidates = [
        candidate(evidence_id=f"e{index}", rank=index) for index in range(1, 3)
    ]
    with pytest.raises(RetrievalInvalidResponseException):
        RetrievalMapper.to_batch(
            payload(candidates), expected_request_id="r1", expected_final_k=1
        )


@pytest.mark.parametrize(
    "overrides",
    [
        {"successful": False},
        {"error": {"code": "UPSTREAM_ERROR"}},
        {"data": None},
    ],
)
def test_contradictory_or_incomplete_envelope_is_rejected(overrides):
    body = payload([])
    body.update(overrides)
    with pytest.raises(RetrievalInvalidResponseException):
        RetrievalMapper.to_batch(body, expected_request_id="r1", expected_final_k=8)


def test_mismatched_response_request_id_is_rejected():
    with pytest.raises(RetrievalInvalidResponseException):
        RetrievalMapper.to_batch(
            payload([]), expected_request_id="other-request", expected_final_k=8
        )


@pytest.mark.parametrize(
    "field,value",
    [
        ("retriever_version", ""),
        ("index_version", ""),
        ("embedding_model_version", ""),
    ],
)
def test_missing_batch_version_is_rejected(field, value):
    body = payload([])
    body["data"][field] = value
    with pytest.raises(RetrievalInvalidResponseException):
        RetrievalMapper.to_batch(body, expected_request_id="r1", expected_final_k=8)


def test_request_policy_is_fixed_and_boolean_counts_are_rejected():
    request = SearchRequest(
        request_id="r1",
        scope="course_only",
        tenant_id="t",
        course_id="c",
        actor_user_id="a",
        action="chat:ask",
        query="q",
        candidate_k=20,
        final_k=8,
        pipeline_variant="A",
    )
    assert request.to_payload()["candidate_k"] == 20
    payload = request.to_payload()
    assert payload["final_k"] == 8
    assert payload["scope"] == "course_only"
    assert payload["action"] == "chat:ask"
    assert payload["pipeline_variant"] == "A"
    with pytest.raises(ValueError):
        SearchRequest(
            request_id="r1",
            scope="course_only",
            tenant_id="t",
            course_id="c",
            actor_user_id="a",
            action="chat:ask",
            query="q",
            candidate_k=True,
            final_k=8,
            pipeline_variant="A",
        )


@pytest.mark.parametrize(
    "changes",
    [
        {"query": ""},
        {"query": "   "},
        {"query": "q" * 4001},
        {"candidate_k": 0},
        {"candidate_k": 101},
        {"final_k": 0},
        {"final_k": 101},
        {"candidate_k": 8, "final_k": 9},
        {"scope": "combined"},
        {"action": "admin"},
        {"unknown": "field"},
    ],
)
def test_search_request_rejects_invalid_canonical_values(changes):
    values = {
        "request_id": "r1",
        "scope": "course_only",
        "tenant_id": "t1",
        "course_id": "c1",
        "actor_user_id": "a1",
        "action": "chat:ask",
        "query": "question",
        "candidate_k": 20,
        "final_k": 8,
        "pipeline_variant": "A",
    }
    values.update(changes)
    with pytest.raises(ValueError):
        SearchRequest.model_validate(values)


@pytest.mark.parametrize(
    "missing",
    [
        "request_id",
        "scope",
        "tenant_id",
        "course_id",
        "actor_user_id",
        "action",
        "query",
        "pipeline_variant",
    ],
)
def test_search_request_requires_contract_fields(missing):
    values = {
        "request_id": "r1",
        "scope": "course_only",
        "tenant_id": "t1",
        "course_id": "c1",
        "actor_user_id": "a1",
        "action": "chat:ask",
        "query": "question",
        "pipeline_variant": "A",
    }
    values.pop(missing)
    with pytest.raises(ValueError):
        SearchRequest.model_validate(values)


def test_search_request_k_fields_are_optional_with_contract_defaults():
    request = SearchRequest.model_validate(
        {
            "request_id": "r1",
            "scope": "course_only",
            "tenant_id": "t1",
            "course_id": "c1",
            "actor_user_id": "a1",
            "action": "chat:ask",
            "query": "question",
            "pipeline_variant": "A",
        }
    )
    assert request.candidate_k == 20
    assert request.final_k == 8
