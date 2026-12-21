"""Opt-in local Kong TLS -> Chat API with isolated Mongo, synthetic auth and generation.

With CHAT_FLOW_REAL_LLM=true the answer comes from the LLM configured in Chat's own .env
instead of the synthetic one, and CHAT_FLOW_REAL_LLM_REPORT names a file for the answer.
A config "llm_fault" of "timeout" or "rate_limited" points Chat's real OpenAI-compatible
provider at a loopback stub that stalls or answers 429, and returns what Kong relayed.
"""

import asyncio
import contextlib
import json
import logging
import os
import ssl
import sys
import threading
import time
import uuid
from datetime import UTC
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

import httpx
import uvicorn
from app.ai.llm.providers.openai_provider import OpenAIProvider
from app.ai.retrieval.client import RetrievalClient
from app.core.logging import logger as chat_logger
from app.dependencies import get_course_chat_context, get_delegation_issue_context, get_uow
from app.domain.value_objects.tenant_context import TenantContext
from app.integrations.auth_actor_delegation.client import AuthActorDelegationClient
from app.integrations.auth_actor_delegation.context import DelegationIssueContext
from app.integrations.database.unit_of_work import UnitOfWork
from bson.codec_options import CodecOptions
from chat_driver import SyntheticLLM
from pymongo import AsyncMongoClient
from scripts.mongodb_migrate import ensure_indexes

from app.core.config import Settings, get_settings
from app.main import app

REAL_LLM = os.getenv("CHAT_FLOW_REAL_LLM") == "true"


class CountingLLM:
    """The LLM from Chat's .env, counted like the synthetic one."""

    def __init__(self) -> None:
        env = Path(
            os.environ.get("CHAT_FLOW_CHAT_ENV", Path(__file__).parents[3] / "chat-service/.env")
        )
        self.provider = OpenAIProvider(Settings(_env_file=env))
        self.calls = 0

    async def generate(self, request):
        self.calls += 1
        return await self.provider.generate(request)


class FaultyLLM:
    """Chat's real provider against a loopback stub that stalls or rate-limits."""

    def __init__(self, fault: str) -> None:
        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_POST(self):
                self.rfile.read(int(self.headers["Content-Length"]))
                if fault == "timeout":
                    time.sleep(3)
                    return
                body = b'{"error":{"message":"rate limited","code":429}}'
                self.send_response(429)
                self.send_header("Content-Type", "application/json")
                self.send_header("Retry-After", "30")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

        assert fault in ("timeout", "rate_limited")
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        threading.Thread(target=self.server.serve_forever, args=(0.02,), daemon=True).start()
        settings = Settings(
            _env_file=None,
            LLM_BASE_URL=f"http://127.0.0.1:{self.server.server_port}/v1",
            LLM_MODEL="stub-model",
            LLM_API_KEY="stub-key",
            LLM_TIMEOUT_SECONDS=1.0,
            LLM_MAX_RETRIES=0,
        )
        self.provider = OpenAIProvider(settings)
        self.calls = 0

    async def generate(self, request):
        self.calls += 1
        return await self.provider.generate(request)

    def close(self) -> None:
        self.server.shutdown()
        self.server.server_close()


# Chat logs to the stdout it saw at import; stdout carries only the JSON result here.
for handler in chat_logger.handlers:
    if isinstance(handler, logging.StreamHandler):
        handler.setStream(sys.stderr)


async def run(config):
    uri = os.environ["DOCUMENT_PAGES_TEST_MONGODB_URI"]
    assert urlsplit(uri).hostname == "127.0.0.1" and urlsplit(uri).path == "/d03_pages_fixture"
    client = AsyncMongoClient(uri, serverSelectionTimeoutMS=5000)
    database = client.get_database(
        f"tt_chat_test_{uuid.uuid4().hex}", codec_options=CodecOptions(tz_aware=True, tzinfo=UTC)
    )
    await ensure_indexes(database)
    uow = UnitOfWork(client, database)
    tenant, course, actor, request_id = (
        config[key] for key in ("tenant", "course", "actor", "request_id")
    )
    auth = AuthActorDelegationClient(config["auth_url"], "synthetic-chat-to-auth-token")
    retrieval = RetrievalClient(
        base_url=config["retrieval_url"], service_token=config["retrieval_token"]
    )
    fault = config.get("llm_fault")
    if fault:
        llm = FaultyLLM(fault)
    else:
        llm = CountingLLM() if REAL_LLM else SyntheticLLM(config["answer"])
    app.state.settings = get_settings()
    app.state.auth_actor_delegation_client = auth
    app.state.retrieval_client = retrieval
    app.state.llm_provider = llm

    def context(course_id: str):
        assert course_id == course
        return TenantContext(tenant, actor, course, request_id)

    app.dependency_overrides[get_course_chat_context] = context
    app.dependency_overrides[get_delegation_issue_context] = lambda: DelegationIssueContext(
        tenant, course, actor, request_id, "tokenAdmin=synthetic-session", "synthetic-csrf"
    )
    app.dependency_overrides[get_uow] = lambda: uow
    server = uvicorn.Server(
        uvicorn.Config(
            app, host="127.0.0.1", port=18286, lifespan="off", access_log=False, log_config=None
        )
    )
    task = asyncio.create_task(server.serve())
    try:
        async with asyncio.timeout(8):
            while not server.started:
                if task.done():
                    await task
                    raise RuntimeError("Chat failed to start")
                await asyncio.sleep(0.05)
        # Pin only the disposable gateway's certificates, issued for Kong rather than loopback.
        tls = ssl.create_default_context(cadata=os.environ["KONG_TEST_CERTS"])
        tls.check_hostname = False
        async with httpx.AsyncClient(
            verify=tls, trust_env=False, timeout=90 if REAL_LLM else 30
        ) as http:
            response = await http.post(
                f"https://127.0.0.1:18443/api/v1/courses/{course}/chat",
                json={"question": config["question"]},
                headers={
                    "X-Tenant-Id": tenant,
                    "Cookie": "tokenAdmin=synthetic-session",
                    "Origin": "http://localhost:3000",
                    "X-CSRF-Token": "synthetic-csrf",
                },
            )
        assert "kong/" in response.headers["via"].lower()
        if fault:
            error = response.json().get("error") or {}
            return {
                "status": response.status_code,
                "error_code": error.get("code") or error.get("errorCode"),
                "llm_calls": llm.calls,
                "assistant_messages": await database["messages"].count_documents(
                    {"role": "assistant"}
                ),
            }
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["status"] == "answered" and llm.calls == 1
        message = await uow.messages.get_by_id(body["message_id"], tenant, actor)
        [stored] = message.citations
        if REAL_LLM and os.getenv("CHAT_FLOW_REAL_LLM_REPORT"):
            report = {"question": config["question"], "answer": body.get("answer")}
            report["citations"] = body["citations"]
            Path(os.environ["CHAT_FLOW_REAL_LLM_REPORT"]).write_text(
                json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
            )
        [public] = body["citations"]
        assert public["chunk_id"] == stored.evidence_id
        assert public["document_id"] == stored.document_id
        assert public["page_from"] == stored.page_from == 1
        assert message.retrieval_provenance.pipeline_variant == "A"
        return {
            "document": stored.document_id,
            "chunk": stored.chunk_id,
            "version": stored.document_version,
            "index": message.retrieval_provenance.index_version,
        }
    finally:
        server.should_exit = True
        await task
        await retrieval.close()
        await auth.close()
        if fault:
            llm.close()
        await uow.close()
        await client.drop_database(database.name)
        await client.close()


if __name__ == "__main__":
    with contextlib.redirect_stdout(sys.stderr):
        result = asyncio.run(run(json.loads(sys.argv[1])))
    print(json.dumps(result))
