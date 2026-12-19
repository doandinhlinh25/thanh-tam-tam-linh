import asyncio
import gzip
import json
import time
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from pydantic import ValidationError

from app.clients.document_client import DocumentHttpClient
from app.clients.document_schemas import DocumentSearchInput
from app.core.actor_context import ActorContextClaims
from app.core.actor_delegation import OpaqueActorDelegation
from app.core.config import Settings
from app.core.delegated_actor_context import (
    DelegatedVerifiedActorContext,
    DelegationTransportContext,
)
from app.core.errors import (
    AccessDeniedError,
    IndexVersionMismatchError,
    RetrievalUnavailableError,
    UpstreamInvalidResponseError,
    UpstreamTimeoutError,
)

SERVICE_TOKEN = "retrieval-to-document-service-token-001"
REQUEST_ID = "request-001"


def make_settings(**overrides: object) -> Settings:
    values: dict[str, object] = {
        "app_env": "test",
        "chat_to_retrieval_service_token": "chat-to-retrieval-token-for-tests-001",
        "document_base_url": "https://document.internal",
        "retrieval_to_document_token": SERVICE_TOKEN,
    }
    values.update(overrides)
    return Settings(**values)


def make_input(**overrides: object) -> DocumentSearchInput:
    values: dict[str, object] = {
        "request_id": REQUEST_ID,
        "query": "Explain software architecture",
        "candidate_k": 2,
    }
    values.update(overrides)
    return DocumentSearchInput.model_validate(values)


def actor_context(**overrides: str) -> DelegatedVerifiedActorContext:
    values = {
        "tenant_id": "tenant-001",
        "course_id": "course-001",
        "actor_user_id": "user-001",
        "action": "chat:ask",
    }
    values.update(overrides)
    now = datetime.now(UTC)
    return DelegatedVerifiedActorContext(
        request_id=REQUEST_ID,
        scope="course_only",
        audience="retrieval",
        checked_at=now,
        expires_at=now + timedelta(minutes=1),
        **values,
    )


def delegation_transport() -> DelegationTransportContext:
    return DelegationTransportContext(OpaqueActorDelegation("ad1_" + "A" * 43))


async def invoke_search(client, request=None, actor=None):
    return await client.search(
        request or make_input(),
        actor or actor_context(),
        delegation_transport(),
        deadline=time.monotonic() + 5,
    )


def candidate(**overrides: object) -> dict[str, object]:
    value: dict[str, object] = {
        "tenantId": "tenant-001",
        "courseId": "course-001",
        "chunkId": "chunk-001",
        "documentId": "document-001",
        "documentVersion": 1,
        "documentName": "lecture-04.pdf",
        "pageFrom": 4,
        "pageTo": 5,
        "text": "Architecture defines a system's structure.",
        "retrievalScore": 0.83,
        "rank": 7,
    }
    value.update(overrides)
    return value


def success_body(
    candidates: list[dict[str, object]] | None = None,
    **data_overrides: object,
) -> dict[str, object]:
    data: dict[str, object] = {
        "requestId": REQUEST_ID,
        "indexVersion": "index-v1",
        "embeddingModelVersion": "embedding-v1",
        "candidates": [candidate()] if candidates is None else candidates,
    }
    data.update(data_overrides)
    return {"successful": True, "data": data, "error": None}


def body_with_unknown_data_field() -> dict[str, object]:
    body = success_body()
    body["data"]["unknown"] = "field"
    return body


def body_with_unknown_candidate_field() -> dict[str, object]:
    body = success_body()
    body["data"]["candidates"][0]["unknown"] = "field"
    return body


def body_without_data_field(field: str) -> dict[str, object]:
    body = success_body()
    del body["data"][field]
    return body


def body_without_candidate_field(field: str) -> dict[str, object]:
    body = success_body()
    del body["data"]["candidates"][0][field]
    return body


def as_response(
    status_code: int = 200,
    body: object | None = None,
    headers: dict[str, str] | None = None,
) -> httpx.Response:
    response_headers = {"content-type": "application/json", **(headers or {})}
    if isinstance(body, bytes):
        payload = body
    else:
        payload = json.dumps(success_body() if body is None else body).encode("utf-8")
    return httpx.Response(status_code, stream=ChunkStream([payload]), headers=response_headers)


async def run_search(
    response: httpx.Response,
    *,
    settings: Settings | None = None,
    request: DocumentSearchInput | None = None,
    actor: DelegatedVerifiedActorContext | None = None,
) -> object:
    transport = httpx.MockTransport(lambda _request: response)
    async with DocumentHttpClient(settings or make_settings(), transport=transport) as client:
        return await invoke_search(client, request, actor)


def test_outbound_request_uses_only_verified_context_and_provisional_wire_fields():
    observed: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        observed.append(request)
        return as_response()

    async def scenario() -> None:
        async with DocumentHttpClient(
            make_settings(), transport=httpx.MockTransport(handler)
        ) as client:
            result = await invoke_search(client, make_input(), actor_context())
        assert result.request_id == REQUEST_ID

    asyncio.run(scenario())
    sent = observed[0]
    payload = json.loads(sent.content)
    assert sent.method == "POST"
    assert sent.url.path == "/internal/v1/documents/vector-search"
    assert sent.headers.get_list("authorization") == [f"Bearer {SERVICE_TOKEN}"]
    assert sent.headers["content-type"] == "application/json"
    assert sent.headers["accept"] == "application/json"
    assert sent.headers.get_list("accept-encoding") == ["identity"]
    assert payload == {
        "requestId": REQUEST_ID,
        "scope": "course_only",
        "tenantId": "tenant-001",
        "courseId": "course-001",
        "actorUserId": "user-001",
        "action": "chat:ask",
        "query": "Explain software architecture",
        "candidateK": 2,
    }
    assert "finalK" not in payload and "pipelineVariant" not in payload
    assert SERVICE_TOKEN not in sent.content.decode()


async def test_expected_index_version_is_omitted_when_none_and_sent_when_set():
    payloads: list[dict[str, object]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        payloads.append(json.loads(request.content))
        return as_response()

    async with DocumentHttpClient(
        make_settings(), transport=httpx.MockTransport(handler)
    ) as client:
        await invoke_search(client, make_input(), actor_context())
        await invoke_search(client, make_input(expected_index_version="index-v1"), actor_context())

    assert "expectedIndexVersion" not in payloads[0]
    assert payloads[1]["expectedIndexVersion"] == "index-v1"


@pytest.mark.parametrize(
    "invalid_actor",
    [
        actor_context(action="document:read"),
        actor_context(tenant_id=" "),
        actor_context(course_id=" "),
        actor_context(actor_user_id=" "),
        ActorContextClaims("tenant-001", "course-001", "user-001", "chat:ask"),
    ],
)
async def test_invalid_or_unverified_actor_context_fails_before_network(invalid_actor):
    calls = 0

    def handler(_request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return as_response()

    async with DocumentHttpClient(
        make_settings(), transport=httpx.MockTransport(handler)
    ) as client:
        with pytest.raises(AccessDeniedError):
            await invoke_search(client, make_input(), invalid_actor)

    assert calls == 0


@pytest.mark.parametrize(
    "values",
    [
        {"request_id": " "},
        {"query": " "},
        {"query": "q" * 4001},
        {"candidate_k": True},
        {"candidate_k": "2"},
        {"candidate_k": 101},
        {"candidate_k": 0},
        {"unknown": "field"},
    ],
)
def test_internal_search_input_rejects_invalid_and_out_of_scope_fields(values):
    with pytest.raises(ValidationError):
        make_input(**values)


async def test_result_preserves_provider_order_score_rank_and_provenance():
    first = candidate(rank=9, chunkId="chunk-z", retrievalScore=-12.5)
    second = candidate(rank=2, chunkId="chunk-a", retrievalScore=0.01)
    result = await run_search(as_response(body=success_body([first, second])))

    assert [item.chunk_id for item in result.candidates] == ["chunk-z", "chunk-a"]
    assert [item.rank for item in result.candidates] == [9, 2]
    assert [item.retrieval_score for item in result.candidates] == [-12.5, 0.01]
    assert result.candidates[0].document_version == 1
    assert result.candidates[0].page_from == 4
    assert result.index_version == "index-v1"
    assert result.embedding_model_version == "embedding-v1"
    assert not hasattr(result.candidates[0], "evidence_id")


async def test_empty_candidates_are_a_valid_empty_provider_result():
    result = await run_search(as_response(body=success_body([])))
    assert result.candidates == ()


@pytest.mark.parametrize(
    "body",
    [
        {"successful": False, "data": None, "error": {"errorCode": "X"}},
        {"successful": True, "data": success_body()["data"]},
        {"successful": True, "data": success_body()["data"], "error": {"errorCode": "X"}},
        body_with_unknown_data_field(),
        body_with_unknown_candidate_field(),
        body_without_data_field("requestId"),
        body_without_data_field("indexVersion"),
        body_without_data_field("embeddingModelVersion"),
        body_without_data_field("candidates"),
        success_body(requestId="wrong"),
        success_body(indexVersion=""),
        success_body(embeddingModelVersion=""),
        {"successful": True, "data": {"requestId": REQUEST_ID}, "error": None},
        success_body(candidates="not-a-list"),
    ],
)
async def test_invalid_success_envelopes_are_rejected(body):
    with pytest.raises(UpstreamInvalidResponseError):
        await run_search(as_response(body=body))


@pytest.mark.parametrize(
    "missing_field",
    [
        "tenantId",
        "courseId",
        "chunkId",
        "documentId",
        "documentVersion",
        "documentName",
        "pageFrom",
        "pageTo",
        "text",
        "retrievalScore",
        "rank",
    ],
)
async def test_candidate_requires_all_provenance_and_rank_fields(missing_field):
    with pytest.raises(UpstreamInvalidResponseError):
        await run_search(
            as_response(
                body=success_body(
                    [body_without_candidate_field(missing_field)["data"]["candidates"][0]]
                )
            )
        )


async def test_malformed_json_and_non_json_content_type_are_invalid_upstream():
    with pytest.raises(UpstreamInvalidResponseError):
        await run_search(as_response(body=b"{"))
    with pytest.raises(UpstreamInvalidResponseError):
        await run_search(as_response(headers={"content-type": "text/plain"}))


@pytest.mark.parametrize(
    "bad_candidate",
    [
        candidate(tenantId="tenant-other"),
        candidate(courseId="course-other"),
        candidate(documentVersion=0),
        candidate(documentVersion=True),
        candidate(pageFrom=6, pageTo=5),
        candidate(chunkId=" "),
        candidate(documentName=""),
        candidate(text=" "),
        candidate(rank=0),
        candidate(rank=True),
        candidate(retrievalScore=True),
        candidate(retrievalScore="0.8"),
    ],
)
async def test_malformed_or_out_of_scope_candidate_rejects_whole_response(bad_candidate):
    with pytest.raises(UpstreamInvalidResponseError):
        await run_search(as_response(body=success_body([candidate(), bad_candidate])))


async def test_candidate_count_cannot_exceed_requested_k():
    with pytest.raises(UpstreamInvalidResponseError):
        await run_search(as_response(body=success_body([candidate(), candidate(), candidate()])))


@pytest.mark.parametrize("score", [float("nan"), float("inf"), -float("inf")])
async def test_non_finite_provider_score_is_rejected(score):
    body = json.dumps(success_body([candidate(retrievalScore=score)]), allow_nan=True).encode()
    with pytest.raises(UpstreamInvalidResponseError):
        await run_search(as_response(body=body))


async def test_request_id_and_expected_index_version_are_bound_to_response():
    with pytest.raises(UpstreamInvalidResponseError):
        await run_search(as_response(body=success_body(requestId="other")))
    with pytest.raises(UpstreamInvalidResponseError):
        await run_search(
            as_response(body=success_body()),
            request=make_input(expected_index_version="index-old"),
        )


def failure_body(error_code: str) -> dict[str, object]:
    return {
        "successful": False,
        "data": None,
        "error": {
            "errorCode": error_code,
            "errorMessage": "SENSITIVE_UPSTREAM_SENTINEL",
            "fieldErrors": {},
        },
    }


async def test_only_well_formed_explicit_403_access_denial_maps_to_403():
    with pytest.raises(AccessDeniedError) as denied:
        await run_search(as_response(403, failure_body("ACCESS_DENIED")))
    assert "SENSITIVE_UPSTREAM_SENTINEL" not in str(denied.value)

    with pytest.raises(UpstreamInvalidResponseError):
        await run_search(as_response(403, failure_body("DOCUMENT_FORBIDDEN")))
    with pytest.raises(UpstreamInvalidResponseError):
        await run_search(as_response(403, {"error": "ambiguous"}))


@pytest.mark.parametrize(
    ("status", "exception_type"),
    [
        (400, UpstreamInvalidResponseError),
        (401, UpstreamInvalidResponseError),
        (409, UpstreamInvalidResponseError),
        (422, UpstreamInvalidResponseError),
        (429, RetrievalUnavailableError),
        (500, UpstreamInvalidResponseError),
        (502, UpstreamInvalidResponseError),
        (503, RetrievalUnavailableError),
        (504, UpstreamTimeoutError),
        (408, UpstreamTimeoutError),
        (302, UpstreamInvalidResponseError),
    ],
)
async def test_upstream_status_mapping(status, exception_type):
    with pytest.raises(exception_type):
        await run_search(
            as_response(
                status, failure_body("UPSTREAM_ERROR"), {"location": "https://elsewhere.invalid"}
            )
        )


async def test_stale_index_is_reported_as_itself_only_with_its_own_status():
    with pytest.raises(IndexVersionMismatchError) as caught:
        await run_search(as_response(409, failure_body("INDEX_VERSION_MISMATCH")))
    assert (caught.value.status_code, caught.value.error_code) == (503, "INDEX_VERSION_MISMATCH")
    with pytest.raises(UpstreamInvalidResponseError):
        await run_search(as_response(403, failure_body("INDEX_VERSION_MISMATCH")))
    with pytest.raises(UpstreamInvalidResponseError):
        await run_search(as_response(409, {"error": "INDEX_VERSION_MISMATCH"}))


@pytest.mark.parametrize(
    ("transport_error", "exception_type"),
    [
        (httpx.ConnectError("network down"), RetrievalUnavailableError),
        (httpx.ConnectTimeout("connect timeout"), UpstreamTimeoutError),
        (httpx.ReadTimeout("read timeout"), UpstreamTimeoutError),
        (httpx.WriteTimeout("write timeout"), UpstreamTimeoutError),
        (httpx.PoolTimeout("pool timeout"), RetrievalUnavailableError),
    ],
)
async def test_transport_and_phase_timeout_mapping(transport_error, exception_type):
    def handler(_request: httpx.Request) -> httpx.Response:
        raise transport_error

    async with DocumentHttpClient(
        make_settings(), transport=httpx.MockTransport(handler)
    ) as client:
        with pytest.raises(exception_type):
            await invoke_search(client, make_input(), actor_context())


class ChunkStream(httpx.AsyncByteStream):
    def __init__(self, chunks: list[bytes], delay: float = 0) -> None:
        self.chunks = chunks
        self.delay = delay
        self.closed = False
        self.started = asyncio.Event()

    async def __aiter__(self):
        self.started.set()
        for chunk in self.chunks:
            if self.delay:
                await asyncio.sleep(self.delay)
            yield chunk

    async def aclose(self) -> None:
        self.closed = True


async def test_response_body_must_stay_within_limit_without_content_length():
    body = json.dumps(success_body()).encode()
    stream = ChunkStream([body[:12], body[12:]])
    settings = make_settings(document_max_response_bytes=len(body) - 1)

    async with DocumentHttpClient(
        settings,
        transport=httpx.MockTransport(
            lambda _request: httpx.Response(
                200,
                stream=stream,
                headers={"content-type": "application/json"},
            )
        ),
    ) as client:
        with pytest.raises(UpstreamInvalidResponseError):
            await invoke_search(client, make_input(), actor_context())

    assert stream.closed


async def test_response_exactly_at_size_limit_is_accepted():
    body = json.dumps(success_body()).encode()
    stream = ChunkStream([body])
    settings = make_settings(document_max_response_bytes=len(body))

    async with DocumentHttpClient(
        settings,
        transport=httpx.MockTransport(
            lambda _request: httpx.Response(
                200,
                stream=stream,
                headers={"content-type": "application/json", "content-length": str(len(body))},
            )
        ),
    ) as client:
        result = await invoke_search(client, make_input(), actor_context())

    assert len(result.candidates) == 1
    assert stream.closed


async def test_declared_oversized_response_is_rejected_without_consuming_body():
    body = json.dumps(success_body()).encode()
    stream = ChunkStream([body])
    settings = make_settings(document_max_response_bytes=len(body) - 1)
    async with DocumentHttpClient(
        settings,
        transport=httpx.MockTransport(
            lambda _request: httpx.Response(
                200,
                stream=stream,
                headers={"content-type": "application/json", "content-length": str(len(body) + 1)},
            )
        ),
    ) as client:
        with pytest.raises(UpstreamInvalidResponseError):
            await invoke_search(client, make_input(), actor_context())
    assert not stream.started.is_set()
    assert stream.closed


async def test_compressed_response_is_rejected_before_decoding():
    body = json.dumps(success_body()).encode()
    compressed = gzip.compress(body)
    assert len(compressed) < len(body)
    stream = ChunkStream([compressed])
    settings = make_settings(document_max_response_bytes=len(body) - 1)
    response = httpx.Response(
        200,
        stream=stream,
        headers={
            "content-type": "application/json",
            "content-encoding": "gzip",
            "content-length": str(len(compressed)),
        },
    )
    with pytest.raises(UpstreamInvalidResponseError):
        await run_search(response, settings=settings)
    assert not stream.started.is_set()
    assert stream.closed


async def test_overall_deadline_maps_to_timeout_and_closes_stream():
    stream = ChunkStream([json.dumps(success_body()).encode()], delay=0.05)
    settings = make_settings(document_total_timeout_seconds=0.005)
    async with DocumentHttpClient(
        settings,
        transport=httpx.MockTransport(
            lambda _request: httpx.Response(
                200,
                stream=stream,
                headers={"content-type": "application/json"},
            )
        ),
    ) as client:
        with pytest.raises(UpstreamTimeoutError):
            await invoke_search(client, make_input(), actor_context())
    assert stream.closed


async def test_caller_cancellation_propagates_and_closes_response_stream():
    stream = ChunkStream([json.dumps(success_body()).encode()], delay=10)
    async with DocumentHttpClient(
        make_settings(),
        transport=httpx.MockTransport(
            lambda _request: httpx.Response(
                200,
                stream=stream,
                headers={"content-type": "application/json"},
            )
        ),
    ) as client:
        task = asyncio.create_task(invoke_search(client, make_input(), actor_context()))
        await stream.started.wait()
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
    assert stream.closed


async def test_no_retry_or_redirect_and_owned_client_reuse():
    calls: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        if len(calls) == 1:
            return httpx.Response(307, headers={"location": "https://other.invalid/search"})
        return as_response()

    client = DocumentHttpClient(make_settings(), transport=httpx.MockTransport(handler))
    owned_http_client = client._client
    with pytest.raises(UpstreamInvalidResponseError):
        await invoke_search(client, make_input(), actor_context())
    result = await invoke_search(client, make_input(), actor_context())
    assert result.request_id == REQUEST_ID
    assert len(calls) == 2
    assert calls[0].url.host == "document.internal"
    assert client._client is owned_http_client
    await client.aclose()
    await client.aclose()
    assert owned_http_client.is_closed


async def test_injected_httpx_client_remains_caller_owned():
    external_client = httpx.AsyncClient(
        base_url="https://document.internal", transport=httpx.MockTransport(lambda _: as_response())
    )
    adapter = DocumentHttpClient(make_settings(), client=external_client)
    await adapter.aclose()
    assert not external_client.is_closed
    await external_client.aclose()


def test_document_client_requires_explicit_provider_settings_and_single_transport_owner():
    with pytest.raises(RetrievalUnavailableError):
        DocumentHttpClient(make_settings(document_base_url=None))
    with pytest.raises(RetrievalUnavailableError):
        DocumentHttpClient(make_settings(retrieval_to_document_token=None))
    external_client = httpx.AsyncClient()
    try:
        with pytest.raises(ValueError):
            DocumentHttpClient(
                make_settings(),
                client=external_client,
                transport=httpx.MockTransport(lambda _: as_response()),
            )
    finally:
        asyncio.run(external_client.aclose())


@pytest.mark.parametrize("encoding", [None, "identity", "Identity"])
async def test_identity_or_absent_content_encoding_is_accepted(encoding):
    headers = {"content-type": "application/json"}
    if encoding is not None:
        headers["content-encoding"] = encoding
    result = await run_search(as_response(headers=headers))
    assert result.request_id == REQUEST_ID


@pytest.mark.parametrize(
    "encoding",
    ["gzip", "deflate", "br", "zstd", "compress", "gzip, identity", ""],
)
async def test_unsupported_content_encoding_is_rejected_before_read_and_closes_stream(encoding):
    stream = ChunkStream([gzip.compress(json.dumps(success_body()).encode())])
    response = httpx.Response(
        200,
        stream=stream,
        headers=[("content-type", "application/json"), ("content-encoding", encoding)],
    )
    with pytest.raises(UpstreamInvalidResponseError):
        await run_search(response)
    assert not stream.started.is_set()
    assert stream.closed


async def test_duplicate_content_encoding_values_are_rejected_before_read():
    stream = ChunkStream([json.dumps(success_body()).encode()])
    response = httpx.Response(
        200,
        stream=stream,
        headers=[
            ("content-type", "application/json"),
            ("content-encoding", "identity"),
            ("Content-Encoding", "identity"),
        ],
    )
    with pytest.raises(UpstreamInvalidResponseError):
        await run_search(response)
    assert not stream.started.is_set()
    assert stream.closed


async def test_injected_client_encoding_default_is_overridden_at_request_boundary():
    captured = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        return as_response()

    injected = httpx.AsyncClient(
        base_url="https://document.internal",
        headers={"Accept-Encoding": "gzip, br"},
        transport=httpx.MockTransport(handler),
    )
    adapter = DocumentHttpClient(make_settings(), client=injected)
    try:
        result = await invoke_search(adapter, make_input(), actor_context())
        assert result.request_id == REQUEST_ID
        assert captured[0].headers.get_list("accept-encoding") == ["identity"]
    finally:
        await injected.aclose()


@pytest.mark.parametrize(
    "content_length",
    ["invalid", "-1", "1, 1"],
)
async def test_invalid_response_content_length_is_rejected_before_read(content_length):
    stream = ChunkStream([json.dumps(success_body()).encode()])
    response = httpx.Response(
        200,
        stream=stream,
        headers=[("content-type", "application/json"), ("content-length", content_length)],
    )
    with pytest.raises(UpstreamInvalidResponseError):
        await run_search(response)
    assert not stream.started.is_set()
    assert stream.closed


async def test_duplicate_response_content_length_is_rejected_before_read():
    stream = ChunkStream([json.dumps(success_body()).encode()])
    response = httpx.Response(
        200,
        stream=stream,
        headers=[
            ("content-type", "application/json"),
            ("content-length", "10"),
            ("Content-Length", "10"),
        ],
    )
    with pytest.raises(UpstreamInvalidResponseError):
        await run_search(response)
    assert not stream.started.is_set()
    assert stream.closed


async def test_underreported_response_content_length_does_not_bypass_raw_limit():
    body = json.dumps(success_body()).encode()
    stream = ChunkStream([body])
    settings = make_settings(document_max_response_bytes=len(body) - 1)
    response = httpx.Response(
        200,
        stream=stream,
        headers={"content-type": "application/json", "content-length": "1"},
    )
    with pytest.raises(UpstreamInvalidResponseError):
        await run_search(response, settings=settings)
    assert stream.closed


async def test_identity_encoded_body_exact_limit_is_accepted_without_decompression():
    body = json.dumps(success_body()).encode()
    stream = ChunkStream([body[:10], body[10:]])
    settings = make_settings(document_max_response_bytes=len(body))
    response = httpx.Response(
        200,
        stream=stream,
        headers={"content-type": "application/json", "content-length": str(len(body))},
    )
    result = await run_search(response, settings=settings)
    assert len(result.candidates) == 1
    assert stream.closed


async def test_non_body_status_does_not_read_encoded_upstream_body():
    stream = ChunkStream([gzip.compress(b"sensitive upstream payload")])
    response = httpx.Response(
        503,
        stream=stream,
        headers=[("content-encoding", "gzip")],
    )
    with pytest.raises(RetrievalUnavailableError):
        await run_search(response)
    assert not stream.started.is_set()
    assert stream.closed
