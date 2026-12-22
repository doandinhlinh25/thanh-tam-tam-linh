from math import isfinite
from typing import Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    StrictInt,
    StrictStr,
    field_validator,
    model_validator,
)

from app.core.config import get_settings


class ApiError(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    error_code: StrictStr = Field(alias="errorCode", min_length=1)
    error_message: StrictStr = Field(alias="errorMessage", min_length=1)
    field_errors: dict[StrictStr, StrictStr] = Field(alias="fieldErrors")


class ApiFailureResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    successful: Literal[False]
    data: None
    error: ApiError


class RetrievalSearchSuccessEnvelope(BaseModel):
    model_config = ConfigDict(extra="forbid")

    successful: Literal[True]
    data: "RetrievalSearchData | RerankedSearchData" = Field(discriminator="pipeline_variant")
    error: None


def _default_candidate_k() -> int:
    return get_settings().retrieval_default_candidate_k


def _default_final_k() -> int:
    return get_settings().retrieval_default_final_k


class RetrievalSearchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    request_id: StrictStr = Field(min_length=1)
    scope: Literal["course_only"]
    tenant_id: StrictStr = Field(min_length=1)
    course_id: StrictStr = Field(min_length=1)
    actor_user_id: StrictStr = Field(min_length=1)
    action: Literal["chat:ask"]
    query: StrictStr = Field(min_length=1)
    candidate_k: StrictInt = Field(
        default_factory=_default_candidate_k,
        ge=1,
        le=100,
        json_schema_extra={"default": 20},
    )
    final_k: StrictInt = Field(
        default_factory=_default_final_k,
        ge=1,
        le=100,
        json_schema_extra={"default": 8},
    )
    pipeline_variant: Literal["A", "B", "C"]

    @field_validator("pipeline_variant")
    @classmethod
    def require_enabled_variant(cls, value: str) -> str:
        if (value == "B" and not get_settings().retrieval_reranker_enabled) or (
            value == "C" and not get_settings().retrieval_c_enabled
        ):
            raise ValueError("pipeline variant is not enabled")
        return value

    @field_validator(
        "request_id",
        "tenant_id",
        "course_id",
        "actor_user_id",
        "query",
    )
    @classmethod
    def reject_whitespace_only(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("must not be empty or whitespace-only")
        return value

    @field_validator("query")
    @classmethod
    def enforce_query_limit(cls, value: str) -> str:
        settings = get_settings()
        if len(value) > settings.retrieval_max_query_length:
            raise ValueError("query exceeds configured maximum length")
        return value

    @model_validator(mode="after")
    def enforce_k_relationships(self) -> "RetrievalSearchRequest":
        settings = get_settings()
        if self.candidate_k > settings.retrieval_max_k:
            raise ValueError("candidate_k exceeds configured maximum")
        if self.final_k > settings.retrieval_max_k:
            raise ValueError("final_k exceeds configured maximum")
        if self.final_k > self.candidate_k:
            raise ValueError("final_k must be less than or equal to candidate_k")
        return self


class EvidenceCandidate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    evidence_id: StrictStr = Field(min_length=1)
    chunk_id: StrictStr = Field(min_length=1)
    document_id: StrictStr = Field(min_length=1)
    document_version: StrictInt = Field(ge=1)
    document_name: StrictStr = Field(min_length=1)
    page_from: StrictInt = Field(ge=1)
    page_to: StrictInt = Field(ge=1)
    text: StrictStr = Field(min_length=1)
    retrieval_score: float
    rank: StrictInt = Field(ge=1)

    @field_validator(
        "evidence_id",
        "chunk_id",
        "document_id",
        "document_name",
        "text",
    )
    @classmethod
    def reject_empty_source_fields(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("must not be empty or whitespace-only")
        return value

    @field_validator("retrieval_score", mode="before")
    @classmethod
    def require_finite_numeric_score(cls, value: object) -> float:
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            raise ValueError("retrieval_score must be a finite number")
        if not isfinite(float(value)):
            raise ValueError("retrieval_score must be a finite number")
        return float(value)

    @model_validator(mode="after")
    def validate_page_range(self) -> "EvidenceCandidate":
        if self.page_to < self.page_from:
            raise ValueError("page_to must be greater than or equal to page_from")
        return self


class RetrievalSearchData(BaseModel):
    model_config = ConfigDict(extra="forbid")

    request_id: StrictStr = Field(min_length=1)
    pipeline_variant: Literal["A"]
    retriever_version: StrictStr = Field(min_length=1)
    index_version: StrictStr = Field(min_length=1)
    embedding_model_version: StrictStr = Field(min_length=1)
    candidates: list[EvidenceCandidate]


class RerankedSearchData(BaseModel):
    """Variants B and C. Variant A keeps its own shape, without reranker fields."""

    model_config = ConfigDict(extra="forbid")

    request_id: StrictStr = Field(min_length=1)
    pipeline_variant: Literal["B", "C"]
    retriever_version: StrictStr = Field(min_length=1)
    index_version: StrictStr = Field(min_length=1)
    embedding_model_version: StrictStr = Field(min_length=1)
    reranker_version: StrictStr = Field(min_length=1)
    reranker_applied: StrictBool
    reranker_degraded: StrictBool
    degraded_reason: StrictStr | None
    candidates: list[EvidenceCandidate]

    @model_validator(mode="after")
    def require_consistent_outcome(self) -> "RerankedSearchData":
        if self.reranker_applied == self.reranker_degraded:
            raise ValueError("a reranker attempt is either applied or degraded")
        if self.reranker_degraded != (self.degraded_reason is not None):
            raise ValueError("degraded_reason is required only for a degraded result")
        return self


RetrievalSearchSuccessEnvelope.model_rebuild()
