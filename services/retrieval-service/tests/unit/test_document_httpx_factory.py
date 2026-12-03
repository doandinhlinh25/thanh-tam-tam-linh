import asyncio

import pytest

from app.clients.document_httpx_factory import create_document_httpx_client
from app.core.config import Settings
from app.core.errors import RetrievalUnavailableError


def _settings():
    return Settings(
        document_base_url="https://document.internal",
        retrieval_to_document_token="D" * 40,
    )


def test_trusted_factory_sets_destination_tls_proxy_redirect_timeout_and_pool_policy():
    client = create_document_httpx_client(_settings())
    try:
        assert str(client.base_url) == "https://document.internal"
        assert client._trust_env is False
        assert client.follow_redirects is False
        assert client._transport._pool._ssl_context.check_hostname is True
        assert client._transport._pool._ssl_context.verify_mode == 2
        assert client.headers.get("authorization") is None
        assert client.timeout.connect == 2.0
        assert client.timeout.read == 5.0
        assert client.timeout.write == 2.0
        assert client.timeout.pool == 1.0
        assert client._transport._pool._max_connections == 20
        assert client._transport._pool._max_keepalive_connections == 10
    finally:
        asyncio.run(client.aclose())


def test_factory_fails_closed_without_provider_configuration():
    with pytest.raises(RetrievalUnavailableError):
        create_document_httpx_client(Settings())
