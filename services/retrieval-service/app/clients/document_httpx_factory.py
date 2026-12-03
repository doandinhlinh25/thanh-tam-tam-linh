import httpx

from app.core.config import Settings
from app.core.errors import RetrievalUnavailableError


def create_document_httpx_client(
    settings: Settings,
    *,
    transport: httpx.AsyncBaseTransport | None = None,
) -> httpx.AsyncClient:
    """Create the production-policy client used by the isolated Document adapter."""
    if not settings.document_base_url or not settings.retrieval_to_document_token:
        raise RetrievalUnavailableError()
    timeout = httpx.Timeout(
        connect=settings.document_connect_timeout_seconds,
        read=settings.document_read_timeout_seconds,
        write=settings.document_write_timeout_seconds,
        pool=settings.document_pool_timeout_seconds,
    )
    return httpx.AsyncClient(
        base_url=settings.document_base_url,
        timeout=timeout,
        limits=httpx.Limits(
            max_connections=settings.document_max_connections,
            max_keepalive_connections=settings.document_max_keepalive_connections,
        ),
        follow_redirects=False,
        trust_env=False,
        verify=True,
        headers={},
        transport=transport,
    )
