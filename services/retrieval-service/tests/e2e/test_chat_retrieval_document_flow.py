"""Chat -> Retrieval -> Document over loopback HTTP.

Real: Chat's pipeline and HTTP clients, and the whole Retrieval service under Uvicorn.
Simulated: Auth, Tenant, the LLM and Document. Document has no vector search yet, so its
stub is held to ``contracts/openapi/document.v1.yaml`` in both directions. These tests do
not show that Document enforces permissions or that search results are relevant.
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

import pytest
import uvicorn
from openapi_schema_validator import OAS30Validator

from app.core.config import get_settings
from app.main import create_app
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
def ask(upstreams, monkeypatch, tmp_path):
    """Start Retrieval against the simulated upstreams and ask one question through Chat."""
    server = serve_upstreams(upstreams)
    origin = f"http://127.0.0.1:{server.server_port}"
    environment = {
        "CHAT_TO_RETRIEVAL_SERVICE_TOKEN": CHAT_TOKEN,
        "TENANT_BASE_URL": origin,
        "RETRIEVAL_TO_TENANT_TOKEN": TENANT_TOKEN,
        "DOCUMENT_BASE_URL": origin,
        "RETRIEVAL_TO_DOCUMENT_TOKEN": DOCUMENT_TOKEN,
        "DOCUMENT_READ_TIMEOUT_SECONDS": "1",
    }
    for name, value in environment.items():
        monkeypatch.setenv(name, value)
    get_settings.cache_clear()
    retrieval = uvicorn.Server(
        uvicorn.Config(
            create_app(document_capability=upstreams.capability),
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

    async def run() -> dict[str, object]:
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
        process = await asyncio.create_subprocess_exec(
            sys.executable,
            str(DRIVER),
            json.dumps(config),
            # An empty folder, so a developer's .env for Chat cannot change the result.
            cwd=tmp_path,
            env={**os.environ, "PYTHONPATH": str(CHAT_SERVICE), "PYTHONUTF8": "1"},
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        try:
            output, errors = await asyncio.wait_for(process.communicate(), timeout=40)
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
