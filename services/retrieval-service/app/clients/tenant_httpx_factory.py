"""HTTPX factory for the Tenant authorization upstream."""

from __future__ import annotations

import httpx

from app.clients.tenant_authorization import TenantAuthorizationConfig


def create_tenant_httpx_client(
    config: TenantAuthorizationConfig, *, transport: httpx.AsyncBaseTransport | None = None
) -> httpx.AsyncClient:
    """Create a reusable caller-owned client; caller wires it into lifespan later."""
    return httpx.AsyncClient(
        base_url=config.base_url,
        timeout=httpx.Timeout(
            connect=config.connect_timeout,
            read=config.read_timeout,
            write=config.write_timeout,
            pool=config.pool_timeout,
        ),
        limits=httpx.Limits(
            max_connections=config.max_connections,
            max_keepalive_connections=config.max_keepalive_connections,
        ),
        follow_redirects=False,
        trust_env=False,
        verify=True,
        headers={},
        transport=transport,
    )
