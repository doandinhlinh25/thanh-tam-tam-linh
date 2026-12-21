import asyncio
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import TYPE_CHECKING, Protocol

from app.core.delegated_actor_context import (
    DelegatedVerifiedActorContext,
    DelegationTransportContext,
)
from app.core.errors import RetrievalUnavailableError

from .document_schemas import DocumentSearchInput, DocumentSearchResult

if TYPE_CHECKING:
    from app.core.config import Settings

DocumentCapability = Callable[[], Awaitable[bool]]


@dataclass(frozen=True, slots=True)
class DocumentIndex:
    """Owner-supplied capability in memory, independent of the pending wire contract."""

    index_version: str
    model_version: str
    dimension: int
    acl_before_top_k: bool
    ready: bool


DocumentIndexProbe = Callable[[], Awaitable[DocumentIndex]]
QWEN_INDEX = DocumentIndex(
    "qwen3e-0.6b-1024-v1",
    "Qwen/Qwen3-Embedding-0.6B@97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3",
    1024,
    acl_before_top_k=True,
    ready=True,
)


def expected_document_index(settings: "Settings") -> DocumentIndex:
    """Build the index profile Retrieval accepts from configuration."""
    return DocumentIndex(
        settings.retrieval_expected_index_version,
        settings.retrieval_expected_embedding_model_version,
        settings.retrieval_expected_embedding_dimension,
        acl_before_top_k=True,
        ready=True,
    )


def index_capability(probe: DocumentIndexProbe, expected: DocumentIndex) -> DocumentCapability:
    async def verify() -> bool:
        snapshot = await probe()
        return (
            isinstance(snapshot, DocumentIndex)
            and snapshot.ready is True
            and snapshot.acl_before_top_k is True
            and type(snapshot.dimension) is int
            and snapshot == expected
        )

    return verify


def qwen_capability(probe: DocumentIndexProbe) -> DocumentCapability:
    """Capability bound to the default pinned Qwen3 index."""
    return index_capability(probe, QWEN_INDEX)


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
