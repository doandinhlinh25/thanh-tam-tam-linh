import asyncio
import http.server
import json
import socket
import threading

import httpx
import pytest

from app.ai.retrieval.client import RetrievalClient
from app.ai.retrieval.schemas import SearchRequest
from app.core.config import Settings
from app.core.exceptions import ValidationException
from app.integrations.auth_actor_delegation.context import OpaqueActorDelegation
from app.integrations.retrieval_service.exceptions import (
    RetrievalAccessDeniedException,
    RetrievalClientException,
    RetrievalInvalidResponseException,
    RetrievalRateLimitException,
    RetrievalServiceException,
    RetrievalServiceUnavailableException,
    RetrievalTimeoutException,
)
from app.integrations.retrieval_service.http_client import RetrievalServiceHttpClient

REF = OpaqueActorDelegation("ad1_" + "a" * 43)
RETRIEVAL_SERVICE_TOKEN = "r" * 40


class _LoopbackRetrievalServer:
    """Contract-valid local HTTP server for real TCP lifecycle regressions."""

    def __init__(self, gate: threading.Event | None = None):
        self.gate = gate
        self.requests: list[dict[str, object]] = []

    def __enter__(self):
        owner = self

        class Handler(http.server.BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def do_POST(self):
                length = int(self.headers.get("Content-Length", "0"))
                payload = json.loads(self.rfile.read(length))
                owner.requests.append({"path": self.path, **payload})
                if owner.gate is not None:
                    owner.gate.wait(timeout=2)
                body = json.dumps(
                    envelope(
                        request_id=payload["request_id"],
                        candidates=[candidate()],
                    )
                ).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, _format, *_args):
                return

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.port = self.server.server_port
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        return self

    def __exit__(self, *_args):
        if self.gate is not None:
            self.gate.set()
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)


def envelope(request_id="req-1", candidates=None):
    return {
        "successful": True,
        "error": None,
        "data": {
            "request_id": request_id,
            "pipeline_variant": "A",
            "retriever_version": "r1",
            "index_version": "i1",
            "embedding_model_version": "e1",
            "candidates": candidates or [],
        },
    }


def candidate(**updates):
    item = {
        "evidence_id": "ev1",
        "chunk_id": "ch1",
        "document_id": "doc1",
        "document_version": 2,
        "document_name": "Lesson",
        "page_from": 2,
        "page_to": 3,
        "text": "Course facts.",
        "retrieval_score": 0.1,
        "rank": 1,
    }
    return {**item, **updates}


def live_request(request_id: str = "req-live") -> SearchRequest:
    return SearchRequest(
        request_id=request_id,
        scope="course_only",
        tenant_id="tenant-live",
        course_id="course-live",
        actor_user_id="actor-live",
        action="chat:ask",
        query="Verify local TCP transport",
        pipeline_variant="A",
    )


@pytest.mark.asyncio
async def test_default_settings_secret_reaches_retrieval_wire_as_exact_bearer(
    monkeypatch,
):
    import app.integrations.retrieval_service.http_client as transport_module

    expected = "r" * 40
    monkeypatch.setattr(
        transport_module,
        "get_settings",
        lambda: Settings(CHAT_TO_RETRIEVAL_SERVICE_TOKEN=expected),
    )
    observed = {}

    async def handler(request):
        observed["authorization"] = request.headers.get("authorization")
        return httpx.Response(200, json=envelope())

    http = httpx.AsyncClient(
        base_url="http://retrieval", transport=httpx.MockTransport(handler)
    )
    transport = RetrievalServiceHttpClient(base_url="http://retrieval", client=http)
    try:
        await transport.post_search({"request_id": "req-default-secret"}, REF)
    finally:
        await transport.close()

    assert observed["authorization"] == f"Bearer {expected}"


@pytest.mark.asyncio
@pytest.mark.parametrize("configured", ["", "**********", "x" * 40 + "\n"])
async def test_invalid_default_settings_secret_never_reaches_retrieval_wire(
    monkeypatch, configured
):
    import app.integrations.retrieval_service.http_client as transport_module

    monkeypatch.setattr(
        transport_module,
        "get_settings",
        lambda: Settings(CHAT_TO_RETRIEVAL_SERVICE_TOKEN=configured),
    )
    calls = []

    async def handler(_request):
        calls.append("request")
        return httpx.Response(200, json=envelope())

    http = httpx.AsyncClient(
        base_url="http://retrieval", transport=httpx.MockTransport(handler)
    )
    transport = RetrievalServiceHttpClient(base_url="http://retrieval", client=http)
    try:
        with pytest.raises(RetrievalServiceUnavailableException):
            await transport.post_search({"request_id": "req-invalid-secret"}, REF)
    finally:
        await transport.close()

    assert calls == []


@pytest.mark.asyncio
async def test_canonical_request_credentials_and_provenance():
    captured = {}

    async def handler(request):
        captured["headers"] = request.headers
        captured["payload"] = json.loads(request.content)
        return httpx.Response(200, json=envelope(candidates=[candidate()]))

    transport = httpx.MockTransport(handler)
    http = httpx.AsyncClient(base_url="http://retrieval", transport=transport)
    client = RetrievalClient(
        base_url="http://retrieval",
        http_client=http,
        service_token=RETRIEVAL_SERVICE_TOKEN,
    )
    request = SearchRequest(
        request_id="req-1",
        scope="course_only",
        tenant_id="t1",
        course_id="c1",
        actor_user_id="a1",
        action="chat:ask",
        query="question",
        candidate_k=20,
        final_k=8,
        pipeline_variant="A",
    )
    result = await client.retrieve(request, REF)
    assert captured["payload"] == {
        "request_id": "req-1",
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
    assert captured["headers"]["authorization"] == f"Bearer {RETRIEVAL_SERVICE_TOKEN}"
    assert captured["headers"]["x-actor-delegation"] == REF.value
    assert "cookie" not in captured["headers"] and "csrf" not in captured["headers"]
    assert result.candidates[0].chunk_id == "ch1"
    assert result.candidates[0].rank == 1
    await client.close()


@pytest.mark.asyncio
async def test_invalid_candidate_fails_whole_batch_and_does_not_leak_body():
    async def handler(_request):
        return httpx.Response(
            200,
            json=envelope(
                candidates=[candidate(), candidate(evidence_id="ev1", rank=2)]
            ),
        )

    transport = httpx.MockTransport(handler)
    http = httpx.AsyncClient(base_url="http://retrieval", transport=transport)
    client = RetrievalClient(
        base_url="http://retrieval",
        http_client=http,
        service_token=RETRIEVAL_SERVICE_TOKEN,
    )
    request = SearchRequest(
        request_id="req-1",
        scope="course_only",
        tenant_id="t1",
        course_id="c1",
        actor_user_id="a1",
        action="chat:ask",
        query="question",
        pipeline_variant="A",
    )
    with pytest.raises(RetrievalInvalidResponseException):
        await client.retrieve(request, REF)
    await client.close()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "status,error_type,public_status",
    [
        (403, RetrievalAccessDeniedException, 403),
        (408, RetrievalTimeoutException, 504),
        (504, RetrievalTimeoutException, 504),
        (400, RetrievalClientException, 400),
        (401, RetrievalServiceUnavailableException, 503),
        (429, RetrievalRateLimitException, 429),
        (503, RetrievalServiceUnavailableException, 503),
        (500, RetrievalServiceException, 500),
    ],
)
async def test_retrieval_statuses_map_to_sanitized_typed_errors(
    status, error_type, public_status
):
    async def handler(_request):
        return httpx.Response(status, content=b"secret upstream response")

    http = httpx.AsyncClient(
        base_url="http://retrieval", transport=httpx.MockTransport(handler)
    )
    transport = RetrievalServiceHttpClient(
        base_url="http://retrieval", client=http, service_token=RETRIEVAL_SERVICE_TOKEN
    )
    with pytest.raises(error_type) as raised:
        await transport.post_search({"request_id": "r1"}, REF)
    assert "secret upstream" not in str(raised.value)
    assert raised.value.status_code == public_status
    await transport.close()


@pytest.mark.asyncio
async def test_loopback_tcp_search_maps_contract_candidate_and_closes_transport():
    with _LoopbackRetrievalServer() as server:
        client = RetrievalClient(
            base_url=f"http://127.0.0.1:{server.port}",
            service_token=RETRIEVAL_SERVICE_TOKEN,
        )
        try:
            batch = await client.retrieve(live_request(), REF)
            assert len(batch.candidates) == 1
            assert batch.candidates[0].evidence_id == "ev1"
            assert server.requests[0]["path"] == "/internal/v1/retrieval/search"
            assert server.requests[0]["scope"] == "course_only"
            transport = await client.service_http_client.get_client()
            assert not transport.is_closed
        finally:
            await client.close()
        assert transport.is_closed


@pytest.mark.asyncio
async def test_loopback_tcp_connection_refusal_is_dependency_unavailable():
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
    sock.close()
    client = RetrievalClient(
        base_url=f"http://127.0.0.1:{port}",
        timeout=0.5,
        service_token=RETRIEVAL_SERVICE_TOKEN,
    )
    try:
        with pytest.raises(
            (RetrievalServiceUnavailableException, RetrievalTimeoutException)
        ) as raised:
            await client.retrieve(live_request(), REF)
        assert raised.value.status_code in (503, 504)
    finally:
        await client.close()


@pytest.mark.asyncio
async def test_loopback_tcp_deadline_cancels_waiting_response():
    gate = threading.Event()
    with _LoopbackRetrievalServer(gate=gate) as server:
        client = RetrievalClient(
            base_url=f"http://127.0.0.1:{server.port}",
            timeout=0.15,
            service_token=RETRIEVAL_SERVICE_TOKEN,
        )
        try:
            with pytest.raises(RetrievalTimeoutException) as raised:
                await client.retrieve(live_request(), REF)
            assert raised.value.status_code == 504
        finally:
            gate.set()
            await client.close()


@pytest.mark.asyncio
async def test_loopback_tcp_concurrent_requests_reuse_owned_client():
    with _LoopbackRetrievalServer() as server:
        client = RetrievalClient(
            base_url=f"http://127.0.0.1:{server.port}",
            service_token=RETRIEVAL_SERVICE_TOKEN,
        )
        transport = await client.service_http_client.get_client()
        batches = await asyncio.gather(
            *(client.retrieve(live_request(f"req-{index}"), REF) for index in range(5))
        )
        assert len(batches) == 5
        assert all(len(batch.candidates) == 1 for batch in batches)
        assert len(server.requests) == 5
        assert await client.service_http_client.get_client() is transport
        await client.close()
        assert transport.is_closed


@pytest.mark.asyncio
async def test_retrieval_503_is_not_retried():
    requests = 0

    def handler(_request):
        nonlocal requests
        requests += 1
        if requests == 1:
            return httpx.Response(503, content=b"first attempt")
        return httpx.Response(200, json=envelope(candidates=[candidate()]))

    http = httpx.AsyncClient(
        base_url="http://retrieval", transport=httpx.MockTransport(handler)
    )
    transport = RetrievalServiceHttpClient(
        base_url="http://retrieval", client=http, service_token=RETRIEVAL_SERVICE_TOKEN
    )

    with pytest.raises(RetrievalServiceUnavailableException):
        await transport.post_search({"request_id": "r1"}, REF)

    assert requests == 1
    await transport.close()


@pytest.mark.asyncio
async def test_retrieval_rejects_invalid_configuration_body_and_transport():
    for url in (
        "http://",
        "ftp://retrieval",
        "http://user:pass@retrieval",
        "http://retrieval?q=x",
    ):
        with pytest.raises(ValueError):
            RetrievalServiceHttpClient(
                base_url=url, service_token=RETRIEVAL_SERVICE_TOKEN
            )

    missing_credentials = RetrievalServiceHttpClient(
        base_url="http://retrieval", service_token=""
    )
    with pytest.raises(RetrievalServiceUnavailableException):
        await missing_credentials.post_search({"request_id": "r1"}, REF)
    await missing_credentials.close()

    async def malformed(_request):
        return httpx.Response(200, content=b"not-json")

    http = httpx.AsyncClient(
        base_url="http://retrieval", transport=httpx.MockTransport(malformed)
    )
    transport = RetrievalServiceHttpClient(
        base_url="http://retrieval", client=http, service_token=RETRIEVAL_SERVICE_TOKEN
    )
    with pytest.raises(RetrievalInvalidResponseException):
        await transport.post_search({"request_id": "r1"}, REF)
    await transport.close()

    async def unavailable(_request):
        raise httpx.ConnectError("secret upstream details")

    http = httpx.AsyncClient(
        base_url="http://retrieval", transport=httpx.MockTransport(unavailable)
    )
    transport = RetrievalServiceHttpClient(
        base_url="http://retrieval", client=http, service_token=RETRIEVAL_SERVICE_TOKEN
    )
    with pytest.raises(RetrievalServiceUnavailableException) as raised:
        await transport.post_search({"request_id": "r1"}, REF)
    assert "secret" not in str(raised.value)
    await transport.close()


@pytest.mark.asyncio
async def test_generated_retrieval_transport_uses_bounded_no_redirect_no_env_settings():
    transport = RetrievalServiceHttpClient(
        base_url="http://retrieval", timeout=15, service_token=RETRIEVAL_SERVICE_TOKEN
    )
    client = await transport.get_client()

    assert transport.timeout == 15
    assert client.follow_redirects is False
    assert client._trust_env is False
    assert client.timeout.connect == 2
    assert client.timeout.write == 2
    assert client.timeout.pool == 1
    assert client.timeout.read == 15
    assert client._transport._pool._max_connections == 20
    assert client._transport._pool._max_keepalive_connections == 10

    await transport.close()


@pytest.mark.asyncio
async def test_retrieval_rejects_duplicate_json_keys():
    http = httpx.AsyncClient(
        base_url="http://retrieval",
        transport=httpx.MockTransport(
            lambda _request: httpx.Response(
                200, content=b'{"successful":true,"successful":false}'
            )
        ),
    )
    transport = RetrievalServiceHttpClient(
        base_url="http://retrieval", client=http, service_token=RETRIEVAL_SERVICE_TOKEN
    )

    with pytest.raises(RetrievalInvalidResponseException):
        await transport.post_search({"request_id": "r1"}, REF)

    await transport.close()


@pytest.mark.asyncio
async def test_retrieval_stream_overflow_stops_at_body_limit():
    class OverflowStream(httpx.AsyncByteStream):
        def __init__(self):
            self.bytes_yielded = 0
            self.closed = False

        async def __aiter__(self):
            for chunk in (b"x" * RetrievalServiceHttpClient.MAX_BODY, b"y"):
                self.bytes_yielded += len(chunk)
                yield chunk

        async def aclose(self):
            self.closed = True

    stream = OverflowStream()
    requests = 0

    def handler(_request):
        nonlocal requests
        requests += 1
        return httpx.Response(200, stream=stream)

    http = httpx.AsyncClient(
        base_url="http://retrieval", transport=httpx.MockTransport(handler)
    )
    transport = RetrievalServiceHttpClient(
        base_url="http://retrieval", client=http, service_token=RETRIEVAL_SERVICE_TOKEN
    )

    with pytest.raises(RetrievalInvalidResponseException):
        await transport.post_search({"request_id": "r1"}, REF)

    assert requests == 1
    assert stream.bytes_yielded == RetrievalServiceHttpClient.MAX_BODY + 1
    assert stream.closed
    await transport.close()


@pytest.mark.asyncio
async def test_retrieval_stream_deadline_maps_to_timeout_without_retry():
    blocked = asyncio.Event()
    requests = 0

    class DelayedStream(httpx.AsyncByteStream):
        async def __aiter__(self):
            yield b"{"
            await blocked.wait()

        async def aclose(self):
            return None

    def handler(_request):
        nonlocal requests
        requests += 1
        return httpx.Response(200, stream=DelayedStream())

    http = httpx.AsyncClient(
        base_url="http://retrieval", transport=httpx.MockTransport(handler)
    )
    transport = RetrievalServiceHttpClient(
        base_url="http://retrieval",
        timeout=0.02,
        client=http,
        service_token=RETRIEVAL_SERVICE_TOKEN,
    )

    with pytest.raises(RetrievalTimeoutException):
        await transport.post_search({"request_id": "r1"}, REF)

    assert requests == 1
    await transport.close()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "failure,error_type",
    [
        (httpx.ConnectTimeout, RetrievalTimeoutException),
        (httpx.PoolTimeout, RetrievalTimeoutException),
        (httpx.ConnectError, RetrievalServiceUnavailableException),
    ],
)
async def test_retrieval_connect_and_pool_failures_map_without_retry(
    failure, error_type
):
    requests = 0

    def handler(_request):
        nonlocal requests
        requests += 1
        raise failure("secret transport detail")

    http = httpx.AsyncClient(
        base_url="http://retrieval", transport=httpx.MockTransport(handler)
    )
    transport = RetrievalServiceHttpClient(
        base_url="http://retrieval", client=http, service_token=RETRIEVAL_SERVICE_TOKEN
    )

    with pytest.raises(error_type) as raised:
        await transport.post_search({"request_id": "r1"}, REF)

    assert requests == 1
    assert "secret transport detail" not in str(raised.value)
    await transport.close()


@pytest.mark.asyncio
async def test_retrieval_cancellation_propagates_and_does_not_retry():
    stream_started = asyncio.Event()
    requests = 0

    class BlockingStream(httpx.AsyncByteStream):
        async def __aiter__(self):
            stream_started.set()
            await asyncio.Event().wait()
            yield b"unreachable"

        async def aclose(self):
            return None

    def handler(_request):
        nonlocal requests
        requests += 1
        return httpx.Response(200, stream=BlockingStream())

    http = httpx.AsyncClient(
        base_url="http://retrieval", transport=httpx.MockTransport(handler)
    )
    transport = RetrievalServiceHttpClient(
        base_url="http://retrieval",
        timeout=30,
        client=http,
        service_token=RETRIEVAL_SERVICE_TOKEN,
    )
    task = asyncio.create_task(transport.post_search({"request_id": "r1"}, REF))
    await asyncio.wait_for(stream_started.wait(), timeout=2)
    task.cancel()

    with pytest.raises(asyncio.CancelledError):
        await asyncio.wait_for(task, timeout=2)

    assert requests == 1
    await transport.close()


def test_retrieval_request_mapper_rejects_invalid_inputs():
    client = RetrievalClient(
        base_url="http://retrieval", service_token=RETRIEVAL_SERVICE_TOKEN
    )
    with pytest.raises(ValidationException, match="Retrieval request is invalid"):
        client._build_search_payload({"request_id": "missing required fields"})
    with pytest.raises(ValidationException, match="Retrieval request is invalid"):
        client._build_search_payload(object())
