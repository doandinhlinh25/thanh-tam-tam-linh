import json
import time
from datetime import UTC, datetime, timedelta

import httpx
import pytest

from app.api.schemas.retrieval import RetrievalSearchRequest
from app.clients.document_client import DocumentHttpClient
from app.core.actor_delegation import OpaqueActorDelegation
from app.core.config import Settings
from app.core.delegated_actor_context import (
    DelegatedVerifiedActorContext,
    DelegationTransportContext,
)
from app.core.errors import (
    AccessDeniedError,
    RetrievalUnavailableError,
    UpstreamInvalidResponseError,
    UpstreamTimeoutError,
)
from app.retrieval.service import RetrievalService

SERVICE_TOKEN = "retrieval-to-document-service-token-001"


class BodyStream(httpx.AsyncByteStream):
    def __init__(self, body: bytes) -> None:
        self.body = body
        self.closed = False

    async def __aiter__(self):
        yield self.body

    async def aclose(self) -> None:
        self.closed = True


def response(
    status_code: int, body: object, headers: dict[str, str] | None = None
) -> httpx.Response:
    payload = body if isinstance(body, bytes) else json.dumps(body).encode("utf-8")
    response_headers = {"content-type": "application/json", **(headers or {})}
    return httpx.Response(status_code, stream=BodyStream(payload), headers=response_headers)


def settings() -> Settings:
    return Settings(
        app_env="test",
        chat_to_retrieval_service_token="chat-to-retrieval-token-for-tests-001",
        document_base_url="https://document.test",
        retrieval_to_document_token=SERVICE_TOKEN,
    )


def actor() -> DelegatedVerifiedActorContext:
    now = datetime.now(UTC)
    return DelegatedVerifiedActorContext(
        request_id="req-a",
        tenant_id="tenant-a",
        course_id="course-a",
        actor_user_id="user-a",
        action="chat:ask",
        scope="course_only",
        audience="retrieval",
        checked_at=now,
        expires_at=now + timedelta(minutes=1),
    )


def proof() -> DelegationTransportContext:
    return DelegationTransportContext(OpaqueActorDelegation("ad1_" + "A" * 43))


async def search(service: RetrievalService, search_request: RetrievalSearchRequest):
    return await service.search(search_request, actor(), proof(), deadline=time.monotonic() + 5)


def request() -> RetrievalSearchRequest:
    return RetrievalSearchRequest.model_validate(
        {
            "request_id": "req-a",
            "scope": "course_only",
            "tenant_id": "tenant-a",
            "course_id": "course-a",
            "actor_user_id": "user-a",
            "action": "chat:ask",
            "query": "Find evidence",
            "candidate_k": 4,
            "final_k": 2,
            "pipeline_variant": "A",
        }
    )


def wire_candidate(chunk_id: str = "chunk-a", **overrides: object) -> dict[str, object]:
    value: dict[str, object] = {
        "tenantId": "tenant-a",
        "courseId": "course-a",
        "chunkId": chunk_id,
        "documentId": "document-a",
        "documentVersion": 1,
        "documentName": "source.pdf",
        "pageFrom": 2,
        "pageTo": 3,
        "text": f"Text for {chunk_id}",
        "retrievalScore": 0.7,
        "rank": 10,
    }
    value.update(overrides)
    return value


def success_body(candidates: list[dict[str, object]]) -> dict[str, object]:
    return {
        "successful": True,
        "data": {
            "requestId": "req-a",
            "indexVersion": "index-v1",
            "embeddingModelVersion": "embedding-v1",
            "candidates": candidates,
        },
        "error": None,
    }


async def run_adapter(body_or_error: object) -> tuple[object, list[httpx.Request]]:
    observed: list[httpx.Request] = []

    def handler(incoming: httpx.Request) -> httpx.Response:
        observed.append(incoming)
        if isinstance(body_or_error, BaseException):
            raise body_or_error
        if isinstance(body_or_error, bytes):
            return response(200, body_or_error)
        return response(200, body_or_error)

    client = DocumentHttpClient(settings(), transport=httpx.MockTransport(handler))
    async with client:
        result = await search(RetrievalService(client), request())
    return result, observed


@pytest.mark.asyncio
async def test_valid_document_response_flows_to_top_k_evidence():
    result, observed = await run_adapter(
        success_body([wire_candidate("a"), wire_candidate("b"), wire_candidate("c")])
    )
    assert result.successful is True
    assert [item.chunk_id for item in result.data.candidates] == ["a", "b"]
    assert [item.rank for item in result.data.candidates] == [1, 2]
    assert result.data.index_version == "index-v1"
    assert len(observed) == 1


@pytest.mark.asyncio
async def test_valid_duplicate_document_candidates_are_deduplicated():
    first = wire_candidate("a", rank=8, retrievalScore=0.4)
    duplicate = wire_candidate("a", rank=2, retrievalScore=0.9)
    result, _ = await run_adapter(success_body([first, wire_candidate("b"), duplicate]))
    assert [item.chunk_id for item in result.data.candidates] == ["a", "b"]
    assert result.data.candidates[0].rank == 1
    assert result.data.candidates[0].retrieval_score == 0.4


@pytest.mark.asyncio
async def test_empty_document_response_returns_successful_empty_result():
    result, _ = await run_adapter(success_body([]))
    assert result.successful is True
    assert result.data.candidates == []


@pytest.mark.asyncio
async def test_cross_tenant_document_candidate_rejects_whole_response():
    with pytest.raises(UpstreamInvalidResponseError):
        await run_adapter(success_body([wire_candidate("a", tenantId="tenant-b")]))


@pytest.mark.asyncio
async def test_conflicting_duplicate_rejects_whole_result():
    with pytest.raises(UpstreamInvalidResponseError):
        await run_adapter(
            success_body(
                [
                    wire_candidate("a"),
                    wire_candidate("b"),
                    wire_candidate("a", text="different immutable text"),
                ]
            )
        )


@pytest.mark.asyncio
async def test_document_timeout_propagates_without_becoming_empty_success():
    with pytest.raises(UpstreamTimeoutError):
        await run_adapter(httpx.ReadTimeout("upstream detail must not leak"))
    with pytest.raises(RetrievalUnavailableError):
        await run_adapter(httpx.ConnectError("connection detail must not leak"))


@pytest.mark.asyncio
async def test_malformed_document_wire_response_maps_to_upstream_invalid_response():
    with pytest.raises(UpstreamInvalidResponseError):
        await run_adapter(b'{"successful": true, "data": {"partial": true}, "error": null}')


@pytest.mark.asyncio
async def test_provider_forbidden_response_propagates_as_access_denied():
    body = {
        "successful": False,
        "data": None,
        "error": {
            "errorCode": "ACCESS_DENIED",
            "errorMessage": "denied",
            "fieldErrors": {},
        },
    }

    def forbidden_handler(_request: httpx.Request) -> httpx.Response:
        return response(403, body)

    async with DocumentHttpClient(
        settings(), transport=httpx.MockTransport(forbidden_handler)
    ) as client:
        with pytest.raises(AccessDeniedError):
            await search(RetrievalService(client), request())


@pytest.mark.asyncio
async def test_adapter_orchestrator_does_not_retry_upstream_call():
    calls = 0

    def handler(_request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return response(503, {"unavailable": True})

    async with DocumentHttpClient(settings(), transport=httpx.MockTransport(handler)) as client:
        with pytest.raises(RetrievalUnavailableError):
            await search(RetrievalService(client), request())
    assert calls == 1
