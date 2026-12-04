"""Strict snake_case DTOs for the pinned Retrieval OpenAPI."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class SearchRequest(StrictModel):
    request_id: str = Field(min_length=1)
    scope: Literal["course_only"]
    tenant_id: str = Field(min_length=1)
    course_id: str = Field(min_length=1)
    actor_user_id: str = Field(min_length=1)
    action: Literal["chat:ask"]
    query: str = Field(min_length=1, max_length=4000)
    candidate_k: int = Field(default=20, ge=1, le=100)
    final_k: int = Field(default=8, ge=1, le=100)
    pipeline_variant: Literal["A"]

    @field_validator("candidate_k", "final_k", mode="before")
    @classmethod
    def reject_bool(cls, value):
        if isinstance(value, bool):
            raise ValueError("must be an integer")  # noqa: TRY004 - Pydantic validation error.
        return value

    @field_validator("query")
    @classmethod
    def reject_blank_query(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("query must not be blank")
        return value

    @model_validator(mode="after")
    def validate_final_k(self):
        if self.final_k > self.candidate_k:
            raise ValueError("final_k cannot exceed candidate_k")
        return self

    def to_payload(self) -> dict[str, object]:
        if self.final_k > self.candidate_k:
            raise ValueError("final_k cannot exceed candidate_k")
        # The server fixes the policy regardless of caller-supplied top_k values.
        return {
            **self.model_dump(),
            "candidate_k": 20,
            "final_k": 8,
            "pipeline_variant": "A",
            "scope": "course_only",
            "action": "chat:ask",
        }


class Candidate(StrictModel):
    evidence_id: str = Field(min_length=1)
    chunk_id: str = Field(min_length=1)
    document_id: str = Field(min_length=1)
    document_version: int = Field(ge=1)
    document_name: str = Field(min_length=1)
    page_from: int = Field(ge=1)
    page_to: int = Field(ge=1)
    text: str = Field(min_length=1)
    retrieval_score: float
    rank: int = Field(ge=1)

    @field_validator("document_version", "page_from", "page_to", "rank", mode="before")
    @classmethod
    def reject_bool(cls, value):
        if isinstance(value, bool):
            raise ValueError("must be an integer")  # noqa: TRY004 - Pydantic validation error.
        return value


class BatchData(StrictModel):
    request_id: str = Field(min_length=1)
    pipeline_variant: Literal["A"]
    retriever_version: str = Field(min_length=1)
    index_version: str = Field(min_length=1)
    embedding_model_version: str = Field(min_length=1)
    candidates: list[Candidate]


class RetrievalEnvelope(StrictModel):
    successful: Literal[True]
    data: BatchData
    error: None
