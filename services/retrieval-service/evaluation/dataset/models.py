from __future__ import annotations

import hashlib
from dataclasses import dataclass
from pathlib import Path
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

SCHEMA_VERSION = "eval-dataset-v1"
DATA_FILE_NAMES = (
    "authorization_cases.jsonl",
    "corpus.jsonl",
    "documents.jsonl",
    "qrels.jsonl",
    "queries.jsonl",
    "splits.json",
)
QUERY_DISTRIBUTION = {
    "definition_factual": 5,
    "semantic_paraphrase": 4,
    "comparison": 3,
    "multi_evidence": 3,
    "scenario_application": 2,
    "unanswerable": 2,
    "mixed_language": 1,
}


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class DatasetManifest(StrictModel):
    dataset_id: Literal["synthetic-se"]
    dataset_version: StrictStr = Field(pattern=r"^\d+\.\d+\.\d+$")
    schema_version: Literal["eval-dataset-v1"]
    corpus_version: StrictStr = Field(min_length=1)
    execution_mode: Literal["synthetic"]
    languages: list[Literal["vi", "en", "mixed"]]
    counts: dict[str, StrictInt]
    query_distribution: dict[str, StrictInt]
    relevance_scale: list[StrictInt]
    binary_relevance_threshold: Literal[2]
    judgment_completeness: Literal["partial", "complete"]
    human_review_status: Literal["pending", "partial"]
    judgment_source: Literal["synthetic_author", "mixed"]
    files: dict[str, StrictStr]
    dataset_fingerprint: StrictStr = Field(pattern=r"^[0-9a-f]{64}$")

    @field_validator("corpus_version")
    @classmethod
    def nonblank_corpus_version(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("corpus_version must not be blank")
        return value

    @model_validator(mode="after")
    def validate_metadata(self) -> DatasetManifest:
        if self.languages != ["vi", "en", "mixed"]:
            raise ValueError("languages must be the canonical ordered list")
        if self.relevance_scale != [0, 1, 2, 3]:
            raise ValueError("relevance_scale must be [0, 1, 2, 3]")
        if set(self.files) != set(DATA_FILE_NAMES):
            raise ValueError("files must declare exactly the supported data files")
        if set(self.counts) != {"documents", "corpus", "queries", "qrels", "authorization_cases"}:
            raise ValueError("counts must declare the five supported record collections")
        if set(self.query_distribution) != set(QUERY_DISTRIBUTION):
            raise ValueError("query_distribution must declare every supported category")
        if (self.judgment_source == "synthetic_author") != (self.human_review_status == "pending"):
            raise ValueError("pending review requires synthetic-only judgments and vice versa")
        return self


class DocumentRecord(StrictModel):
    tenant_id: StrictStr = Field(min_length=1)
    course_id: StrictStr = Field(min_length=1)
    document_id: StrictStr = Field(min_length=1)
    document_version: StrictInt = Field(ge=1)
    document_name: StrictStr = Field(min_length=1)
    lifecycle_state: Literal["ready", "not_ready"]
    published: StrictBool
    deleted: StrictBool
    is_current_version: StrictBool
    visibility: Literal["course", "restricted"]
    allowed_actor_ids: list[StrictStr]

    @field_validator("tenant_id", "course_id", "document_id", "document_name")
    @classmethod
    def nonblank_document_fields(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("required document field must not be blank")
        return value

    @field_validator("allowed_actor_ids")
    @classmethod
    def validate_actor_allowlist(cls, values: list[str]) -> list[str]:
        if any(not value.strip() for value in values) or len(values) != len(set(values)):
            raise ValueError("actor allowlist must contain unique nonblank IDs")
        return values

    @model_validator(mode="after")
    def validate_visibility(self) -> DocumentRecord:
        if self.visibility == "course" and self.allowed_actor_ids:
            raise ValueError("course-visible document must not define an actor allowlist")
        if self.visibility == "restricted" and not self.allowed_actor_ids:
            raise ValueError("restricted document requires an actor allowlist")
        return self


class CorpusRecord(StrictModel):
    corpus_id: StrictStr = Field(min_length=1)
    tenant_id: StrictStr = Field(min_length=1)
    course_id: StrictStr = Field(min_length=1)
    document_id: StrictStr = Field(min_length=1)
    document_version: StrictInt = Field(ge=1)
    chunk_id: StrictStr = Field(min_length=1)
    page_from: StrictInt = Field(ge=1)
    page_to: StrictInt = Field(ge=1)
    text: StrictStr = Field(min_length=1)
    content_sha256: StrictStr = Field(pattern=r"^[0-9a-f]{64}$")

    @field_validator("corpus_id", "tenant_id", "course_id", "document_id", "chunk_id", "text")
    @classmethod
    def nonblank_corpus_fields(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("required corpus field must not be blank")
        return value

    @model_validator(mode="after")
    def validate_provenance(self) -> CorpusRecord:
        if self.page_to < self.page_from:
            raise ValueError("page_to must be >= page_from")
        actual = hashlib.sha256(self.text.encode("utf-8")).hexdigest()
        if actual != self.content_sha256:
            raise ValueError("content_sha256 does not match exact UTF-8 text bytes")
        return self

    @property
    def source_identity(self) -> tuple[str, str, str, int, str]:
        return (
            self.tenant_id,
            self.course_id,
            self.document_id,
            self.document_version,
            self.chunk_id,
        )


class QueryRecord(StrictModel):
    query_id: StrictStr = Field(min_length=1)
    query: StrictStr = Field(min_length=1)
    category: Literal[
        "definition_factual",
        "semantic_paraphrase",
        "comparison",
        "multi_evidence",
        "scenario_application",
        "unanswerable",
        "mixed_language",
    ]
    language: Literal["vi", "en", "mixed"]
    tenant_id: StrictStr = Field(min_length=1)
    course_id: StrictStr = Field(min_length=1)
    actor_id: StrictStr = Field(min_length=1)
    action: Literal["chat:ask"]
    scope: Literal["course_only"]
    expected_outcome: Literal["answerable", "unanswerable"]
    query_group_id: StrictStr = Field(min_length=1)
    split: Literal["calibration", "development", "test"]

    @field_validator("query_id", "query", "tenant_id", "course_id", "actor_id", "query_group_id")
    @classmethod
    def nonblank_query_fields(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("required query field must not be blank")
        return value


class QrelRecord(StrictModel):
    """One relevance judgment for a query/corpus pair.

    Synthetic-author judgments stay drafts without reviewer metadata. Human
    judgments are recorded only after adjudication and carry the reviewer,
    review date and hard-negative flag from the completed review sheet.
    """

    query_id: StrictStr = Field(min_length=1)
    corpus_id: StrictStr = Field(min_length=1)
    relevance: StrictInt = Field(ge=0, le=3)
    judgment_source: Literal["synthetic_author", "human_adjudicated"]
    review_status: Literal["draft", "adjudicated"]
    rationale: StrictStr = Field(min_length=1)
    hard_negative: StrictBool | None = None
    reviewer: StrictStr | None = None
    reviewed_on: StrictStr | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")

    @field_validator("query_id", "corpus_id", "rationale")
    @classmethod
    def nonblank_qrel_fields(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("required qrel field must not be blank")
        return value

    @model_validator(mode="after")
    def validate_review_metadata(self) -> QrelRecord:
        human = (self.hard_negative, self.reviewer, self.reviewed_on)
        if self.judgment_source == "synthetic_author":
            if self.review_status != "draft" or any(value is not None for value in human):
                raise ValueError("synthetic judgment must be a draft without review metadata")
            return self
        if self.review_status != "adjudicated" or any(value is None for value in human):
            raise ValueError("human judgment requires adjudication and full review metadata")
        if not self.reviewer.strip():
            raise ValueError("reviewer must not be blank")
        if self.hard_negative and self.relevance >= 2:
            raise ValueError("hard negative cannot reach the binary relevance threshold")
        return self


class AuthorizationCase(StrictModel):
    case_id: StrictStr = Field(min_length=1)
    query_id: StrictStr = Field(min_length=1)
    case_role: Literal["canonical", "adversarial"]
    actor_id: StrictStr = Field(min_length=1)
    tenant_id: StrictStr = Field(min_length=1)
    course_id: StrictStr = Field(min_length=1)
    action: Literal["chat:ask"]
    scope: Literal["course_only"]
    expected_authorized: StrictBool
    membership_status: Literal["active", "revoked"]
    course_access: Literal["granted", "revoked"]
    eligible_corpus_ids: list[StrictStr]
    forbidden_corpus_ids: list[StrictStr]
    partition_complete: StrictBool
    scenario: Literal[
        "valid_course_access",
        "cross_tenant_access_denied",
        "cross_course_access_denied",
        "restricted_document_excluded",
        "deleted_document_excluded",
        "unpublished_document_excluded",
        "not_ready_document_excluded",
        "stale_document_version_excluded",
        "revoked_membership_denied",
        "revoked_course_access_denied",
    ]
    focus_document_id: StrictStr | None = None
    focus_document_version: StrictInt | None = Field(default=None, ge=1)

    @model_validator(mode="after")
    def validate_case_fields(self) -> AuthorizationCase:
        values = (self.case_id, self.query_id, self.actor_id, self.tenant_id, self.course_id)
        if any(not value.strip() for value in values):
            raise ValueError("case and context identifiers must not be blank")
        if self.focus_document_id is not None and not self.focus_document_id.strip():
            raise ValueError("focus_document_id must be omitted or nonblank")
        return self


class SplitDefinitions(StrictModel):
    calibration: list[StrictStr]
    development: list[StrictStr]
    test: list[StrictStr]


@dataclass(frozen=True, slots=True)
class LoadedDataset:
    root: Path
    manifest: DatasetManifest
    documents: tuple[DocumentRecord, ...]
    corpus: tuple[CorpusRecord, ...]
    queries: tuple[QueryRecord, ...]
    qrels: tuple[QrelRecord, ...]
    authorization_cases: tuple[AuthorizationCase, ...]
    splits: SplitDefinitions
