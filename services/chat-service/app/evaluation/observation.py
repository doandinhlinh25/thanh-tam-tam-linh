"""Observation record produced by the runner and consumed by the metrics."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any

ANSWERED = "answered"
REFUSED = "insufficient_evidence"
TECHNICAL_ERROR = "technical_error"
DECIDED = (ANSWERED, REFUSED)


@dataclass
class Observation:
    case_id: str
    kind: str
    split: str
    category: str
    variant: str
    expected_outcome: str
    actual_outcome: str
    error_code: str | None = None
    expected_error: str | None = None
    llm_called: bool = False
    answer: str = ""
    # Per citation: {"evidence_id", "corpus_id", "in_pool", "supporting"}
    citations: list[dict[str, Any]] = field(default_factory=list)
    forbidden_hit: bool = False
    # True/False when the case has supporting chunks; None when it has none.
    # Separates retrieval-caused misses from generation-caused ones.
    support_in_context: bool | None = None
    known_defect: str | None = None
    # First characters of the raw model output (synthetic data only), kept so
    # a technical error such as LLM_INVALID_RESPONSE can be explained.
    llm_output_excerpt: str | None = None
    total_ms: float = 0.0
    retrieval_ms: float = 0.0
    llm_ms: float = 0.0
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    model: str | None = None

    @property
    def outcome_matches(self) -> bool:
        if self.expected_outcome != self.actual_outcome:
            return False
        if self.actual_outcome == TECHNICAL_ERROR:
            return self.error_code == self.expected_error
        return True

    def to_dict(self) -> dict[str, Any]:
        data = asdict(self)
        data["outcome_matches"] = self.outcome_matches
        return data

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> Observation:
        fields = {name for name in cls.__dataclass_fields__}
        return cls(**{key: value for key, value in data.items() if key in fields})
