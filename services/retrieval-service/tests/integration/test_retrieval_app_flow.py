from __future__ import annotations

import json
import threading
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import httpx
import pytest
from httpx import ASGITransport, AsyncClient

from app.clients.document_client import DocumentHttpClient
from app.clients.document_provider import QWEN_INDEX
from app.clients.tenant_authorization import (
    TenantAuthorizationConfig,
    TenantAuthorizationHttpClient,
)
from app.core.actor_context import ActorContextVerifier
from app.core.actor_delegation import ServiceBearerCredential
from app.core.config import Settings, get_settings
from app.core.delegated_actor_context import ActorVerificationPolicy
from app.core.tenant_actor_verifier import TenantActorContextVerifier
from app.main import create_app

SERVICE_TOKEN = "local-test-chat-to-retrieval-token-0001"
TENANT_TOKEN = "retrieval-to-tenant-service-token-0001"
DOCUMENT_TOKEN = "retrieval-to-document-service-token-0001"
PROOF = "ad1_" + "A" * 43
TENANT_ID = "507f1f77bcf86cd799439011"
COURSE_ID = "507f1f77bcf86cd799439012"
ACTOR_ID = "507f1f77bcf86cd799439013"


class BytesStream(httpx.AsyncByteStream):
    def __init__(self, payload: bytes) -> None:
        self.payload = payload

    async def __aiter__(self):
        yield self.payload

    async def aclose(self) -> None:
        return None


def settings() -> Settings:
    return Settings(
        app_env="test",
        chat_to_retrieval_service_token=SERVICE_TOKEN,
        tenant_base_url="https://tenant.test",
        retrieval_to_tenant_token=TENANT_TOKEN,
        document_base_url="https://document.test",
        retrieval_to_document_token=DOCUMENT_TOKEN,
    )


def tenant_body(*, allowed: bool = True) -> dict[str, object]:
    if not allowed:
        return {
            "successful": False,
            "data": None,
            "error": {
                "errorCode": "COURSE_ACCESS_DENIED",
                "errorMessage": "denied",
                "fieldErrors": {},
            },
        }
    now = datetime.now(UTC)
    return {
        "successful": True,
        "data": {
            "allowed": True,
            "actorId": ACTOR_ID,
            "tenantId": TENANT_ID,
            "courseId": COURSE_ID,
            "action": "chat:ask",
            "audience": "retrieval",
            "expiresAt": (now + timedelta(minutes=2)).isoformat(),
            "checkedAt": now.isoformat(),
        },
        "error": None,
    }


def document_body(candidates: list[dict[str, object]]) -> dict[str, object]:
    return {
        "successful": True,
        "data": {
            "requestId": "req-e2e-1",
            "indexVersion": "index-e2e-1",
            "embeddingModelVersion": "embedding-e2e-1",
            "candidates": candidates,
        },
        "error": None,
    }


def candidate() -> dict[str, object]:
    return {
        "tenantId": TENANT_ID,
        "courseId": COURSE_ID,
        "chunkId": "chunk-e2e-1",
        "documentId": "document-e2e-1",
        "documentVersion": 1,
        "documentName": "lesson.pdf",
        "pageFrom": 1,
        "pageTo": 2,
        "text": "Synthetic component evidence.",
        "retrievalScore": 0.9,
        "rank": 1,
    }


def build_runtime(
    *,
    deny: bool = False,
    deny_at_authority_call: int | None = None,
    candidates: list[dict[str, object]] | None = None,
):
    tenant_requests: list[httpx.Request] = []
    document_requests: list[httpx.Request] = []

    async def tenant_handler(request: httpx.Request) -> httpx.Response:
        tenant_requests.append(request)
        call_number = len(tenant_requests)
        denied = deny or call_number == deny_at_authority_call
        status = 403 if denied else 200
        return httpx.Response(
            status,
            stream=BytesStream(
                json.dumps(tenant_body(allowed=not denied), separators=(",", ":")).encode()
            ),
            headers={"content-type": "application/json"},
        )

    async def document_handler(request: httpx.Request) -> httpx.Response:
        document_requests.append(request)
        return httpx.Response(
            200,
            stream=BytesStream(
                json.dumps(document_body(candidates or []), separators=(",", ":")).encode()
            ),
            headers={"content-type": "application/json"},
        )

    resolved = settings()
    tenant_config = TenantAuthorizationConfig(
        base_url="https://tenant.test",
        service_credential=ServiceBearerCredential(TENANT_TOKEN),
        connect_timeout=0.5,
        read_timeout=1,
        write_timeout=0.5,
        pool_timeout=0.25,
        total_timeout=1.5,
        max_response_bytes=16_384,
        max_connections=4,
        max_keepalive_connections=2,
        max_checked_at_age=30,
        max_future_clock_skew=2,
    )
    tenant_http = httpx.AsyncClient(transport=httpx.MockTransport(tenant_handler), trust_env=False)
    tenant_gateway = TenantAuthorizationHttpClient(tenant_config, client=tenant_http)
    verifier: ActorContextVerifier = TenantActorContextVerifier(
        tenant_gateway,
        policy=ActorVerificationPolicy(max_checked_at_age=30, max_future_clock_skew=2),
    )
    document = DocumentHttpClient(resolved, transport=httpx.MockTransport(document_handler))
    return (
        create_app(verifier, document),
        tenant_requests,
        document_requests,
        tenant_http,
        document,
    )


def request_body() -> dict[str, object]:
    return {
        "request_id": "req-e2e-1",
        "scope": "course_only",
        "tenant_id": TENANT_ID,
        "course_id": COURSE_ID,
        "actor_user_id": ACTOR_ID,
        "action": "chat:ask",
        "query": "Find a lesson reference",
        "candidate_k": 4,
        "final_k": 2,
        "pipeline_variant": "A",
    }


@pytest.fixture
def upstreams(monkeypatch):
    """Serve synthetic Tenant and Document responses over real loopback HTTP."""
    calls = []
    state = {"available": True, "deny_release": False, "document_status": 200}

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            """Serve only the authenticated service profile."""
            if (
                self.path != "/internal/v1/documents/index-status"
                or self.headers.get("Authorization") != f"Bearer {DOCUMENT_TOKEN}"
                or "X-Actor-Delegation" in self.headers
            ):
                self.send_error(401)
                return
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps(state["snapshot"]).encode())

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            calls.append((self.path, self.headers, body))
            if self.path == "/internal/authorization/actor-delegation":
                denied = state["deny_release"] and len(calls) == 3
                status, data = (403 if denied else 200), tenant_body(allowed=not denied)
            elif self.path == "/internal/v1/documents/vector-search":
                if state.get("stall"):
                    # Wait for the client deadline to close this socket.
                    self.connection.settimeout(2)
                    self.connection.recv(1)
                    return
                status = state["document_status"]
                data = {} if state.get("invalid") else document_body([candidate()])
                if "profile" in state:
                    data["data"].update(state["profile"])
            else:
                self.send_error(404)
                return
            payload = json.dumps(data).encode()
            self.send_response(status)
            if self.path == "/internal/v1/documents/vector-search":
                self.send_header("Set-Cookie", "session=synthetic; Path=/; HttpOnly")
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        origin = f"http://127.0.0.1:{server.server_port}"
        monkeypatch.setenv("TENANT_BASE_URL", origin)
        monkeypatch.setenv("DOCUMENT_BASE_URL", origin)
        monkeypatch.setenv("RETRIEVAL_TO_TENANT_TOKEN", TENANT_TOKEN)
        monkeypatch.setenv("RETRIEVAL_TO_DOCUMENT_TOKEN", DOCUMENT_TOKEN)
        get_settings.cache_clear()
        thread = threading.Thread(target=server.serve_forever, args=(0.02,), daemon=True)
        thread.start()
        try:
            yield state, calls
        finally:
            server.shutdown()
            thread.join(timeout=2)


async def test_runtime_index_status(upstreams):
    """Reject unavailable, malformed and stale profiles on the production path."""
    from app.main import create_runtime_app

    state, _ = upstreams
    profile = {
        "indexVersion": QWEN_INDEX.index_version,
        "embeddingModelVersion": QWEN_INDEX.model_version,
        "dimension": QWEN_INDEX.dimension,
        "aclBeforeTopK": True,
        "ready": True,
    }
    state["snapshot"] = profile
    app = create_runtime_app()
    async with app.router.lifespan_context(app):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://local") as client:
            assert (await client.get("/health/ready")).status_code == 200
            for change in (
                {"ready": False},
                {"indexVersion": "stale"},
                {"dimension": "1024"},
                {"aclBeforeTopK": False},
                {"embeddingModelVersion": "wrong"},
            ):
                state["snapshot"] = profile | change
                assert (await client.get("/health/ready")).status_code == 503


async def test_qwen_probe_and_response_must_match_on_every_request(upstreams):
    state, calls = upstreams
    snapshot = QWEN_INDEX

    async def probe():
        return snapshot

    state["profile"] = {
        "indexVersion": QWEN_INDEX.index_version,
        "embeddingModelVersion": QWEN_INDEX.model_version,
    }
    app = create_app(document_index_probe=probe)
    async with app.router.lifespan_context(app):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://local") as client:
            assert (await client.get("/health/ready")).status_code == 200
            assert (await call(app)).status_code == 200
            assert calls[1][2]["expectedIndexVersion"] == QWEN_INDEX.index_version
            state["profile"]["embeddingModelVersion"] = "wrong@revision"
            assert (await call(app)).status_code == 502
            for snapshot in (
                None,
                True,
                replace(QWEN_INDEX, ready=False),
                replace(QWEN_INDEX, acl_before_top_k=False),
                replace(QWEN_INDEX, dimension=512),
                replace(QWEN_INDEX, model_version="wrong@revision"),
                replace(QWEN_INDEX, index_version="stale"),
            ):
                calls.clear()
                assert (await client.get("/health/ready")).status_code == 503
                assert (await call(app)).status_code == 503
                assert len(calls) == 1 and calls[0][0] == "/internal/authorization/actor-delegation"


async def test_expected_index_profile_comes_from_settings(upstreams, monkeypatch):
    state, calls = upstreams
    reduced = replace(QWEN_INDEX, index_version="qwen3e-0.6b-512-v1", dimension=512)
    monkeypatch.setenv("RETRIEVAL_EXPECTED_INDEX_VERSION", reduced.index_version)
    monkeypatch.setenv("RETRIEVAL_EXPECTED_EMBEDDING_DIMENSION", "512")
    get_settings.cache_clear()
    snapshot = reduced

    async def probe():
        return snapshot

    state["profile"] = {
        "indexVersion": reduced.index_version,
        "embeddingModelVersion": reduced.model_version,
    }
    app = create_app(document_index_probe=probe)
    async with app.router.lifespan_context(app):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://local") as client:
            assert (await client.get("/health/ready")).status_code == 200
            assert (await call(app)).status_code == 200
            assert calls[1][2]["expectedIndexVersion"] == reduced.index_version
            snapshot = QWEN_INDEX
            assert (await client.get("/health/ready")).status_code == 503


async def test_document_session_cookie_is_never_replayed(upstreams):
    _, calls = upstreams

    async def capability():
        return True

    app = create_app(document_capability=capability)
    async with app.router.lifespan_context(app):
        assert (await call(app)).status_code == 200
        assert (await call(app)).status_code == 200
    assert len(calls) == 6
    assert all("Cookie" not in headers for _, headers, _ in calls)


async def test_configured_http_lifespan_readiness_and_pre_post_checks(upstreams, monkeypatch):
    state, calls = upstreams
    closed = []
    original = DocumentHttpClient.aclose

    async def close(self):
        await original(self)
        closed.append(self._client.is_closed)

    async def capability():
        return state["available"]

    monkeypatch.setattr(DocumentHttpClient, "aclose", close)
    app = create_app(document_capability=capability)
    async with app.router.lifespan_context(app):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://local") as client:
            assert (await client.get("/health/ready")).status_code == 200
            response = await call(app)
            assert response.status_code == 200
            evidence = response.json()["data"]["candidates"][0]
            assert evidence["chunk_id"] == "chunk-e2e-1"
            assert [headers["Authorization"] for _, headers, _ in calls] == [
                f"Bearer {TENANT_TOKEN}",
                f"Bearer {DOCUMENT_TOKEN}",
                f"Bearer {TENANT_TOKEN}",
            ]
            assert all(headers["X-Actor-Delegation"] == PROOF for _, headers, _ in calls)
            assert calls[1][2]["actorUserId"] == ACTOR_ID
            calls.clear()
            state["available"] = False
            assert (await client.get("/health/ready")).status_code == 503
            assert (await client.get("/health/live")).status_code == 200
            assert (await call(app)).status_code == 503
            assert len(calls) == 1 and calls[0][0] == "/internal/authorization/actor-delegation"
    assert closed == [True]
    assert app.state.retrieval_service is None
    assert not app.state.runtime_configured


@pytest.mark.parametrize(
    "changes,expected",
    [
        ({"deny_release": True}, 403),
        ({"invalid": True}, 502),
        ({"document_status": 503}, 503),
        ({"document_status": 504}, 504),
    ],
)
async def test_configured_http_failure_never_releases_evidence(upstreams, changes, expected):
    state, calls = upstreams
    state.update(changes)

    async def capability():
        return True

    app = create_app(document_capability=capability)
    async with app.router.lifespan_context(app):
        response = await call(app)
    assert response.status_code == expected
    assert response.json()["data"] is None
    assert "chunk-e2e-1" not in response.text
    assert len(calls) == (3 if state["deny_release"] else 2)


async def test_slow_document_is_cancelled_within_the_document_phase(upstreams, monkeypatch):
    state, calls = upstreams
    state["stall"] = True
    monkeypatch.setenv("DOCUMENT_READ_TIMEOUT_SECONDS", "0.1")
    get_settings.cache_clear()

    async def capability():
        return True

    app = create_app(document_capability=capability)
    async with app.router.lifespan_context(app):
        response = await call(app)
    assert response.status_code == 504
    assert response.json()["data"] is None
    assert len(calls) == 2


async def test_capability_error_does_not_disclose_details_or_call_document(upstreams):
    _, calls = upstreams

    async def capability():
        raise ConnectionError("private index diagnostic")

    app = create_app(document_capability=capability)
    async with app.router.lifespan_context(app):
        response = await call(app)
    assert response.status_code == 503
    assert "private index diagnostic" not in response.text
    assert len(calls) == 1


async def call(app, *, proof: str = PROOF, duplicate_proof: bool = False):
    headers = [("Authorization", f"Bearer {SERVICE_TOKEN}")]
    if proof:
        headers.append(("X-Actor-Delegation", proof))
        if duplicate_proof:
            headers.append(("x-actor-delegation", proof))
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://retrieval.test"
    ) as client:
        return await client.post(
            "/internal/v1/retrieval/search", json=request_body(), headers=headers
        )


@pytest.mark.asyncio
async def test_public_asgi_tenant_document_flow_preserves_proof_and_returns_evidence():
    app, tenant_requests, document_requests, tenant_http, document = build_runtime(
        candidates=[candidate()]
    )
    try:
        response = await call(app)
    finally:
        await document.aclose()
        await tenant_http.aclose()

    assert response.status_code == 200, (
        f"{response.text} tenant_calls={len(tenant_requests)} "
        f"document_calls={len(document_requests)}"
    )
    assert response.json()["data"]["candidates"][0]["chunk_id"] == "chunk-e2e-1"
    assert len(tenant_requests) == 2
    assert len(document_requests) == 1
    for outbound in (*tenant_requests, *document_requests):
        assert outbound.headers.get_list("x-actor-delegation") == [PROOF]
        assert PROOF not in outbound.url.query.decode()
    assert tenant_requests[0].headers.get_list("authorization") == [f"Bearer {TENANT_TOKEN}"]
    assert document_requests[0].headers.get_list("authorization") == [f"Bearer {DOCUMENT_TOKEN}"]
    assert PROOF not in json.dumps(response.json())


@pytest.mark.asyncio
async def test_tenant_denial_fails_before_document_and_valid_empty_remains_success():
    denied_app, denied_tenant, denied_document, denied_http, denied_client = build_runtime(
        deny=True
    )
    try:
        denied = await call(denied_app)
    finally:
        await denied_client.aclose()
        await denied_http.aclose()
    assert denied.status_code == 403, denied.text
    assert denied_document == []
    assert len(denied_tenant) == 1

    empty_app, empty_tenant, empty_document, empty_http, empty_client = build_runtime()
    try:
        empty = await call(empty_app)
    finally:
        await empty_client.aclose()
        await empty_http.aclose()
    assert empty.status_code == 200
    assert empty.json()["data"]["candidates"] == []
    assert len(empty_tenant) == 2
    assert len(empty_document) == 1


@pytest.mark.asyncio
async def test_post_document_authority_denial_discards_candidates_before_response():
    app, tenant_requests, document_requests, tenant_http, document = build_runtime(
        deny_at_authority_call=2,
        candidates=[candidate()],
    )
    try:
        response = await call(app)
    finally:
        await document.aclose()
        await tenant_http.aclose()

    assert response.status_code == 403
    assert response.json()["error"]["errorCode"] == "ACCESS_DENIED"
    assert response.json()["data"] is None
    assert "Synthetic component evidence." not in response.text
    assert "chunk-e2e-1" not in response.text
    assert len(tenant_requests) == 2
    assert len(document_requests) == 1


@pytest.mark.parametrize(
    "proof,duplicate_proof",
    [("", False), ("malformed-proof", False), (PROOF, True)],
)
@pytest.mark.asyncio
async def test_invalid_actor_proof_causes_no_tenant_or_document_calls(proof, duplicate_proof):
    app, tenant_requests, document_requests, tenant_http, document = build_runtime(
        candidates=[candidate()]
    )
    try:
        response = await call(app, proof=proof, duplicate_proof=duplicate_proof)
    finally:
        await document.aclose()
        await tenant_http.aclose()

    assert response.status_code == 403
    assert response.json()["error"]["errorCode"] == "ACCESS_DENIED"
    assert response.json()["data"] is None
    assert tenant_requests == []
    assert document_requests == []
    assert PROOF not in response.text
