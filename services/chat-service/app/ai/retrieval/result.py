"""Validated Retrieval batch and its request-local provenance."""

from dataclasses import dataclass

from app.domain.value_objects.evidence import Evidence


@dataclass(frozen=True)
class RetrievalBatch:
    request_id: str
    pipeline_variant: str
    retriever_version: str
    index_version: str
    embedding_model_version: str
    candidates: tuple[Evidence, ...]
