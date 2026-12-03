from dataclasses import dataclass
from math import isfinite
from typing import Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StrictInt,
    StrictStr,
    field_validator,
    model_validator,
)

from app.core.config import get_settings


class ProviderWireModel(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=False)


class DocumentSearchInput(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    request_id: StrictStr = Field(min_length=1)
    query: StrictStr = Field(min_length=1)
    candidate_k: StrictInt = Field(ge=1, le=100)
    expected_index_version: StrictStr | None = Field(default=None, min_length=1)

    @field_validator("request_id", "query", "expected_index_version")
    @classmethod
    def reject_blank_strings(cls, value: str | None) -> str | None:
        if value is not None and not value.strip():
            raise ValueError("must not be empty or whitespace-only")
        return value

    @field_validator("query")
    @classmethod
    def enforce_configured_query_limit(cls, value: str) -> str:
        if len(value) > get_settings().retrieval_max_query_length:
            raise ValueError("query exceeds configured maximum length")
        return value

    @model_validator(mode="after")
    def enforce_configured_candidate_limit(self) -> "DocumentSearchInput":
        if self.candidate_k > get_settings().retrieval_max_k:
            raise ValueError("candidate_k exceeds configured maximum")
        return self


class DocumentSearchRequest(ProviderWireModel):
    request_id: StrictStr = Field(alias="requestId", min_length=1)
    scope: Literal["course_only"]
    tenant_id: StrictStr = Field(alias="tenantId", min_length=1)
    course_id: StrictStr = Field(alias="courseId", min_length=1)
    actor_user_id: StrictStr = Field(alias="actorUserId", min_length=1)
    action: Literal["chat:ask"]
    query: StrictStr = Field(min_length=1)
    candidate_k: StrictInt = Field(alias="candidateK", ge=1, le=100)
    expected_index_version: StrictStr | None = Field(
        default=None,
        alias="expectedIndexVersion",
        min_length=1,
    )

    @field_validator(
        "request_id",
        "tenant_id",
        "course_id",
        "actor_user_id",
        "query",
        "expected_index_version",
    )
    @classmethod
    def reject_blank_strings(cls, value: str | None) -> str | None:
        if value is not None and not value.strip():
            raise ValueError("must not be empty or whitespace-only")
        return value


class DocumentProviderCandidate(ProviderWireModel):
    tenant_id: StrictStr = Field(alias="tenantId", min_length=1)
    course_id: StrictStr = Field(alias="courseId", min_length=1)
    chunk_id: StrictStr = Field(alias="chunkId", min_length=1)
    document_id: StrictStr = Field(alias="documentId", min_length=1)
    document_version: StrictInt = Field(alias="documentVersion", ge=1)
    document_name: StrictStr = Field(alias="documentName", min_length=1)
    page_from: StrictInt = Field(alias="pageFrom", ge=1)
    page_to: StrictInt = Field(alias="pageTo", ge=1)
    text: StrictStr = Field(min_length=1)
    retrieval_score: float = Field(alias="retrievalScore", allow_inf_nan=False)
    rank: StrictInt = Field(ge=1)

    @field_validator(
        "tenant_id",
        "course_id",
        "chunk_id",
        "document_id",
        "document_name",
        "text",
    )
    @classmethod
    def reject_blank_provenance(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("must not be empty or whitespace-only")
        return value

    @field_validator("retrieval_score", mode="before")
    @classmethod
    def reject_non_numeric_scores(cls, value: object) -> float:
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            raise ValueError("retrievalScore must be a finite number")
        try:
            numeric_value = float(value)
        except (OverflowError, ValueError):
            raise ValueError("retrievalScore must be a finite number") from None
        if not isfinite(numeric_value):
            raise ValueError("retrievalScore must be a finite number")
        return numeric_value

    @model_validator(mode="after")
    def validate_page_range(self) -> "DocumentProviderCandidate":
        if self.page_to < self.page_from:
            raise ValueError("pageTo must be greater than or equal to pageFrom")
        return self


class DocumentSearchData(ProviderWireModel):
    request_id: StrictStr = Field(alias="requestId", min_length=1)
    index_version: StrictStr = Field(alias="indexVersion", min_length=1)
    embedding_model_version: StrictStr = Field(alias="embeddingModelVersion", min_length=1)
    candidates: list[DocumentProviderCandidate]

    @field_validator("request_id", "index_version", "embedding_model_version")
    @classmethod
    def reject_blank_versions(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("must not be empty or whitespace-only")
        return value


class DocumentSearchSuccessEnvelope(ProviderWireModel):
    successful: Literal[True]
    data: DocumentSearchData
    error: None


class DocumentProviderError(ProviderWireModel):
    error_code: StrictStr = Field(alias="errorCode", min_length=1)
    error_message: StrictStr = Field(alias="errorMessage", min_length=1)
    field_errors: dict[StrictStr, StrictStr] = Field(alias="fieldErrors")


class DocumentProviderFailureEnvelope(ProviderWireModel):
    successful: Literal[False]
    data: None
    error: DocumentProviderError


@dataclass(frozen=True, slots=True)
class DocumentCandidateResult:
    tenant_id: str
    course_id: str
    chunk_id: str
    document_id: str
    document_version: int
    document_name: str
    page_from: int
    page_to: int
    text: str
    retrieval_score: float
    rank: int


@dataclass(frozen=True, slots=True)
class DocumentSearchResult:
    request_id: str
    index_version: str
    embedding_model_version: str
    candidates: tuple[DocumentCandidateResult, ...]
