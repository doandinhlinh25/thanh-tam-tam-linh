import asyncio
import os

import pytest

from app.api.controllers.health_controller import (
    MongoReadinessProbe,
    get_mongo_readiness_probe,
)
from app.main import app


class FakeProbe:
    def __init__(self, healthy=True):
        self.healthy = healthy
        self.calls = 0

    async def check(self):
        self.calls += 1
        return self.healthy


@pytest.fixture
def probe():
    fake = FakeProbe(True)
    app.dependency_overrides[get_mongo_readiness_probe] = lambda: fake
    yield fake
    app.dependency_overrides.pop(get_mongo_readiness_probe, None)


@pytest.mark.asyncio
async def test_liveness_does_not_call_provider(client, fake_provider, probe):
    response = await client.get("/health/live")
    assert response.status_code == 200
    assert response.json() == {"status": "alive"}
    assert fake_provider.calls == 0
    assert probe.calls == 0  # liveness never depends on the database


@pytest.mark.asyncio
async def test_readiness(client, probe):
    response = await client.get("/health/ready")
    assert response.status_code == 200
    assert response.json() == {"status": "ready"}  # body unchanged
    assert probe.calls == 1


@pytest.mark.asyncio
async def test_readiness_missing_configuration(client, settings, probe):
    settings.llm_model = ""
    response = await client.get("/health/ready")
    assert response.status_code == 503
    assert "upstream-secret" not in response.text
    assert response.json() == {
        "status": "not_ready",
        "checks": {"config": "fail", "mongodb": "ok"},
    }


@pytest.mark.asyncio
async def test_readiness_fails_when_mongodb_is_unreachable(client, settings, probe):
    probe.healthy = False
    settings.mongodb_uri = "mongodb://secret-user:secret-pass@db.internal:27017/"
    response = await client.get("/health/ready")
    assert response.status_code == 503
    assert response.json() == {
        "status": "not_ready",
        "checks": {"config": "ok", "mongodb": "fail"},
    }
    for leaked in ("secret-pass", "secret-user", "db.internal", "mongodb://"):
        assert leaked not in response.text


@pytest.mark.asyncio
async def test_emergency_switch_skips_the_mongodb_check(client, settings, probe):
    probe.healthy = False
    settings.readiness_check_mongodb = False
    response = await client.get("/health/ready")
    assert response.status_code == 200
    assert response.json() == {"status": "ready"}
    assert probe.calls == 0


@pytest.mark.asyncio
async def test_health_root(client):
    response = await client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "service": "chat-service"}


# ----------------------------------------------------------- probe behaviour
class FakeClock:
    def __init__(self):
        self.now = 100.0

    def __call__(self):
        return self.now


@pytest.mark.asyncio
async def test_probe_caches_success_and_failure_for_the_cache_window():
    clock = FakeClock()
    outcomes = [None, RuntimeError("down")]
    calls = []

    async def ping():
        calls.append(clock.now)
        outcome = outcomes.pop(0)
        if outcome:
            raise outcome

    probe = MongoReadinessProbe(
        timeout_seconds=2.0, cache_seconds=5.0, ping=ping, clock=clock
    )
    assert await probe.check() is True
    clock.now += 4.9
    assert await probe.check() is True  # cached, no ping
    clock.now += 0.2
    assert await probe.check() is False  # window expired, pinged, failed
    clock.now += 1.0
    assert await probe.check() is False  # failure is cached too
    assert len(calls) == 2


@pytest.mark.asyncio
async def test_probe_times_out_quickly():
    async def hang():
        await asyncio.sleep(30)

    probe = MongoReadinessProbe(timeout_seconds=0.05, cache_seconds=0, ping=hang)
    loop = asyncio.get_running_loop()
    started = loop.time()
    assert await probe.check() is False
    assert loop.time() - started < 2.0


@pytest.mark.asyncio
async def test_concurrent_probes_share_one_ping():
    gate = asyncio.Event()
    calls = 0

    async def ping():
        nonlocal calls
        calls += 1
        await gate.wait()

    probe = MongoReadinessProbe(timeout_seconds=2.0, cache_seconds=5.0, ping=ping)
    tasks = [asyncio.create_task(probe.check()) for _ in range(5)]
    await asyncio.sleep(0)
    gate.set()
    assert await asyncio.gather(*tasks) == [True] * 5
    assert calls == 1


@pytest.mark.asyncio
async def test_default_probe_reports_not_ready_before_mongodb_is_initialized(
    monkeypatch,
):
    # With no process client, readiness must say "not ready" instead of raising.
    monkeypatch.setattr("app.integrations.database.session._client", None)
    probe = MongoReadinessProbe(timeout_seconds=0.5, cache_seconds=0)
    assert await probe.check() is False


@pytest.mark.asyncio
async def test_probe_against_a_real_replica_set():
    uri = os.getenv("MONGODB_TEST_URI")
    if not uri:
        pytest.skip("MONGODB_TEST_URI is not configured")
    from pymongo import AsyncMongoClient

    client = AsyncMongoClient(uri, serverSelectionTimeoutMS=2000)
    try:

        async def ping():
            await client.admin.command("ping")

        probe = MongoReadinessProbe(timeout_seconds=2.0, cache_seconds=0, ping=ping)
        assert await probe.check() is True
    finally:
        await client.close()

    dead = AsyncMongoClient(
        "mongodb://127.0.0.1:1/?serverSelectionTimeoutMS=200&connectTimeoutMS=200"
    )
    try:

        async def dead_ping():
            await dead.admin.command("ping")

        probe = MongoReadinessProbe(
            timeout_seconds=2.0, cache_seconds=0, ping=dead_ping
        )
        assert await probe.check() is False
    finally:
        await dead.close()


def test_probe_is_built_once_per_app_from_settings():
    class Req:
        class app:
            class state:
                settings = type(
                    "S",
                    (),
                    {
                        "READINESS_MONGO_TIMEOUT_SECONDS": 1.5,
                        "READINESS_CACHE_SECONDS": 3.0,
                    },
                )()

    first = get_mongo_readiness_probe(Req)
    second = get_mongo_readiness_probe(Req)
    assert first is second
    assert (first.timeout_seconds, first.cache_seconds) == (1.5, 3.0)
