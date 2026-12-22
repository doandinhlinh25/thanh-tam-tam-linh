"""Real Python Chat consumer -> Tenant HTTP -> native Mongo policy transactions.

Auth identities and the AI pipeline are deterministic fixtures; this does not
claim deployed Auth, Gateway or paid LLM end-to-end coverage.
"""

import asyncio
import json
import os
import queue
import shutil
import subprocess
import threading
from datetime import UTC
from pathlib import Path
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import httpx
import pytest
import pytest_asyncio
from bson.codec_options import CodecOptions
from pymongo import AsyncMongoClient

from app.ai.pipeline import PipelineResult
from app.core.exceptions import QuotaExceededException
from app.domain.value_objects.tenant_context import TenantContext
from app.integrations.database.unit_of_work import UnitOfWork
from app.integrations.tenant_authorization.client import TenantAuthorizationClient
from app.integrations.tenant_authorization.errors import (
    ChatAuthorizationError,
    authorization_timeout,
)
from app.services.chat_service import ChatService
from scripts.mongodb_migrate import ensure_indexes


class TenantFixture:
    def __init__(self, directory):
        root = Path(__file__).resolve().parents[4]
        node = shutil.which("node")
        if node is None or not (root / "node_modules/tsx").exists():
            pytest.fail("Tenant/Chat HTTP integration requires Node 22 and root npm ci")
        self.log_path = directory / "tenant-fixture.stderr"
        self.stderr = self.log_path.open("w", encoding="utf-8")
        self.process = subprocess.Popen(
            [node, "--import", "tsx", "test/tenant-chat-quota-fixture.ts"],
            cwd=root,
            env={**os.environ, "TENANT_CHAT_QUOTA_TEST_FIXTURE": "1"},
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=self.stderr,
            text=True,
            encoding="utf-8",
        )
        self.lines = queue.Queue()

        def read_lines():
            for line in self.process.stdout:
                self.lines.put(line)
            self.lines.put(None)

        threading.Thread(target=read_lines, daemon=True).start()
        try:
            self.info = self.read()
            assert self.info.get("ready") is True
        except BaseException:
            self.close()
            raise

    def read(self):
        try:
            line = self.lines.get(timeout=90)
        except queue.Empty:
            pytest.fail(
                "Tenant/Mongo fixture timed out; inspect private fixture stderr"
            )
        if line is None:
            pytest.fail("Tenant/Mongo fixture exited; inspect private fixture stderr")
        return json.loads(line)

    def rpc(self, operation, **kwargs):
        self.process.stdin.write(json.dumps({"op": operation, **kwargs}) + "\n")
        self.process.stdin.flush()
        return self.read()

    def close(self):
        try:
            if self.process.poll() is None:
                self.process.stdin.write('{"op":"stop"}\n')
                self.process.stdin.flush()
                self.process.stdin.close()
                try:
                    self.process.wait(timeout=30)
                except subprocess.TimeoutExpired:
                    self.process.kill()
                    self.process.wait(timeout=10)
                    pytest.fail("Owned Tenant/Mongo fixture failed graceful cleanup")
                if self.process.returncode != 0:
                    pytest.fail("Tenant/Mongo fixture exited unsuccessfully")
        finally:
            self.process.stdin.close()
            self.process.stdout.close()
            self.stderr.close()


@pytest.fixture(scope="module")
def tenant_server(tmp_path_factory):
    fixture = TenantFixture(tmp_path_factory.mktemp("tenant-chat-quota"))
    try:
        yield fixture
    finally:
        fixture.close()


def test_fixture_keeps_startup_diagnostics_out_of_json_control_stream(tenant_server):
    log = tenant_server.log_path.read_text(encoding="utf-8")
    assert "Starting isolated Tenant/Chat quota fixture" in log
    assert tenant_server.info["credential"] not in log


@pytest_asyncio.fixture
async def runtime(tenant_server):
    await asyncio.to_thread(tenant_server.rpc, "reset")
    info = tenant_server.info
    client = AsyncMongoClient(info["mongoUri"], serverSelectionTimeoutMS=3000)
    database = client.get_database(
        "chat_quota_" + uuid4().hex,
        codec_options=CodecOptions(tz_aware=True, tzinfo=UTC),
    )
    await ensure_indexes(database)
    uow = UnitOfWork(client, database)
    async with httpx.AsyncClient(timeout=10) as http:
        quota = TenantAuthorizationClient(info["baseUrl"], info["credential"], http)
        try:
            yield tenant_server, quota, uow, http
        finally:
            await uow.close()
            await client.drop_database(database.name)
            await client.close()


async def consume(quota, info, request_id=None, actor="owner", **kwargs):
    return await quota.consume_chat_quota(
        tenant_id=kwargs.get("tenant", info["tenant"]),
        course_id=kwargs.get("course", info["course"]),
        request_id=request_id or str(uuid4()),
        session_cookie="tokenAdmin=fixture-" + actor,
    )


def chat_service(uow, consumer, pipeline=None):
    pipeline = pipeline or AsyncMock()
    pipeline.run.return_value = PipelineResult(
        result_state="answered", answer="Fixture answer", citations=[], metadata={}
    )
    return ChatService(
        pipeline=pipeline,
        uow=uow,
        usage_repo=uow.usage,
        tenant_daily_request_limit=1,
        quota_consumer=consumer,
        idempotency_key_ring={"v1": "synthetic-fixture-key-for-operation-tests"},
        idempotency_key_version="v1",
    )


@pytest.mark.asyncio
async def test_real_chat_keeps_usage_but_never_uses_local_allowance(runtime):
    server, quota, uow, _ = runtime
    info = server.info

    async def consumer(_, operation):
        return await consume(quota, info, operation)

    context = TenantContext(info["tenant"], info["user"], info["course"], "fixture")
    with patch.object(
        uow.usage,
        "count_since",
        AsyncMock(side_effect=AssertionError("Local quota used")),
    ) as local:
        await chat_service(uow, consumer).answer_question(context, "first")
        await chat_service(uow, consumer).answer_question(context, "second")
        local.assert_not_awaited()
    state = await asyncio.to_thread(server.rpc, "state")
    assert state["receipts"] == state["total"] == 2
    assert state["users"][info["user"]] == 2
    assert await uow.database.model_usage.count_documents({}) == 2
    assert await uow.database.messages.count_documents({}) == 4


@pytest.mark.asyncio
async def test_real_user_then_tenant_caps_and_retry_after(runtime):
    server, quota, _, _ = runtime
    await asyncio.to_thread(server.rpc, "reset", tenantLimit=2, userLimit=1)
    info = server.info
    await consume(quota, info)
    with pytest.raises(QuotaExceededException) as user_error:
        await consume(quota, info)
    assert user_error.value.error_code == "CHAT_USER_QUOTA_EXCEEDED"
    assert 1 <= user_error.value.retry_after_seconds <= 86400
    await consume(quota, info, actor="second")
    with pytest.raises(QuotaExceededException) as tenant_error:
        await consume(quota, info, actor="second")
    assert tenant_error.value.error_code == "CHAT_QUOTA_EXCEEDED"
    state = await asyncio.to_thread(server.rpc, "state")
    assert state["receipts"] == state["total"] == 2
    assert sorted(state["users"].values()) == [1, 1]


@pytest.mark.asyncio
async def test_real_parallel_replay_is_charged_once_and_conflicts_are_not_charged(
    runtime,
):
    server, quota, _, _ = runtime
    key = str(uuid4())
    replies = await asyncio.gather(
        *(consume(quota, server.info, key) for _ in range(8))
    )
    assert sum(reply.consumed for reply in replies) == 1
    for options in ({"actor": "second"}, {"course": server.info["alternateCourse"]}):
        with pytest.raises(ChatAuthorizationError) as caught:
            await consume(quota, server.info, key, **options)
        assert caught.value.status_code == 409
    state = await asyncio.to_thread(server.rpc, "state")
    assert state["receipts"] == state["total"] == 1


@pytest.mark.asyncio
async def test_real_parallel_new_requests_cannot_overdraw(runtime):
    server, quota, _, _ = runtime
    await asyncio.to_thread(server.rpc, "reset", tenantLimit=3, userLimit=2)
    replies = await asyncio.gather(
        *(consume(quota, server.info) for _ in range(8)), return_exceptions=True
    )
    assert sum(not isinstance(reply, Exception) for reply in replies) == 2
    assert all(
        isinstance(reply, QuotaExceededException)
        for reply in replies
        if isinstance(reply, Exception)
    )
    await consume(quota, server.info, actor="second")
    state = await asyncio.to_thread(server.rpc, "state")
    assert state["receipts"] == state["total"] == 3
    assert sorted(state["users"].values()) == [1, 2]


@pytest.mark.asyncio
async def test_lost_ack_retry_reuses_actual_tenant_receipt(runtime):
    server, quota, uow, _ = runtime
    calls = []

    async def consumer(_, operation):
        reply = await consume(quota, server.info, operation)
        calls.append((operation, reply.consumed))
        if len(calls) == 1:
            raise authorization_timeout()  # Tenant committed; Chat did not receive the ack.

    pipeline = AsyncMock()
    service = chat_service(uow, consumer, pipeline)
    context = TenantContext(
        server.info["tenant"], server.info["user"], server.info["course"], "lost-ack"
    )
    key = str(uuid4())
    with pytest.raises(ChatAuthorizationError) as error:
        await service.answer_question(context, "same question", idempotency_key=key)
    assert error.value.status_code == 504
    pipeline.run.assert_not_awaited()
    await service.answer_question(context, "same question", idempotency_key=key)
    assert calls[0][0] == calls[1][0] and [call[1] for call in calls] == [True, False]
    pipeline.run.assert_awaited_once()
    assert (await asyncio.to_thread(server.rpc, "state"))["total"] == 1


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "operation,status",
    [
        ("revokeSession", 401),
        ("revokeMembership", 403),
        ("archiveCourse", 403),
        ("disableTenant", 404),
    ],
)
async def test_real_replay_rechecks_session_membership_course_and_tenant(
    runtime, operation, status
):
    server, quota, _, _ = runtime
    key = str(uuid4())
    await consume(quota, server.info, key)
    await asyncio.to_thread(server.rpc, operation)
    with pytest.raises(ChatAuthorizationError) as error:
        await consume(quota, server.info, key)
    assert error.value.status_code == status
    assert (await asyncio.to_thread(server.rpc, "state"))["total"] == 1


@pytest.mark.asyncio
async def test_real_cross_tenant_and_missing_membership_never_charge(runtime):
    server, quota, _, _ = runtime
    for options in ({"actor": "outsider"}, {"tenant": server.info["otherTenant"]}):
        with pytest.raises(ChatAuthorizationError) as error:
            await consume(quota, server.info, **options)
        assert error.value.status_code == 403
    assert (await asyncio.to_thread(server.rpc, "state"))["receipts"] == 0


@pytest.mark.asyncio
async def test_migration_and_service_credentials_fail_closed_without_local_fallback(
    runtime,
):
    server, quota, uow, http = runtime
    bad = TenantAuthorizationClient(
        server.info["baseUrl"], "wrong-fixture-credential", http
    )
    with pytest.raises(ChatAuthorizationError) as credential:
        await consume(bad, server.info)
    assert credential.value.status_code == 503
    await asyncio.to_thread(server.rpc, "unready")

    async def consumer(_, operation):
        await consume(quota, server.info, operation)

    pipeline = AsyncMock()
    with patch.object(
        uow.usage,
        "count_since",
        AsyncMock(side_effect=AssertionError("Local fallback")),
    ) as local:
        with pytest.raises(ChatAuthorizationError) as migration:
            await chat_service(uow, consumer, pipeline).answer_question(
                TenantContext(
                    server.info["tenant"],
                    server.info["user"],
                    server.info["course"],
                    "unready",
                ),
                "blocked",
            )
        assert migration.value.status_code == 503
        local.assert_not_awaited()
    pipeline.run.assert_not_awaited()
    assert (await asyncio.to_thread(server.rpc, "state"))["receipts"] == 0


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "tenant_limit,user_limit,error_code",
    [
        (0, 2, "CHAT_QUOTA_EXCEEDED"),
        (2, 0, "CHAT_USER_QUOTA_EXCEEDED"),
    ],
)
async def test_real_zero_is_disabled_never_unlimited(
    runtime, tenant_limit, user_limit, error_code
):
    server, quota, _, _ = runtime
    await asyncio.to_thread(
        server.rpc, "reset", tenantLimit=tenant_limit, userLimit=user_limit
    )
    with pytest.raises(QuotaExceededException) as caught:
        await consume(quota, server.info)
    assert caught.value.error_code == error_code
    assert (await asyncio.to_thread(server.rpc, "state"))["receipts"] == 0


@pytest.mark.asyncio
async def test_provider_failure_does_not_refund_or_repeat_a_tenant_charge(runtime):
    server, quota, uow, _ = runtime
    await asyncio.to_thread(server.rpc, "reset", tenantLimit=1, userLimit=1)
    accepted = []

    async def consumer(_, operation):
        accepted.append((await consume(quota, server.info, operation)).consumed)

    pipeline = AsyncMock()
    service = chat_service(uow, consumer, pipeline)
    pipeline.run.side_effect = RuntimeError("Synthetic provider failure")
    context = TenantContext(
        server.info["tenant"], server.info["user"], server.info["course"], "provider"
    )
    key = str(uuid4())
    with pytest.raises(RuntimeError):
        await service.answer_question(context, "same question", idempotency_key=key)
    assert (await asyncio.to_thread(server.rpc, "state"))["total"] == 1
    with pytest.raises(QuotaExceededException):
        await service.answer_question(
            context, "new question", idempotency_key=str(uuid4())
        )
    pipeline.run.side_effect = None
    await service.answer_question(context, "same question", idempotency_key=key)
    assert accepted == [True, False]
    assert (await asyncio.to_thread(server.rpc, "state"))["total"] == 1


@pytest.mark.asyncio
async def test_actual_tenant_transport_outage_does_not_log_user_out_or_fall_back(
    runtime,
):
    server, quota, _, _ = runtime
    await asyncio.to_thread(server.rpc, "closeHttp")
    try:
        with pytest.raises(ChatAuthorizationError) as outage:
            await consume(quota, server.info)
        assert outage.value.status_code == 503
        assert outage.value.error_code == "AUTH_DEPENDENCY_FAILURE"
        assert (await asyncio.to_thread(server.rpc, "state"))["receipts"] == 0
    finally:
        await asyncio.to_thread(server.rpc, "openHttp")
