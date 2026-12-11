import asyncio
import time
from dataclasses import replace
from datetime import UTC, datetime, timedelta

import pytest

from app.api.schemas.retrieval import RetrievalSearchRequest
from app.clients.document_schemas import DocumentCandidateResult, DocumentSearchResult
from app.core.actor_delegation import OpaqueActorDelegation
from app.core.delegated_actor_context import (
    DelegatedVerifiedActorContext,
    DelegationTransportContext,
)
from app.core.errors import (
    AccessDeniedError,
    RetrievalUnavailableError,
    ServiceError,
    UpstreamInvalidResponseError,
)
from app.retrieval.service import RETRIEVER_VERSION, RetrievalService


def request(**overrides: object) -> RetrievalSearchRequest:
    values: dict[str, object] = {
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
    values.update(overrides)
    return RetrievalSearchRequest.model_validate(values)


def actor(**overrides: str) -> DelegatedVerifiedActorContext:
    request_id = overrides.pop("request_id", "req-a")
    values = {
        "tenant_id": "tenant-a",
        "course_id": "course-a",
        "actor_user_id": "user-a",
        "action": "chat:ask",
    }
    values.update(overrides)
    now = datetime.now(UTC)
    return DelegatedVerifiedActorContext(
        request_id=request_id,
        scope="course_only",
        audience="retrieval",
        checked_at=now,
        expires_at=now + timedelta(minutes=1),
        **values,
    )


def proof() -> DelegationTransportContext:
    return DelegationTransportContext(OpaqueActorDelegation("ad1_" + "A" * 43))


async def search(service, search_request, verified_actor):
    return await service.search(
        search_request, verified_actor, proof(), deadline=time.monotonic() + 5
    )


def candidate(chunk_id: str, **overrides: object) -> DocumentCandidateResult:
    values: dict[str, object] = {
        "tenant_id": "tenant-a",
        "course_id": "course-a",
        "chunk_id": chunk_id,
        "document_id": "doc-a",
        "document_version": 1,
        "document_name": "source.pdf",
        "page_from": 1,
        "page_to": 1,
        "text": f"Text {chunk_id}",
        "retrieval_score": 0.4,
        "rank": 1,
    }
    values.update(overrides)
    return DocumentCandidateResult(**values)


def provider_result(candidates: tuple[DocumentCandidateResult, ...]) -> DocumentSearchResult:
    return DocumentSearchResult("req-a", "index-v1", "embed-v1", candidates)


class FakeProvider:
    def __init__(self, result=None, error=None):
        self.result = result or provider_result(())
        self.error = error
        self.calls = []

    async def search(self, request, actor_context, _transport, *, deadline):
        self.calls.append((request, actor_context, deadline))
        if self.error:
            raise self.error
        return self.result


@pytest.mark.asyncio
async def test_orchestrator_calls_provider_once_with_resolved_candidate_k_and_maps_result():
    first = candidate("a", rank=8, retrieval_score=-2.0)
    duplicate = replace(first, rank=3, retrieval_score=7.0)
    provider = FakeProvider(provider_result((first, candidate("b"), duplicate, candidate("c"))))
    service = RetrievalService(provider)
    verified_actor = actor()

    response = await search(service, request(), verified_actor)

    assert len(provider.calls) == 1
    provider_input, passed_actor, _deadline = provider.calls[0]
    assert provider_input.request_id == "req-a"
    assert provider_input.query == "Find evidence"
    assert provider_input.candidate_k == 4
    assert passed_actor == verified_actor
    assert [item.chunk_id for item in response.data.candidates] == ["a", "b"]
    assert [item.rank for item in response.data.candidates] == [1, 2]
    assert response.data.pipeline_variant == "A"
    assert response.data.retriever_version == RETRIEVER_VERSION == "dense-a-v1"
    assert response.data.index_version == "index-v1"
    assert response.data.embedding_model_version == "embed-v1"
    assert response.error is None


@pytest.mark.asyncio
async def test_omitted_k_uses_existing_settings_defaults():
    body = request().model_dump()
    body.pop("candidate_k")
    body.pop("final_k")
    provider = FakeProvider(provider_result(()))
    await search(RetrievalService(provider), RetrievalSearchRequest.model_validate(body), actor())
    assert provider.calls[0][0].candidate_k == 20


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "context",
    [
        actor(tenant_id="tenant-b"),
        actor(course_id="course-b"),
        actor(actor_user_id="user-b"),
        actor(action="document:read"),
    ],
)
async def test_actor_binding_mismatch_fails_before_provider_call(context):
    provider = FakeProvider()
    with pytest.raises(AccessDeniedError):
        await search(RetrievalService(provider), request(), context)
    assert provider.calls == []


@pytest.mark.asyncio
async def test_non_verified_actor_object_fails_before_provider_call():
    provider = FakeProvider()
    with pytest.raises(AccessDeniedError):
        await search(RetrievalService(provider), request(), object())
    assert provider.calls == []


@pytest.mark.asyncio
async def test_provider_failure_is_propagated_without_retry_or_empty_success():
    provider = FakeProvider(error=RetrievalUnavailableError())
    with pytest.raises(RetrievalUnavailableError):
        await search(RetrievalService(provider), request(), actor())
    assert len(provider.calls) == 1


@pytest.mark.asyncio
async def test_cancellation_is_not_swallowed_or_retried():
    provider = FakeProvider(error=asyncio.CancelledError())
    with pytest.raises(asyncio.CancelledError):
        await search(RetrievalService(provider), request(), actor())
    assert len(provider.calls) == 1


@pytest.mark.asyncio
async def test_full_candidate_validation_happens_before_final_top_k_selection():
    good = tuple(candidate(str(index)) for index in range(4))
    bad = candidate("outside-final-k", tenant_id="tenant-b")
    provider = FakeProvider(provider_result((*good, bad)))
    with pytest.raises(UpstreamInvalidResponseError):
        await search(RetrievalService(provider), request(candidate_k=5), actor())


@pytest.mark.asyncio
async def test_empty_provider_result_returns_successful_empty_retrieval_data():
    response = await search(RetrievalService(FakeProvider()), request(), actor())
    assert response.successful is True
    assert response.data.candidates == []
    assert response.error is None


@pytest.mark.asyncio
async def test_short_provider_result_is_not_padded_and_no_second_call_is_made():
    provider = FakeProvider(provider_result((candidate("only"),)))
    response = await search(RetrievalService(provider), request(), actor())
    assert len(response.data.candidates) == 1
    assert len(provider.calls) == 1


@pytest.mark.asyncio
async def test_request_validation_defense_fails_without_provider_call():
    provider = FakeProvider()
    invalid = request().model_copy(update={"candidate_k": 1, "final_k": 2})
    with pytest.raises(ServiceError) as exc_info:
        await search(RetrievalService(provider), invalid, actor())
    assert exc_info.value.error_code == "REQUEST_VALIDATION_FAILED"
    assert provider.calls == []


@pytest.mark.asyncio
async def test_concurrent_searches_do_not_share_mutable_result_state():
    class EchoProvider:
        def __init__(self):
            self.calls = []

        async def search(self, provider_request, _actor, _transport, *, deadline):
            self.calls.append(provider_request.request_id)
            return DocumentSearchResult(provider_request.request_id, "index-v1", "embed-v1", ())

    provider = EchoProvider()
    service = RetrievalService(provider)
    responses = await asyncio.gather(
        search(service, request(request_id="r1"), actor(request_id="r1")),
        search(service, request(request_id="r2"), actor(request_id="r2")),
    )
    assert [response.data.request_id for response in responses] == ["r1", "r2"]
    assert provider.calls == ["r1", "r2"]
