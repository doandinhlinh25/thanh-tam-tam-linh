from datetime import UTC, datetime, timedelta
from inspect import signature
from pathlib import Path
from typing import get_type_hints

import httpx
import pytest
import yaml
from pydantic import ValidationError

from app.clients.document_client import DocumentHttpClient
from app.clients.document_provider import DocumentProvider
from app.clients.document_schemas import (
    DocumentSearchInput,
    DocumentSearchRequest,
    DocumentSearchSuccessEnvelope,
)
from app.core.delegated_actor_context import DelegatedVerifiedActorContext
from app.main import create_app

REPOSITORY_ROOT = Path(__file__).resolve().parents[4]
PROVIDER_DOC = (
    REPOSITORY_ROOT / "services/retrieval-service/docs/document-provider-contract-provisional.md"
)
DOCUMENT_CONTRACT = REPOSITORY_ROOT / "contracts/openapi/document.v1.yaml"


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


def test_provider_consumer_contract_is_explicitly_provisional_and_non_competing():
    documentation = PROVIDER_DOC.read_text(encoding="utf-8-sig")
    existing_contract = yaml.safe_load(DOCUMENT_CONTRACT.read_text(encoding="utf-8-sig"))

    assert "PROVISIONAL — NOT OWNER APPROVED" in documentation
    assert "not an OpenAPI provider contract" in documentation
    assert "/internal/v1/documents/vector-search" in documentation
    assert "/internal/v1/documents/vector-search" not in existing_contract["paths"]
    assert "/internal/v1/retrieval/search" in existing_contract["paths"]
    assert "Provider verification: **NOT TESTED**" in documentation


def test_outbound_request_dto_uses_provisional_camel_case_shape_and_omits_none():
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
