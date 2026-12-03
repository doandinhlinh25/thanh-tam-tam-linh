from typing import Protocol

from app.core.delegated_actor_context import (
    DelegatedVerifiedActorContext,
    DelegationTransportContext,
)

from .document_schemas import DocumentSearchInput, DocumentSearchResult


class DocumentProvider(Protocol):
    async def search(
        self,
        request: DocumentSearchInput,
        actor_context: DelegatedVerifiedActorContext,
        transport: DelegationTransportContext,
        *,
        deadline: float,
    ) -> DocumentSearchResult: ...
