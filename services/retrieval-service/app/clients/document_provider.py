from typing import Protocol

from app.core.actor_context import VerifiedActorContext

from .document_schemas import DocumentSearchInput, DocumentSearchResult


class DocumentProvider(Protocol):
    async def search(
        self,
        request: DocumentSearchInput,
        actor_context: VerifiedActorContext,
    ) -> DocumentSearchResult: ...
