"""Citation value objects linking answer statements to source chunks."""

from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class Citation:
    document_id: str
    chunk_id: str
    title: str
    snippet: str
    page_number: int | None = None


@dataclass(frozen=True)
class ChatCitation:
    """Domain ChatCitation linking inline answers to verified evidence candidates."""

    citation_id: str
    evidence_id: str
    source_type: str
    document_id: str
    document_name: str
    page_from: int
    page_to: int
    snippet: str
    chunk_id: str | None = None
    document_version: int | None = None
    rank: int | None = None
    retrieval_score: float | None = None

    def __post_init__(self) -> None:
        if self.chunk_id is None:
            object.__setattr__(self, "chunk_id", self.evidence_id)

    @property
    def citationId(self) -> str:
        return self.citation_id

    @property
    def evidenceId(self) -> str:
        return self.evidence_id

    @property
    def sourceType(self) -> str:
        return self.source_type

    @property
    def documentId(self) -> str:
        return self.document_id

    @property
    def documentName(self) -> str:
        return self.document_name

    @property
    def pageFrom(self) -> int:
        return self.page_from

    @property
    def pageTo(self) -> int:
        return self.page_to

    def to_dict(self) -> dict[str, Any]:
        return {
            "citation_id": self.citation_id,
            "evidence_id": self.evidence_id,
            "source_type": self.source_type,
            "document_id": self.document_id,
            "document_name": self.document_name,
            "page_from": self.page_from,
            "page_to": self.page_to,
            "snippet": self.snippet,
            "chunk_id": self.chunk_id or self.evidence_id,
            "document_version": self.document_version,
            "rank": self.rank,
            "retrieval_score": self.retrieval_score,
        }
