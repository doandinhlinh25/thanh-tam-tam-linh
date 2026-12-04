"""Strictly validate canonical Retrieval envelopes and preserve candidate order."""

import math
from typing import Any

from app.ai.retrieval.result import RetrievalBatch
from app.ai.retrieval.schemas import RetrievalEnvelope
from app.domain.value_objects.evidence import Evidence
from app.integrations.retrieval_service.exceptions import (
    RetrievalInvalidResponseException,
)


class RetrievalMapper:
    @staticmethod
    def to_batch(
        payload: Any,
        *,
        expected_request_id: str,
        expected_final_k: int | None = None,
    ) -> RetrievalBatch:
        try:
            envelope = RetrievalEnvelope.model_validate(payload)
            data = envelope.data
            if data.request_id != expected_request_id:
                raise ValueError("correlation mismatch")
            if expected_final_k is not None and len(data.candidates) > expected_final_k:
                raise ValueError("candidate count exceeds requested final_k")
            ids: set[str] = set()
            candidates: list[Evidence] = []
            for item in data.candidates:
                if item.evidence_id in ids or item.page_to < item.page_from:
                    raise ValueError("candidate identity/order invalid")
                if not math.isfinite(item.retrieval_score):
                    raise ValueError("candidate score invalid")
                ids.add(item.evidence_id)
                candidates.append(
                    Evidence(
                        evidence_id=item.evidence_id,
                        chunk_id=item.chunk_id,
                        document_id=item.document_id,
                        document_version=item.document_version,
                        document_name=item.document_name,
                        page_from=item.page_from,
                        page_to=item.page_to,
                        text=item.text,
                        retrieval_score=item.retrieval_score,
                        rank=item.rank,
                    )
                )
            return RetrievalBatch(
                request_id=data.request_id,
                pipeline_variant=data.pipeline_variant,
                retriever_version=data.retriever_version,
                index_version=data.index_version,
                embedding_model_version=data.embedding_model_version,
                candidates=tuple(candidates),
            )
        except Exception as exc:
            if isinstance(exc, RetrievalInvalidResponseException):
                raise
            raise RetrievalInvalidResponseException(
                "Retrieval returned an invalid response."
            ) from None

    @staticmethod
    def to_domain(payload: Any) -> list[Evidence]:
        """Compatibility name that still requires canonical response semantics."""
        return list(
            RetrievalMapper.to_batch(
                payload, expected_request_id=payload["data"]["request_id"]
            ).candidates
        )
