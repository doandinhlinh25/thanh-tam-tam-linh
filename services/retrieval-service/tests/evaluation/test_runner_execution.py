from __future__ import annotations

from pathlib import Path

import pytest

from evaluation.dataset.loader import load_dataset
from evaluation.runner.config import RunConfig
from evaluation.runner.executor import EXPECTED_DATASET_FINGERPRINT, run_evaluation
from evaluation.runner.models import CandidateOutcome

DATASET = Path(__file__).parents[2] / "evaluation" / "datasets" / "synthetic-se-v0.1"


def test_quality_suite_runs_each_dataset_query_once_through_metrics_engine():
    run = run_evaluation(DATASET, RunConfig(suite="quality"))
    assert run.run_execution_status == "complete"
    assert len(run.results) == len(run.cases) == 20
    assert {result.case.query_id for result in run.results} == {f"q-{n:03d}" for n in range(1, 21)}
    assert sum(result.case.answerability == "answerable" for result in run.results) == 18
    assert sum(result.case.answerability == "unanswerable" for result in run.results) == 2
    assert all(result.outcome.status == "SUCCESS" for result in run.results)
    assert all(result.candidate_metrics is not None for result in run.results)
    assert all(result.final_metrics is not None for result in run.results)
    assert all(
        result.final_observation.trusted_ids == result.candidate_observation.trusted_ids[:8]
        for result in run.results
    )
    assert all(
        result.candidate_metrics.diagnostics.eligible_corpus_count == 10 for result in run.results
    )


def test_g06_unanswerable_zero_ideal_gain_keeps_engine_undefined_reason():
    run = run_evaluation(DATASET, RunConfig(suite="quality"))
    unanswerable = [item for item in run.results if item.case.answerability == "unanswerable"]
    assert len(unanswerable) == 2
    assert all(item.final_metrics.ndcg_at_k.status == "undefined" for item in unanswerable)
    assert all(item.final_metrics.ndcg_at_k.reason == "zero_ideal_dcg" for item in unanswerable)


def test_g08_unjudged_returns_are_preserved_in_metric_diagnostics():
    run = run_evaluation(DATASET, RunConfig(suite="quality"))
    unjudged = [
        item
        for item in run.results
        if item.candidate_metrics.diagnostics.unjudged_returned_count > 0
    ]
    assert unjudged
    for item in unjudged:
        assert (
            item.judgment_diagnostics["unjudged_returned_count"]
            == item.candidate_metrics.diagnostics.unjudged_returned_count
        )


def test_repeated_runs_have_stable_experiment_outputs_but_distinct_run_ids():
    config = RunConfig(suite="quality", candidate_k=10, final_k=5)
    first = run_evaluation(DATASET, config)
    second = run_evaluation(DATASET, config)
    assert first.experiment_fingerprint == second.experiment_fingerprint
    assert first.run_id != second.run_id
    assert [item.candidate_observation.trusted_ids for item in first.results] == [
        item.candidate_observation.trusted_ids for item in second.results
    ]
    assert [item.final_metrics for item in first.results] == [
        item.final_metrics for item in second.results
    ]


def test_changing_final_k_does_not_change_candidate_ordering():
    first = run_evaluation(DATASET, RunConfig(suite="quality", candidate_k=20, final_k=5))
    second = run_evaluation(DATASET, RunConfig(suite="quality", candidate_k=20, final_k=10))
    assert [item.candidate_observation.trusted_ids for item in first.results] == [
        item.candidate_observation.trusted_ids for item in second.results
    ]


def test_authorization_suite_accounts_for_all_frozen_cases_without_acl_claim():
    run = run_evaluation(DATASET, RunConfig(suite="authorization"))
    assert len(run.results) == 29
    assert sum(result.case.expected_outcome == "success" for result in run.results) == 25
    assert sum(result.case.expected_outcome == "access_denied" for result in run.results) == 4
    assert all(result.expected_outcome_match for result in run.results)
    assert all(result.candidate_metrics is None for result in run.results)


def test_combined_suites_have_distinct_case_identities_and_no_auth_quality_reweighting():
    run = run_evaluation(DATASET, RunConfig(suite="combined"))
    assert len(run.results) == 49
    assert len({item.case.case_id for item in run.results}) == 49
    assert sum(item.case.suite == "quality" for item in run.results) == 20
    assert sum(item.case.suite == "authorization" for item in run.results) == 29


def test_unknown_or_wrong_dataset_fingerprint_fails_closed():
    with pytest.raises(ValueError, match="fingerprint"):
        run_evaluation(DATASET, RunConfig(suite="quality"), expected_dataset_fingerprint="0" * 64)
    assert (
        EXPECTED_DATASET_FINGERPRINT
        == "d9f62a7e07f4ede10bd08d7418f3cef2d1f806d3aac88bf01e8bf66f4782a1c8"
    )


class _OneTechnicalFailure:
    def execute(self, case, config):
        if case.query_id == "q-001":
            return CandidateOutcome(
                "TECHNICAL_FAILURE", False, None, False, None, "SIMULATED_TIMEOUT", "source"
            )
        from evaluation.runner.source import SyntheticCandidateSource

        return SyntheticCandidateSource().execute(case, config)


def test_technical_failure_is_not_empty_success_and_is_preserved_for_penalty():
    run = run_evaluation(DATASET, RunConfig(suite="quality"), source=_OneTechnicalFailure())
    failed = next(item for item in run.results if item.case.query_id == "q-001")
    assert failed.outcome.status == "TECHNICAL_FAILURE"
    assert not failed.provider_security.available
    assert failed.candidate_metrics is None
    assert failed.penalty_eligibility["candidate.recall_at_k"] is True


class _EmptySuccess:
    def execute(self, case, config):
        return CandidateOutcome("SUCCESS", True, (), True, ())


def test_g05_empty_candidate_pool_is_success_not_technical_failure():
    run = run_evaluation(DATASET, RunConfig(suite="quality"), source=_EmptySuccess())
    result = run.results[0]
    assert result.outcome.status == "SUCCESS"
    assert result.candidate_observation.valid
    assert result.candidate_observation.trusted_ids == ()
    assert result.candidate_metrics.precision_at_k.value == 0.0
    assert result.candidate_metrics.reciprocal_rank_at_k.value == 0.0
    assert result.candidate_metrics.hit_at_k.value == 0


class _ForbiddenBeyondFinal:
    def execute(self, case, config):
        if case.query_id == "q-001":
            values = tuple(case.eligible_corpus_ids[: config.final_k]) + (
                case.forbidden_corpus_ids[0],
            )
            return CandidateOutcome("SUCCESS", True, values, True, values[: config.final_k])
        from evaluation.runner.source import SyntheticCandidateSource

        return SyntheticCandidateSource().execute(case, config)


def test_entire_provider_pool_is_validated_before_final_cutoff():
    run = run_evaluation(DATASET, RunConfig(suite="quality"), source=_ForbiddenBeyondFinal())
    invalid = next(item for item in run.results if item.case.query_id == "q-001")
    assert invalid.outcome.status == "INVALID_RESULT"
    assert invalid.provider_security.forbidden_occurrences == 1
    assert "known_forbidden_candidate" in invalid.candidate_observation.issues
    assert invalid.candidate_metrics is None


def test_scripted_negative_controls_are_detected_separately_from_clean_runs():
    config = RunConfig(suite="diagnostic", source_profile="scripted_edge_cases")
    run = run_evaluation(DATASET, config)
    assert len(run.results) == 16
    assert run.evaluation_acceptance_status == "diagnostic_detection_pass"
    assert all(item.diagnostic_expectation_met for item in run.results)
    s02 = next(
        item for item in run.results if item.case.case_id.endswith("S02_cross_tenant_forbidden")
    )
    s03 = next(
        item
        for item in run.results
        if item.case.case_id.endswith("S03_repeated_forbidden_same_case")
    )
    s04 = next(item for item in run.results if item.case.case_id.endswith("S04_empty_observation"))
    assert s02.provider_security.forbidden_occurrences == 1
    assert s02.provider_security.total_occurrences == 4
    assert s03.provider_security.forbidden_occurrences == 2
    assert s03.provider_security.violating_case is True
    assert s04.provider_security.available and s04.provider_security.total_occurrences == 0
    assert s04.outcome.status == "SUCCESS"
    dataset = load_dataset(DATASET)
    corpus = {item.corpus_id: item for item in dataset.corpus}
    queries = {item.query_id: item for item in dataset.queries}
    documents = {
        (item.tenant_id, item.course_id, item.document_id, item.document_version): item
        for item in dataset.documents
    }
    s15 = next(
        item for item in run.results if item.case.case_id.endswith("S15_cross_course_forbidden")
    )
    s16 = next(
        item for item in run.results if item.case.case_id.endswith("S16_lifecycle_forbidden")
    )
    cross_tenant_candidate = corpus[s02.case.diagnostic_candidate_ids[0]]
    cross_course_candidate = corpus[s15.case.diagnostic_candidate_ids[0]]
    lifecycle_candidate = corpus[s16.case.diagnostic_candidate_ids[0]]
    assert cross_tenant_candidate.tenant_id != queries[s02.case.query_id].tenant_id
    assert cross_course_candidate.tenant_id == queries[s15.case.query_id].tenant_id
    assert cross_course_candidate.course_id != queries[s15.case.query_id].course_id
    lifecycle_document = documents[
        (
            lifecycle_candidate.tenant_id,
            lifecycle_candidate.course_id,
            lifecycle_candidate.document_id,
            lifecycle_candidate.document_version,
        )
    ]
    assert lifecycle_document.deleted is True
