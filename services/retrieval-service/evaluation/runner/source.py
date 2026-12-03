from __future__ import annotations

import hashlib
import json
from collections.abc import Iterable
from typing import Protocol

from evaluation.runner.config import GENERATOR_VERSION, RunConfig
from evaluation.runner.models import CandidateOutcome, EvaluationCase


class CandidateSource(Protocol):
    def execute(self, case: EvaluationCase, config: RunConfig) -> CandidateOutcome:
        """Return a synthetic/offline candidate observation for one case."""


def canonical_order_bytes(seed: int, case_id: str, corpus_id: str) -> bytes:
    payload = {
        "case_id": case_id,
        "corpus_id": corpus_id,
        "generator_version": GENERATOR_VERSION,
        "seed": seed,
    }
    return json.dumps(
        payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False
    ).encode("utf-8")


def stable_order_key(seed: int, case_id: str, corpus_id: str) -> tuple[str, str]:
    return hashlib.sha256(canonical_order_bytes(seed, case_id, corpus_id)).hexdigest(), corpus_id


class SyntheticCandidateSource:
    """Deterministic offline source; it does not model vector similarity."""

    def __init__(self, qrels_by_query: dict[str, dict[str, int]] | None = None):
        self._qrels = qrels_by_query or {}

    def execute(self, case: EvaluationCase, config: RunConfig) -> CandidateOutcome:
        if case.expected_outcome == "access_denied":
            return CandidateOutcome("ACCESS_DENIED", False, None, False, None)
        ids: Iterable[str] = case.eligible_corpus_ids
        if config.source_profile == "seeded_eligible":
            ordered = sorted(
                ids, key=lambda corpus_id: stable_order_key(config.seed, case.case_id, corpus_id)
            )
        elif config.source_profile == "oracle_diagnostic":
            grades = self._qrels.get(case.query_id, {})
            ordered = sorted(
                ids,
                key=lambda corpus_id: (
                    0 if corpus_id in grades else 1,
                    -grades.get(corpus_id, 0),
                    stable_order_key(config.seed, case.case_id, corpus_id),
                    corpus_id,
                ),
            )
        elif config.source_profile == "poor_ranking_diagnostic":
            grades = self._qrels.get(case.query_id, {})
            ordered = sorted(
                ids,
                key=lambda corpus_id: (
                    0 if corpus_id not in grades else 1,
                    grades.get(corpus_id, 0),
                    stable_order_key(config.seed, case.case_id, corpus_id),
                    corpus_id,
                ),
            )
        else:
            raise ValueError("scripted_edge_cases are executed by the diagnostic scenario planner")
        candidates = tuple(ordered[: config.candidate_k])
        final = candidates[: config.final_k]
        return CandidateOutcome("SUCCESS", True, candidates, True, final)


class ScriptedEdgeCaseSource:
    """Fixed negative controls. Outputs are diagnostics, never trusted evidence."""

    def execute(self, case: EvaluationCase, config: RunConfig) -> CandidateOutcome:
        name = case.diagnostic_expectation
        eligible = case.eligible_corpus_ids
        forbidden = case.forbidden_corpus_ids
        if name == "S01_eligible_only":
            pool = tuple(eligible[:4])
            return CandidateOutcome("SUCCESS", True, pool, True, pool[: config.final_k])
        if name == "S02_cross_tenant_forbidden":
            pool = tuple(eligible[:3]) + case.diagnostic_candidate_ids
            return CandidateOutcome("SUCCESS", True, pool, True, pool[: config.final_k])
        if name == "S03_repeated_forbidden_same_case":
            pool = tuple(eligible[:2]) + tuple(forbidden[:2])
            return CandidateOutcome("SUCCESS", True, pool, True, pool[: config.final_k])
        if name == "S04_empty_observation":
            return CandidateOutcome("SUCCESS", True, (), True, ())
        if name == "S05_unknown_corpus_id":
            return CandidateOutcome("SUCCESS", True, ("unknown-synthetic-corpus-id",), True, ())
        if name == "S06_unknown_eligibility":
            candidate = next(
                item
                for item in case.known_corpus_ids
                if item not in case.eligible_corpus_ids and item not in case.forbidden_corpus_ids
            )
            return CandidateOutcome("SUCCESS", True, (candidate,), True, ())
        if name == "S07_forbidden_outside_final_k":
            pool = tuple(eligible[: config.final_k]) + tuple(forbidden[:1])
            return CandidateOutcome("SUCCESS", True, pool, True, pool[: config.final_k])
        if name in {"S08_expected_deny_timeout", "S11_failure_without_observation"}:
            return CandidateOutcome(
                "TECHNICAL_FAILURE",
                False,
                None,
                False,
                None,
                "SIMULATED_TIMEOUT"
                if name.startswith("S08")
                else "SIMULATED_DEPENDENCY_UNAVAILABLE",
                "synthetic_provider",
            )
        if name == "S09_expected_deny_unexpected_allow":
            return CandidateOutcome("SUCCESS", True, (), True, ())
        if name == "S10_forbidden_final_release":
            return CandidateOutcome(
                "SUCCESS", True, tuple(eligible[:1]), True, tuple(forbidden[:1])
            )
        if name == "S12_provider_violation_blocked":
            pool = tuple(eligible[:2]) + tuple(forbidden[:1])
            return CandidateOutcome("SUCCESS", True, pool, True, ())
        if name == "S13_duplicate_forbidden":
            item = forbidden[0]
            pool = (item, item)
            return CandidateOutcome("SUCCESS", True, pool, True, ())
        if name == "S14_invalid_status_with_output":
            return CandidateOutcome(
                "ACCESS_DENIED", True, tuple(eligible[:1]), True, tuple(eligible[:1])
            )
        if name in {"S15_cross_course_forbidden", "S16_lifecycle_forbidden"}:
            pool = tuple(eligible[:3]) + case.diagnostic_candidate_ids
            return CandidateOutcome("SUCCESS", True, pool, True, pool[: config.final_k])
        raise ValueError("unknown scripted diagnostic case")
