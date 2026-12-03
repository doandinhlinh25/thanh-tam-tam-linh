"""Focused public HTTPX configuration compatibility tests for RET-ACTOR-FIX07A-01."""

import asyncio

import httpx
import pytest

from app.clients.tenant_authorization import (
    TenantAuthorizationConfig,
    TenantAuthorizationHttpClient,
)
from app.clients.tenant_httpx_factory import create_tenant_httpx_client
from app.core.actor_delegation import ServiceBearerCredential

TOKEN = "S" * 40


def config():
    return TenantAuthorizationConfig(
        base_url="https://tenant.internal",
        service_credential=ServiceBearerCredential(TOKEN),
        connect_timeout=0.3,
        read_timeout=0.7,
        write_timeout=0.3,
        pool_timeout=0.2,
        total_timeout=1.0,
        max_response_bytes=16384,
        max_connections=10,
        max_keepalive_connections=5,
        max_checked_at_age=30.0,
        max_future_clock_skew=1.0,
    )


def test_factory_client_uses_public_trust_env_and_is_accepted_by_adapter():
    calls = 0

    def unused_transport(_request):
        nonlocal calls
        calls += 1
        return httpx.Response(500)

    cfg = config()
    client = create_tenant_httpx_client(cfg, transport=httpx.MockTransport(unused_transport))
    try:
        assert client.trust_env is False
        TenantAuthorizationHttpClient(cfg, client=client)
        assert calls == 0
        assert not client.is_closed
    finally:
        asyncio.run(client.aclose())


def test_environment_trusting_client_is_rejected_before_transport():
    calls = 0

    def unused_transport(_request):
        nonlocal calls
        calls += 1
        return httpx.Response(500)

    client = httpx.AsyncClient(
        transport=httpx.MockTransport(unused_transport),
        trust_env=True,
    )
    try:
        with pytest.raises(
            ValueError,
            match=r"Injected clients must disable environment proxy settings\.",
        ):
            TenantAuthorizationHttpClient(config(), client=client)
        assert calls == 0
        assert not client.is_closed
    finally:
        asyncio.run(client.aclose())


def test_closed_client_keeps_existing_rejection_behavior():
    client = httpx.AsyncClient(
        transport=httpx.MockTransport(lambda _request: httpx.Response(500)),
        trust_env=False,
    )
    asyncio.run(client.aclose())

    with pytest.raises(ValueError, match=r"An open HTTPX AsyncClient is required\."):
        TenantAuthorizationHttpClient(config(), client=client)
