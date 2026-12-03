from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from evaluation.dataset.models import AuthorizationCase, CorpusRecord, QueryRecord

OutcomeStatus = Literal["SUCCESS", "ACCESS_DENIED", "TECHNICAL_FAILURE", "INVALID_RESULT"]
SuiteName = Literal["quality", "authorization", "combined", "diagnostic"]


@dataclass(frozen=True, slots=True)
class EvaluationCase:
    case_id: str
    query_id: str
    suite: str
    category: str
    answerability: str
    expected_outcome: str
    known_corpus_ids: tuple[str, ...]
    eligible_corpus_ids: tuple[str, ...]
    forbidden_corpus_ids: tuple[str, ...]
    eligibility_complete: bool
    query: QueryRecord | None = None
    authorization_case: AuthorizationCase | None = None
    diagnostic_expectation: str | None = None
    diagnostic_candidate_ids: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class CandidateOutcome:
    status: OutcomeStatus
    provider_observation_available: bool
    observed_candidate_ids: tuple[object, ...] | None
    final_observation_available: bool
    observed_final_ids: tuple[object, ...] | None
    failure_code: str | None = None
    failure_stage: str | None = None


@dataclass(frozen=True, slots=True)
class CandidateObservation:
    candidate_ids: tuple[object, ...]
    valid: bool
    trusted_ids: tuple[str, ...] | None
    issues: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class SecurityStageObservation:
    available: bool
    total_occurrences: int
    eligible_occurrences: int
    forbidden_occurrences: int
    unknown_corpus_occurrences: int
    unknown_eligibility_occurrences: int
    duplicate_occurrences: int
    violating_case: bool


@dataclass(frozen=True, slots=True)
class CaseResult:
    case: EvaluationCase
    outcome: CandidateOutcome
    expected_outcome_match: bool | None
    candidate_observation: CandidateObservation | None
    final_observation: CandidateObservation | None
    candidate_metrics: object | None
    final_metrics: object | None
    quality_metric_availability: dict[str, dict[str, str]]
    penalty_eligibility: dict[str, bool]
    provider_security: SecurityStageObservation
    final_security: SecurityStageObservation
    judgment_diagnostics: dict[str, int | float | None]
    diagnostic_expectation_met: bool | None


@dataclass(frozen=True, slots=True)
class RunResult:
    config: object
    dataset_summary: object
    cases: tuple[EvaluationCase, ...]
    results: tuple[CaseResult, ...]
    experiment_fingerprint: str
    source_fingerprint: str
    run_id: str
    started_at: str
    finished_at: str
    elapsed_ms: float
    run_execution_status: str
    evaluation_acceptance_status: str


@dataclass(frozen=True, slots=True)
class PlannedDataset:
    queries_by_id: dict[str, QueryRecord]
    corpus_by_id: dict[str, CorpusRecord]
    qrels_by_query: dict[str, dict[str, int]]
    canonical_cases_by_query: dict[str, AuthorizationCase]
    authorization_cases_by_id: dict[str, AuthorizationCase]
