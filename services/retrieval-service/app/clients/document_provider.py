import asyncio
from collections.abc import Awaitable, Callable
from typing import Protocol

from app.core.delegated_actor_context import (
    DelegatedVerifiedActorContext,
    DelegationTransportContext,
)
from app.core.errors import RetrievalUnavailableError

from .document_schemas import DocumentSearchInput, DocumentSearchResult

DocumentCapability = Callable[[], Awaitable[bool]]


async def require_document_capability(probe: DocumentCapability, timeout: float) -> None:
    """Require fresh, explicit availability of the configured ACL-filtered index."""
    try:
        async with asyncio.timeout(timeout):
            available = await probe()
    except Exception:
        raise RetrievalUnavailableError() from None
    if available is not True:
        raise RetrievalUnavailableError()


class DocumentProvider(Protocol):
    async def search(
        self,
        request: DocumentSearchInput,
        actor_context: DelegatedVerifiedActorContext,
        transport: DelegationTransportContext,
        *,
        deadline: float,
    ) -> DocumentSearchResult: ...
