"""Chat -> Retrieval -> Document over loopback HTTP.

Real: Chat's pipeline and HTTP clients, and the whole Retrieval service under Uvicorn.
Auth, Tenant and the LLM are synthetic. By default Document is a contract-checked stub.
The live_document cases use a published PDF and the real Java HTTP controller from
QwenReadyIT. Only the rotation test pins a pre-rotation capability snapshot.
"""

import asyncio
import json
import os
import sys
import threading
import time
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import httpx
import pytest
import uvicorn
from openapi_schema_validator import OAS30Validator

from app.clients.document_client import DocumentHttpClient
from app.clients.document_provider import DocumentIndex
from app.core.config import get_settings
from app.core.errors import IndexVersionMismatchError
from app.main import create_app, create_runtime_app
from tests.contract.test_document_provider_contract import document_schema

CHAT_SERVICE = Path(__file__).resolve().parents[3] / "chat-service"
DRIVER = Path(__file__).with_name("chat_driver.py")
CHAT_TOKEN = "local-test-chat-to-retrieval-token-0001"
TENANT_TOKEN = "retrieval-to-tenant-service-token-0001"
DOCUMENT_TOKEN = "retrieval-to-document-service-token-0001"
PROOF = "ad1_" + "A" * 43
TENANT = "507f1f77bcf86cd799439011"
COURSE = "507f1f77bcf86cd799439012"
ACTOR = "507f1f77bcf86cd799439013"
AUTH, TENANT_CHECK = "/internal/actor-delegations", "/internal/authorization/actor-delegation"
DOCUMENT = "/internal/v1/documents/vector-search"
REVOKE = f"{AUTH}/revoke"


def failure(code: str) -> dict[str, object]:
    error = {"errorCode": code, "errorMessage": "synthetic", "fieldErrors": {}}
    return {"successful": False, "data": None, "error": error}


def success(data: dict[str, object]) -> dict[str, object]:
    return {"successful": True, "data": data, "error": None}


def chunk(**overrides: object) -> dict[str, object]:
    return {
        "tenantId": TENANT,
        "courseId": COURSE,
        "chunkId": "chunk-7",
        "documentId": "document-1",
        "documentVersion": 2,
        "documentName": "syllabus.pdf",
        "pageFrom": 4,
        "pageTo": 5,
        "text": "Course deadline is December 20.",
        "retrievalScore": 0.8,
        "rank": 1,
        **overrides,
    }


class Upstreams:
    """What the simulated Auth, Tenant and Document services answer, and what they saw."""

    def __init__(self) -> None:
        self.candidates = [chunk()]
        self.document_failure: tuple[int, str] | None = None
        self.stall = False
        self.deny_tenant_check: int | None = None
        self.index_available = True
        self.calls: list[str] = []
        self.unexpected: list[str] = []

    async def capability(self) -> bool:
        return self.index_available

    def respond(self, path, headers, body) -> tuple[int, dict[str, object]]:
        self.calls.append(path)
        now = datetime.now(UTC)
        scope = {"tenantId": TENANT, "courseId": COURSE, "action": "chat:ask"}
        expiry = (now + timedelta(seconds=90)).isoformat()
        if path == AUTH:
            issued = {"actorDelegation": PROOF, "actorId": ACTOR, "expiresAt": expiry}
            return 201, success({**scope, **issued, "audiences": ["retrieval", "document"]})
        if headers["X-Actor-Delegation"] != PROOF:
            self.unexpected.append(f"{path}: wrong actor proof")
        if path == REVOKE:
            return 200, success({"revoked": True})
        token = TENANT_TOKEN if path == TENANT_CHECK else DOCUMENT_TOKEN
        if headers["Authorization"] != f"Bearer {token}" or headers["Cookie"]:
            self.unexpected.append(f"{path}: wrong credentials")
        if path == TENANT_CHECK:
            if self.calls.count(TENANT_CHECK) == self.deny_tenant_check:
                return 403, failure("COURSE_ACCESS_DENIED")
            checked = {"audience": "retrieval", "checkedAt": now.isoformat(), "expiresAt": expiry}
            return 200, success({**scope, **checked, "allowed": True, "actorId": ACTOR})
        self.check_contract("SearchRequest", body)
        if self.document_failure:
            return self.document_failure[0], failure(self.document_failure[1])
        response = success(
            {
                "requestId": body["requestId"],
                "indexVersion": "index-v1",
                "embeddingModelVersion": "embedding-v1",
                "candidates": self.candidates,
            }
        )
        self.check_contract("SearchResponse", response)
        return 200, response

    def check_contract(self, schema: str, value: object) -> None:
        errors = OAS30Validator(document_schema(schema)).iter_errors(value)
        self.unexpected += [f"{schema}: {error.message}" for error in errors]


def serve_upstreams(upstreams: Upstreams) -> ThreadingHTTPServer:
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            status, data = upstreams.respond(self.path, self.headers, body)
            if upstreams.stall and self.path == DOCUMENT:
                # Wait for the client deadline to close this socket.
                self.connection.settimeout(5)
                self.connection.recv(1)
                return
            payload = json.dumps(data).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

    return ThreadingHTTPServer(("127.0.0.1", 0), Handler)


@pytest.fixture
def upstreams():
    return Upstreams()


@pytest.fixture
def live_document(monkeypatch, request):
    raw = os.getenv("DOCUMENT_FLOW_FIXTURE")
    if not raw:
        pytest.skip("requires QwenReadyIT#servesPublishedPdfToRetrieval")
    fixture = json.loads(raw)
    port = fixture[getattr(request, "param", "port")]
    assert type(port) is int and 0 < port <= 65535
    fixture["url"] = f"http://127.0.0.1:{port}"
    monkeypatch.setattr(sys.modules[__name__], "TENANT", fixture["tenant"])
    monkeypatch.setattr(sys.modules[__name__], "COURSE", fixture["course"])
    return fixture


@pytest.fixture
def ask(upstreams, monkeypatch, tmp_path, request):
    """Start Retrieval against the simulated upstreams and ask one question through Chat."""
    live = (
        request.getfixturevalue("live_document")
        if "live_document" in request.fixturenames
        else None
    )

    async def snapshot():
        return DocumentIndex(
            live["index"], live["model"], live["dimension"], acl_before_top_k=True, ready=True
        )

    server = serve_upstreams(upstreams)
    origin = f"http://127.0.0.1:{server.server_port}"
    environment = {
        "CHAT_TO_RETRIEVAL_SERVICE_TOKEN": CHAT_TOKEN,
        "TENANT_BASE_URL": origin,
        "RETRIEVAL_TO_TENANT_TOKEN": TENANT_TOKEN,
        "DOCUMENT_BASE_URL": live["url"] if live else origin,
        "RETRIEVAL_TO_DOCUMENT_TOKEN": DOCUMENT_TOKEN,
        "DOCUMENT_READ_TIMEOUT_SECONDS": "5" if live else "1",
    }
    for name, value in environment.items():
        monkeypatch.setenv(name, value)
    get_settings.cache_clear()
    if live is None:
        application = create_app(document_capability=upstreams.capability)
    elif live["url"] == f"http://127.0.0.1:{live['rotatedPort']}":
        application = create_app(document_index_probe=snapshot)
    else:
        application = create_runtime_app()
    retrieval = uvicorn.Server(
        uvicorn.Config(
            application,
            host="127.0.0.1",
            port=0,
            log_config=None,
            access_log=False,
            timeout_graceful_shutdown=2,
        )
    )
    threads = [
        threading.Thread(target=server.serve_forever, args=(0.02,), daemon=True),
        threading.Thread(target=retrieval.run, daemon=True),
    ]
    for thread in threads:
        thread.start()
    deadline = time.monotonic() + 10
    while not retrieval.started and threads[1].is_alive() and time.monotonic() < deadline:
        time.sleep(0.01)
    assert retrieval.started, "Retrieval did not start on loopback"
    port = retrieval.servers[0].sockets[0].getsockname()[1]

    async def run(*, kong=False, llm_fault=None) -> dict[str, object]:
        if live and live["url"] == f"http://127.0.0.1:{live['port']}":
            async with httpx.AsyncClient(trust_env=False, timeout=8) as client:
                ready = await client.get(f"http://127.0.0.1:{port}/health/ready")
                assert ready.status_code == 200, ready.text
                assert ready.json() == {"status": "ready"}
        config = {
            "auth_url": origin,
            "retrieval_url": f"http://127.0.0.1:{port}",
            "retrieval_token": CHAT_TOKEN,
            "tenant": TENANT,
            "course": COURSE,
            "actor": ACTOR,
            "request_id": "req-flow-1",
            "question": "When is the course deadline?",
            "answer": "Course deadline is December 20 [1].",
        }
        if live:
            config.update(
                question="What should be checked in software testing lesson 1?",
                answer="Check each requirement [1].",
            )
        if llm_fault:
            config["llm_fault"] = llm_fault
        paths = [str(CHAT_SERVICE)]
        if kong and os.getenv("CHAT_TEST_DEPS"):
            paths.append(os.environ["CHAT_TEST_DEPS"])
        process = await asyncio.create_subprocess_exec(
            sys.executable,
            str(DRIVER.with_name("kong_chat_driver.py") if kong else DRIVER),
            json.dumps(config),
            # An empty folder, so a developer's .env for Chat cannot change the result.
            cwd=tmp_path,
            env={**os.environ, "PYTHONPATH": os.pathsep.join(paths), "PYTHONUTF8": "1"},
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        try:
            output, errors = await asyncio.wait_for(
                process.communicate(),
                timeout=120 if os.getenv("CHAT_FLOW_REAL_LLM") == "true" else 40,
            )
        except TimeoutError:
            process.kill()
            await process.wait()
            raise
        assert process.returncode == 0, errors.decode()
        assert upstreams.unexpected == []
        # Chat must hand back the actor proof however the question ends.
        assert upstreams.calls[0] == AUTH and upstreams.calls[-1] == REVOKE
        return json.loads(output)

    yield run
    retrieval.should_exit = True
    server.shutdown()
    for thread in threads:
        thread.join(timeout=5)
    server.server_close()
    get_settings.cache_clear()


async def test_answer_cites_the_exact_document_page_and_version(ask, upstreams):
    result = await ask()

    assert result["status"] == "answered"
    assert result["index_version"] == "index-v1"
    assert result["llm_calls"] == 1
    [citation] = result["citations"]
    assert (citation["document_id"], citation["document_version"]) == ("document-1", 2)
    assert (citation["document_name"], citation["chunk_id"]) == ("syllabus.pdf", "chunk-7")
    assert (citation["page_from"], citation["page_to"]) == (4, 5)
    # Document sent no evidence ID; this one comes from Retrieval.
    assert citation["evidence_id"].startswith("ev1_")
    assert upstreams.calls == [AUTH, TENANT_CHECK, DOCUMENT, TENANT_CHECK, REVOKE]


async def test_no_matching_chunk_is_a_refusal_not_an_error(ask, upstreams):
    upstreams.candidates = []
    result = await ask()

    assert result["status"] == "insufficient_evidence"
    assert result["citations"] == [] and result["llm_calls"] == 0


async def test_access_revoked_during_the_search_releases_nothing(ask, upstreams):
    upstreams.deny_tenant_check = 2
    result = await ask()

    assert result == {"status": 403, "error_code": "COURSE_ACCESS_DENIED", "llm_calls": 0}
    assert DOCUMENT in upstreams.calls


async def test_access_already_revoked_never_reaches_document(ask, upstreams):
    upstreams.deny_tenant_check = 1
    result = await ask()

    assert result == {"status": 403, "error_code": "COURSE_ACCESS_DENIED", "llm_calls": 0}
    assert DOCUMENT not in upstreams.calls


@pytest.mark.parametrize(
    "document_failure,status,code",
    [
        ((403, "ACCESS_DENIED"), 403, "COURSE_ACCESS_DENIED"),
        ((409, "INDEX_VERSION_MISMATCH"), 503, "RETRIEVAL_SERVICE_UNAVAILABLE"),
        ((503, "RETRIEVAL_UNAVAILABLE"), 503, "RETRIEVAL_SERVICE_UNAVAILABLE"),
    ],
    ids=["document-denies", "stale-index", "document-down"],
)
async def test_document_failure_is_never_shown_as_no_evidence(
    ask, upstreams, document_failure, status, code
):
    upstreams.document_failure = document_failure
    assert await ask() == {"status": status, "error_code": code, "llm_calls": 0}


async def test_silent_document_becomes_a_timeout(ask, upstreams):
    upstreams.stall = True
    result = await ask()
    assert result == {"status": 504, "error_code": "RETRIEVAL_TIMEOUT", "llm_calls": 0}


async def test_chunk_from_another_course_is_refused_whole(ask, upstreams):
    upstreams.candidates = [chunk(), chunk(chunkId="chunk-8", courseId=ACTOR, rank=2)]
    result = await ask()
    assert result == {"status": 500, "error_code": "RETRIEVAL_ERROR", "llm_calls": 0}


async def test_missing_index_fails_closed_before_document_is_called(ask, upstreams):
    upstreams.index_available = False
    result = await ask()

    assert result["status"] == 503 and result["llm_calls"] == 0
    assert DOCUMENT not in upstreams.calls


async def test_live_document_cites_published_chunk(live_document, ask, upstreams):
    result = await ask()
    assert result["status"] == "answered"
    assert result["index_version"] == live_document["index"]
    assert result["llm_calls"] == 1
    [citation] = result["citations"]
    assert citation["document_id"] == live_document["id"]
    assert citation["chunk_id"] == live_document["chunk"]
    assert citation["document_version"] == 1 and citation["document_name"] == "fixture.pdf"
    assert (citation["page_from"], citation["page_to"]) == (1, 1)
    assert citation["evidence_id"].startswith("ev1_")
    assert upstreams.calls == [AUTH, TENANT_CHECK, TENANT_CHECK, REVOKE]


@pytest.mark.skipif(os.getenv("DOCUMENT_KONG_IT") != "true", reason="requires isolated Kong TLS")
async def test_live_document_kong_persists_citation(live_document, ask, upstreams):
    assert await ask(kong=True) == {
        "document": live_document["id"],
        "chunk": live_document["chunk"],
        "version": 1,
        "index": live_document["index"],
    }
    assert upstreams.calls == [AUTH, TENANT_CHECK, TENANT_CHECK, REVOKE]


@pytest.mark.skipif(
    os.getenv("DOCUMENT_KONG_FAULT_IT") != "true", reason="requires isolated Kong TLS"
)
@pytest.mark.parametrize(
    "fault,status,code",
    [("timeout", 504, "LLM_UPSTREAM_TIMEOUT"), ("rate_limited", 503, "LLM_PROVIDER_RATE_LIMITED")],
)
async def test_live_document_kong_llm_failure_is_an_error_not_a_refusal(
    live_document, ask, upstreams, fault, status, code
):
    # Chat's real provider against a stalled or rate-limited stub, through Kong.
    assert await ask(kong=True, llm_fault=fault) == {
        "status": status,
        "error_code": code,
        "llm_calls": 1,
        "assistant_messages": 0,
    }
    assert upstreams.calls == [AUTH, TENANT_CHECK, TENANT_CHECK, REVOKE]


@pytest.mark.skipif(
    os.getenv("DOCUMENT_DELETED_FLOW_IT") != "true", reason="requires QwenReadyIT deletion step"
)
async def test_deleted_document_is_refused_not_cited(live_document, ask, upstreams):
    # QwenReadyIT marked the only published document DELETING just before this question.
    result = await ask()

    assert result["status"] == "insufficient_evidence"
    assert result["citations"] == [] and result["llm_calls"] == 0
    assert upstreams.calls == [AUTH, TENANT_CHECK, TENANT_CHECK, REVOKE]


async def test_live_document_revoked_before_release(live_document, ask, upstreams):
    upstreams.deny_tenant_check = 2
    assert await ask() == {"status": 403, "error_code": "COURSE_ACCESS_DENIED", "llm_calls": 0}
    assert upstreams.calls == [AUTH, TENANT_CHECK, TENANT_CHECK, REVOKE]


async def test_live_document_denies_on_second_document_check(
    live_document, ask, upstreams, monkeypatch
):
    monkeypatch.setattr(sys.modules[__name__], "PROOF", "ad1_" + "B" * 43)
    assert await ask() == {"status": 403, "error_code": "COURSE_ACCESS_DENIED", "llm_calls": 0}
    assert upstreams.calls == [AUTH, TENANT_CHECK, REVOKE]


@pytest.mark.parametrize("live_document", ["rotatedPort"], indirect=True)
async def test_live_document_rotated_after_probe_returns_503_to_chat(live_document, ask, upstreams):
    assert await ask() == {
        "status": 503,
        "error_code": "RETRIEVAL_SERVICE_UNAVAILABLE",
        "llm_calls": 0,
    }
    assert upstreams.calls == [AUTH, TENANT_CHECK, REVOKE]


async def test_live_document_conflict_maps_to_503(live_document):
    from tests.unit.test_document_client import (
        actor_context,
        invoke_search,
        make_input,
        make_settings,
    )

    settings = make_settings(
        document_base_url=live_document["url"], retrieval_to_document_token=DOCUMENT_TOKEN
    )
    actor = actor_context(tenant_id=TENANT, course_id=COURSE, actor_user_id=ACTOR)
    async with DocumentHttpClient(settings) as client:
        with pytest.raises(IndexVersionMismatchError) as caught:
            await invoke_search(client, make_input(expected_index_version="stale"), actor)
    assert caught.value.status_code == 503
    assert caught.value.error_code == "INDEX_VERSION_MISMATCH"
