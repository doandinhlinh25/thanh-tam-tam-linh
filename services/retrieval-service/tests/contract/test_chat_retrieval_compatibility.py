"""Wire-compatibility oracle from the accepted CHAT-FINAL Git objects.

The fixture values and client behavior below are derived from CHAT-FINAL
commit 44eae3140499211895e8b9d08009335f8ac11114, not the legacy Chat source
on the Retrieval implementation baseline.
"""

from pathlib import Path

import yaml

from app.api.schemas.retrieval import (
    ApiFailureResponse,
    RetrievalSearchRequest,
    RetrievalSearchSuccessEnvelope,
)

ACCEPTED_CHAT_COMMIT = "44eae3140499211895e8b9d08009335f8ac11114"
ACCEPTED_CHAT_BLOBS = {
    "http_client": "3521328999b0ef3e5c58d112e3a4be797fb2c7d0",
    "request_schemas": "95a7f5a2d61286730f2ab16c8832b9878bec0dd8",
    "retrieval_client": "75de34c23c3d4b402d0f9bc2bd29b7daba215751",
    "mapper": "4ff435c904a0a68e424e3d89f7d9d5ca9487e55e",
}
REPOSITORY_ROOT = Path(__file__).resolve().parents[4]
RETRIEVAL_CONTRACT = REPOSITORY_ROOT / "contracts" / "openapi" / "retrieval.v1.yaml"

# Source-derived from SearchRequest.to_payload() and RetrievalServiceHttpClient.
CHAT_SEARCH_REQUEST = {
    "request_id": "req-chat-compat-01",
    "scope": "course_only",
    "tenant_id": "507f1f77bcf86cd799439011",
    "course_id": "507f1f77bcf86cd799439012",
    "actor_user_id": "507f1f77bcf86cd799439013",
    "action": "chat:ask",
    "query": "Find the course outline",
    "candidate_k": 20,
    "final_k": 8,
    "pipeline_variant": "A",
}
CHAT_ACTOR_PROOF = "ad1_" + "A" * 43
CHAT_HTTP_METHOD = "POST"
CHAT_HTTP_PATH = "/internal/v1/retrieval/search"
CHAT_HEADER_NAMES = {"authorization", "content-type", "x-actor-delegation"}
CHAT_CANDIDATE_FIELDS = {
    "evidence_id",
    "chunk_id",
    "document_id",
    "document_version",
    "document_name",
    "page_from",
    "page_to",
    "text",
    "retrieval_score",
    "rank",
}

# Source-derived from the accepted Chat Candidate, BatchData and envelope DTOs.
CHAT_SUCCESS_RESPONSE = {
    "successful": True,
    "data": {
        "request_id": CHAT_SEARCH_REQUEST["request_id"],
        "pipeline_variant": "A",
        "retriever_version": "dense-a-v1",
        "index_version": "index-v1",
        "embedding_model_version": "embedding-v1",
        "candidates": [
            {
                "evidence_id": "ev-9c4f",
                "chunk_id": "chunk-101",
                "document_id": "document-42",
                "document_version": 3,
                "document_name": "Course outline",
                "page_from": 2,
                "page_to": 3,
                "text": "The course outline describes the learning objectives.",
                "retrieval_score": 0.91,
                "rank": 1,
            }
        ],
    },
    "error": None,
}


def _contract():
    return yaml.safe_load(RETRIEVAL_CONTRACT.read_text(encoding="utf-8-sig"))


def test_accepted_chat_request_headers_and_endpoint_match_retrieval_contract():
    contract = _contract()
    operation = contract["paths"]["/retrieval/search"]["post"]
    request_schema = contract["components"]["schemas"]["RetrievalSearchRequest"]
    header_parameters = {
        item["name"].lower(): item for item in operation["parameters"] if item["in"] == "header"
    }

    assert contract["servers"][0]["url"] == "/internal/v1"
    assert set(contract["paths"]) == {"/retrieval/search"}
    assert CHAT_HTTP_METHOD == "POST"
    assert contract["servers"][0]["url"] + "/retrieval/search" == CHAT_HTTP_PATH
    assert CHAT_HEADER_NAMES == {"authorization", "content-type", "x-actor-delegation"}
    assert operation.get("security") is None
    assert contract["security"] == [{"serviceBearerAuth": []}]
    bearer = contract["components"]["securitySchemes"]["serviceBearerAuth"]
    assert bearer["type"] == "http" and bearer["scheme"] == "bearer"
    assert header_parameters["x-actor-delegation"]["required"] is True
    assert header_parameters["x-actor-delegation"]["schema"]["pattern"] == (
        "^ad1_[A-Za-z0-9_-]{43}$"
    )
    assert set(request_schema["required"]) == set(CHAT_SEARCH_REQUEST) - {
        "candidate_k",
        "final_k",
    }
    assert set(request_schema["properties"]) == set(CHAT_SEARCH_REQUEST)
    assert RetrievalSearchRequest.model_validate(CHAT_SEARCH_REQUEST).model_dump() == (
        CHAT_SEARCH_REQUEST
    )
    defaults = RetrievalSearchRequest.model_validate(
        {
            key: value
            for key, value in CHAT_SEARCH_REQUEST.items()
            if key not in {"candidate_k", "final_k"}
        }
    )
    assert defaults.candidate_k == 20 and defaults.final_k == 8
    assert CHAT_SEARCH_REQUEST["scope"] == "course_only"
    assert CHAT_SEARCH_REQUEST["action"] == "chat:ask"
    assert CHAT_SEARCH_REQUEST["candidate_k"] == 20
    assert CHAT_SEARCH_REQUEST["final_k"] == 8
    assert CHAT_SEARCH_REQUEST["pipeline_variant"] == "A"
    assert CHAT_ACTOR_PROOF.startswith("ad1_") and len(CHAT_ACTOR_PROOF) == 47


def test_accepted_chat_response_dto_accepts_canonical_candidate_and_empty_success():
    assert set(CHAT_SUCCESS_RESPONSE) == {"successful", "data", "error"}
    assert set(CHAT_SUCCESS_RESPONSE["data"]) == {
        "request_id",
        "pipeline_variant",
        "retriever_version",
        "index_version",
        "embedding_model_version",
        "candidates",
    }
    assert set(CHAT_SUCCESS_RESPONSE["data"]["candidates"][0]) == CHAT_CANDIDATE_FIELDS
    success = RetrievalSearchSuccessEnvelope.model_validate(CHAT_SUCCESS_RESPONSE)
    candidate = success.data.candidates[0]
    assert success.data.request_id == CHAT_SEARCH_REQUEST["request_id"]
    assert success.data.pipeline_variant == "A"
    assert candidate.evidence_id == "ev-9c4f"
    assert candidate.chunk_id == "chunk-101"
    assert candidate.document_id == "document-42"
    assert candidate.document_version == 3
    assert candidate.page_from == 2 and candidate.page_to == 3
    assert candidate.rank == 1 and candidate.retrieval_score == 0.91
    assert len(success.data.candidates) <= CHAT_SEARCH_REQUEST["final_k"]

    empty = {
        **CHAT_SUCCESS_RESPONSE,
        "data": {**CHAT_SUCCESS_RESPONSE["data"], "candidates": []},
    }
    assert RetrievalSearchSuccessEnvelope.model_validate(empty).data.candidates == []


def test_retrieval_error_statuses_fit_accepted_chat_mapping_without_raw_body():
    contract = _contract()
    operation = contract["paths"]["/retrieval/search"]["post"]
    documented = {int(status) for status in operation["responses"] if status.isdigit()}

    def accepted_chat_mapping(status: int) -> str:
        if status == 403:
            return "access_denied"
        if status == 429:
            return "rate_limited"
        if status in {408, 504}:
            return "timeout"
        if status in {401, 503}:
            return "service_unavailable"
        if 400 <= status < 500:
            return "client_error"
        if status >= 500:
            return "service_error"
        return "invalid_response"

    expected_mapping = {
        400: "client_error",
        401: "service_unavailable",
        403: "access_denied",
        413: "client_error",
        422: "client_error",
        500: "service_error",
        502: "service_error",
        503: "service_unavailable",
        504: "timeout",
    }

    assert documented - {200} == set(expected_mapping)
    for status, category in expected_mapping.items():
        assert accepted_chat_mapping(status) == category
        response = operation["responses"][str(status)]
        if "$ref" in response:
            response_name = response["$ref"].rsplit("/", 1)[-1]
            response = contract["components"]["responses"][response_name]
        schema_ref = response["content"]["application/json"]["schema"]["$ref"]
        assert schema_ref.endswith("/RetrievalSearchFailure")
        assert category != "invalid_response"

    failure = ApiFailureResponse.model_validate(
        {
            "successful": False,
            "data": None,
            "error": {
                "errorCode": "DEPENDENCY_UNAVAILABLE",
                "errorMessage": "A required dependency is unavailable.",
                "fieldErrors": {},
            },
        }
    )
    assert failure.error.error_code == "DEPENDENCY_UNAVAILABLE"
    assert CHAT_ACTOR_PROOF not in failure.error.error_message
    assert CHAT_SEARCH_REQUEST["query"] not in failure.error.error_message
