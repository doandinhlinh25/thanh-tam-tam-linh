import json
from datetime import UTC, datetime, timedelta
from inspect import signature
from pathlib import Path
from typing import get_type_hints

import httpx
import pytest
import yaml
from openapi_schema_validator import OAS30Validator
from pydantic import ValidationError

from app.clients.document_client import _DOCUMENT_SEARCH_PATH, DocumentHttpClient
from app.clients.document_provider import DocumentProvider
from app.clients.document_schemas import (
    DocumentSearchInput,
    DocumentSearchRequest,
    DocumentSearchSuccessEnvelope,
)
from app.core.delegated_actor_context import DelegatedVerifiedActorContext
from app.core.errors import ServiceError
from app.main import create_app
from tests.contract.test_openapi_validation import inline
from tests.unit.test_document_client import invoke_search, make_settings

REPOSITORY_ROOT = Path(__file__).resolve().parents[4]
PROVIDER_DOC = (
    REPOSITORY_ROOT / "services/retrieval-service/docs/document-provider-contract-provisional.md"
)
DOCUMENT_CONTRACT = REPOSITORY_ROOT / "contracts/openapi/document.v1.yaml"
EXAMPLES = REPOSITORY_ROOT / "contracts/examples/document-vector-search.v1.json"


def test_document_provider_protocol_matches_concrete_adapter_signature():
    protocol_signature = signature(DocumentProvider.search)
    adapter_signature = signature(DocumentHttpClient.search)

    assert [
        (parameter.name, parameter.kind, parameter.default)
        for parameter in protocol_signature.parameters.values()
    ] == [
        (parameter.name, parameter.kind, parameter.default)
        for parameter in adapter_signature.parameters.values()
    ]
    assert get_type_hints(DocumentProvider.search) == get_type_hints(DocumentHttpClient.search)


def document_schema(name):
    contract = yaml.safe_load(DOCUMENT_CONTRACT.read_text(encoding="utf-8-sig"))
    common = yaml.safe_load((DOCUMENT_CONTRACT.parent / "common.yaml").read_text(encoding="utf-8"))
    return inline({"$ref": f"#/components/schemas/{name}"}, contract, common)


def examples():
    return json.loads(EXAMPLES.read_text(encoding="utf-8"))


def changed(value, change):
    result = {key: item for key, item in value.items() if key != change.get("remove")}
    return {**result, **change.get("set", {})}


def test_document_and_retrieval_own_different_paths():
    contract = yaml.safe_load(DOCUMENT_CONTRACT.read_text(encoding="utf-8-sig"))
    assert _DOCUMENT_SEARCH_PATH in contract["paths"]
    assert "/internal/v1/retrieval/search" not in contract["paths"]
    assert "Provider verification: **NOT TESTED**" in PROVIDER_DOC.read_text(encoding="utf-8-sig")


@pytest.mark.parametrize("name", ["request", "requestWithExpectedIndex"])
def test_valid_requests_agree_between_contract_and_adapter(name):
    value = examples()[name]
    OAS30Validator(document_schema("SearchRequest")).validate(value)
    sent = DocumentSearchRequest.model_validate(value)
    assert sent.model_dump(mode="json", by_alias=True, exclude_none=True) == value


@pytest.mark.parametrize("name", ["success", "empty"])
def test_valid_responses_agree_between_contract_and_adapter(name):
    value = examples()[name]
    OAS30Validator(document_schema("SearchResponse")).validate(value)
    DocumentSearchSuccessEnvelope.model_validate(value)


@pytest.mark.parametrize("name,change", examples()["rejectedRequestChanges"].items())
def test_invalid_requests_are_rejected_by_the_contract(name, change):
    # The adapter drops a null version instead of sending it, so only the contract rejects null.
    value = changed(examples()["request"], change)
    assert not OAS30Validator(document_schema("SearchRequest")).is_valid(value)
    if name != "nullIndexVersion":
        with pytest.raises(ValidationError):
            DocumentSearchRequest.model_validate(value)


@pytest.mark.parametrize("change", examples()["rejectedCandidateChanges"].values())
def test_invalid_candidates_are_rejected_by_both_sides(change):
    value = examples()["success"]
    value["data"]["candidates"][0] = changed(value["data"]["candidates"][0], change)
    assert not OAS30Validator(document_schema("SearchResponse")).is_valid(value)
    with pytest.raises(ValidationError):
        DocumentSearchSuccessEnvelope.model_validate(value)


@pytest.mark.parametrize(
    "name,status,code",
    [
        ("accessDenied", 403, "ACCESS_DENIED"),
        ("indexVersionMismatch", 503, "INDEX_VERSION_MISMATCH"),
    ],
)
async def test_documented_failures_keep_their_code_through_the_adapter(name, status, code):
    example = examples()[name]

    async def document(_request):
        return httpx.Response(
            example["status"],
            stream=httpx.ByteStream(json.dumps(example["body"]).encode()),
            headers={"content-type": "application/json"},
        )

    with pytest.raises(ServiceError) as caught:
        async with DocumentHttpClient(
            make_settings(), transport=httpx.MockTransport(document)
        ) as client:
            await invoke_search(client)
    assert (caught.value.status_code, caught.value.error_code) == (status, code)


def test_outbound_request_dto_uses_camel_case_shape_and_omits_none():
    search_input = DocumentSearchInput(
        request_id="req-contract",
        query="question",
        candidate_k=3,
    )
    request = DocumentSearchRequest.model_validate(
        {
            "requestId": search_input.request_id,
            "scope": "course_only",
            "tenantId": "tenant-from-verified-context",
            "courseId": "course-from-verified-context",
            "actorUserId": "actor-from-verified-context",
            "action": "chat:ask",
            "query": search_input.query,
            "candidateK": search_input.candidate_k,
            "expectedIndexVersion": None,
        }
    )
    payload = request.model_dump(mode="json", by_alias=True, exclude_none=True)

    assert payload == {
        "requestId": "req-contract",
        "scope": "course_only",
        "tenantId": "tenant-from-verified-context",
        "courseId": "course-from-verified-context",
        "actorUserId": "actor-from-verified-context",
        "action": "chat:ask",
        "query": "question",
        "candidateK": 3,
    }
    assert "expectedIndexVersion" not in payload
    assert not {"finalK", "pipelineVariant", "authorization"} & payload.keys()
    with pytest.raises(ValidationError):
        DocumentSearchRequest.model_validate(
            {
                "request_id": "req-contract",
                "scope": "course_only",
                "tenant_id": "tenant",
                "course_id": "course",
                "actor_user_id": "actor",
                "action": "chat:ask",
                "query": "question",
                "candidate_k": 3,
            }
        )


def test_provider_response_dto_requires_tenant_course_and_provider_rank():
    response = DocumentSearchSuccessEnvelope.model_validate(
        {
            "successful": True,
            "data": {
                "requestId": "req-contract",
                "indexVersion": "index-v1",
                "embeddingModelVersion": "embedding-v1",
                "candidates": [
                    {
                        "tenantId": "tenant-1",
                        "courseId": "course-1",
                        "chunkId": "chunk-1",
                        "documentId": "doc-1",
                        "documentVersion": 1,
                        "documentName": "notes.pdf",
                        "pageFrom": 1,
                        "pageTo": 2,
                        "text": "Excerpt",
                        "retrievalScore": 2.4,
                        "rank": 5,
                    }
                ],
            },
            "error": None,
        }
    )

    candidate = response.data.candidates[0]
    assert candidate.tenant_id == "tenant-1"
    assert candidate.course_id == "course-1"
    assert candidate.rank == 5
    assert candidate.retrieval_score == 2.4


class VerifiedTestActor:
    @property
    def is_available(self):
        return True

    async def verify(self, requested, _transport, *, deadline):
        now = datetime.now(UTC)
        return DelegatedVerifiedActorContext(
            request_id=requested.request_id,
            tenant_id=requested.tenant_id,
            course_id=requested.course_id,
            actor_user_id=requested.actor_user_id,
            action=requested.action,
            scope=requested.scope,
            audience="retrieval",
            checked_at=now,
            expires_at=now + timedelta(minutes=1),
        )


@pytest.mark.asyncio
async def test_document_adapter_is_not_wired_into_production_search_route(
    valid_request, service_headers
):
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=create_app(actor_context_verifier=VerifiedTestActor())),
        base_url="http://retrieval.test",
    ) as client:
        response = await client.post(
            "/internal/v1/retrieval/search",
            json=valid_request,
            headers={**service_headers, "X-Actor-Delegation": "ad1_" + "A" * 43},
        )

    assert response.status_code == 503
    assert response.json()["error"]["errorCode"] == "DEPENDENCY_UNAVAILABLE"
    assert response.json()["data"] is None
