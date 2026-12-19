import math

import pytest
from pydantic import ValidationError

from app.api.schemas.retrieval import (
    ApiFailureResponse,
    EvidenceCandidate,
    RerankedSearchData,
    RetrievalSearchRequest,
    RetrievalSearchSuccessEnvelope,
)
from app.core.config import get_settings


def payload(**overrides):
    value = {
        "request_id": "req-1",
        "scope": "course_only",
        "tenant_id": "tenant-1",
        "course_id": "course-1",
        "actor_user_id": "user-1",
        "action": "chat:ask",
        "query": "A question",
        "pipeline_variant": "A",
    }
    value.update(overrides)
    return value


def test_omitted_k_fields_resolve_from_server_settings(configured_environment):
    request = RetrievalSearchRequest.model_validate(payload())
    assert request.candidate_k == get_settings().retrieval_default_candidate_k == 20
    assert request.final_k == get_settings().retrieval_default_final_k == 8


@pytest.mark.parametrize("field", ["candidate_k", "final_k"])
def test_explicit_null_k_is_rejected(field):
    with pytest.raises(ValidationError):
        RetrievalSearchRequest.model_validate(payload(**{field: None}))


@pytest.mark.parametrize(
    "overrides",
    [
        {"scope": "personal_only"},
        {"action": "document:read"},
        {"pipeline_variant": "B"},
        {"unknown": "field"},
        {"query": "   "},
        {"tenant_id": " "},
        {"candidate_k": True},
        {"candidate_k": "20"},
        {"candidate_k": 0},
        {"final_k": 101},
        {"candidate_k": 4, "final_k": 5},
    ],
)
def test_invalid_search_request_is_rejected(overrides):
    with pytest.raises(ValidationError):
        RetrievalSearchRequest.model_validate(payload(**overrides))


def test_query_limit_is_configurable(monkeypatch):
    monkeypatch.setenv("RETRIEVAL_MAX_QUERY_LENGTH", "10")
    get_settings.cache_clear()
    with pytest.raises(ValidationError):
        RetrievalSearchRequest.model_validate(payload(query="12345678901"))
    get_settings.cache_clear()


def test_configured_k_cap_is_enforced(monkeypatch):
    monkeypatch.setenv("RETRIEVAL_DEFAULT_CANDIDATE_K", "3")
    monkeypatch.setenv("RETRIEVAL_DEFAULT_FINAL_K", "2")
    monkeypatch.setenv("RETRIEVAL_MAX_K", "4")
    get_settings.cache_clear()
    with pytest.raises(ValidationError):
        RetrievalSearchRequest.model_validate(payload(candidate_k=5, final_k=2))
    get_settings.cache_clear()


def valid_candidate(**overrides):
    value = {
        "evidence_id": "ev-1",
        "chunk_id": "chunk-1",
        "document_id": "doc-1",
        "document_version": 1,
        "document_name": "notes.pdf",
        "page_from": 2,
        "page_to": 3,
        "text": "Evidence text.",
        "retrieval_score": 0.83,
        "rank": 1,
    }
    value.update(overrides)
    return value


def test_candidate_provenance_and_page_range_are_validated():
    candidate = EvidenceCandidate.model_validate(valid_candidate())
    assert candidate.document_version == 1
    assert candidate.page_from == 2
    with pytest.raises(ValidationError):
        EvidenceCandidate.model_validate(valid_candidate(page_from=3, page_to=2))
    with pytest.raises(ValidationError):
        EvidenceCandidate.model_validate(valid_candidate(document_version=0))
    with pytest.raises(ValidationError):
        EvidenceCandidate.model_validate(valid_candidate(document_id="  "))


@pytest.mark.parametrize("score", [math.nan, math.inf, -math.inf, True, "0.8"])
def test_non_finite_or_non_numeric_score_is_rejected(score):
    with pytest.raises(ValidationError):
        EvidenceCandidate.model_validate(valid_candidate(retrieval_score=score))


def test_success_envelope_requires_error_null():
    data = {
        "request_id": "req-1",
        "pipeline_variant": "A",
        "retriever_version": "0.1.0",
        "index_version": "idx-v1",
        "embedding_model_version": "model-v1",
        "candidates": [],
    }
    success = RetrievalSearchSuccessEnvelope.model_validate(
        {"successful": True, "data": data, "error": None}
    )
    assert success.error is None
    with pytest.raises(ValidationError):
        RetrievalSearchSuccessEnvelope.model_validate({"successful": True, "data": data})
    with pytest.raises(ValidationError):
        RetrievalSearchSuccessEnvelope.model_validate(
            {
                "successful": True,
                "data": data,
                "error": {"errorCode": "ACCESS_DENIED"},
            }
        )


def test_failure_envelope_matches_common_api_error_case():
    result = ApiFailureResponse.model_validate(
        {
            "successful": False,
            "data": None,
            "error": {
                "errorCode": "ACCESS_DENIED",
                "errorMessage": "Denied.",
                "fieldErrors": {},
            },
        }
    )
    assert result.error.error_code == "ACCESS_DENIED"


def test_variant_b_is_accepted_only_when_the_reranker_is_enabled(monkeypatch):
    monkeypatch.setenv("RETRIEVAL_RERANKER_ENABLED", "true")
    get_settings.cache_clear()
    request = RetrievalSearchRequest.model_validate(payload(pipeline_variant="B"))
    assert request.pipeline_variant == "B"
    with pytest.raises(ValidationError):
        RetrievalSearchRequest.model_validate(payload(pipeline_variant="C"))


@pytest.mark.parametrize(
    "applied,degraded,reason",
    [
        (True, True, "RERANKER_TIMEOUT"),
        (False, False, None),
        (True, False, "X"),
        (False, True, None),
    ],
)
def test_reranked_data_rejects_contradictory_flags(applied, degraded, reason):
    with pytest.raises(ValidationError):
        RerankedSearchData(
            request_id="req-1",
            pipeline_variant="B",
            retriever_version="dense-a-v1",
            index_version="index-v1",
            embedding_model_version="embedding-v1",
            reranker_version="rerank-v1",
            reranker_applied=applied,
            reranker_degraded=degraded,
            degraded_reason=reason,
            candidates=[],
        )
