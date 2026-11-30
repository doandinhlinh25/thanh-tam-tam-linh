from __future__ import annotations

import csv
import hashlib
import json
import os
import platform
import subprocess
import uuid
from collections import Counter
from dataclasses import asdict
from pathlib import Path
from typing import Any

from evaluation.metrics import MetricValue
from evaluation.runner.aggregation import (
    METRIC_FIELDS,
    authorization_outcomes,
    diagnostic_summary,
    quality_aggregates,
    security_aggregates,
    unanswerable_diagnostics,
)
from evaluation.runner.models import CaseResult, RunResult

ARTIFACT_NAMES = (
    "manifest.json",
    "query_results.jsonl",
    "summary.json",
    "metrics_by_category.csv",
    "failures.jsonl",
    "report.md",
)
REPORT_STATEMENTS = (
    "SYNTHETIC EVALUATION ONLY",
    "NOT AN ACTUAL DENSE RETRIEVAL BENCHMARK",
    "NOT PRODUCTION AUTHORIZATION VERIFICATION",
    "GROUND TRUTH HUMAN REVIEW PENDING",
    "NO ACTUAL RETRIEVAL LATENCY MEASURED",
)


def _json_bytes(value: Any) -> bytes:
    return (
        json.dumps(value, ensure_ascii=False, allow_nan=False, sort_keys=True, indent=2) + "\n"
    ).encode("utf-8")


def _write_json(path: Path, value: Any) -> None:
    path.write_bytes(_json_bytes(value))


def _metric_value(value: MetricValue) -> dict[str, object]:
    return {
        "value": value.value,
        "status": value.status,
        "undefined_reason": value.reason,
    }


def _metric_result(result: object | None) -> dict[str, object] | None:
    if result is None:
        return None
    return {name: _metric_value(getattr(result, name)) for name in METRIC_FIELDS} | {
        "cutoff": result.cutoff
    }


def result_record(result: CaseResult) -> dict[str, object]:
    case = result.case
    provider = result.candidate_observation
    final = result.final_observation
    return {
        "schema_version": "eval-query-result-v1",
        "case_id": case.case_id,
        "query_id": case.query_id,
        "suite": case.suite,
        "category": case.category,
        "answerability": case.answerability,
        "expected_outcome": case.expected_outcome,
        "actual_outcome": result.outcome.status,
        "expected_outcome_match": result.expected_outcome_match,
        "provider_observation_available": result.outcome.provider_observation_available,
        "observed_candidate_ids": list(result.outcome.observed_candidate_ids or ())
        if result.outcome.provider_observation_available
        else None,
        "candidate_pool_valid": provider.valid if provider else None,
        "validated_candidate_ids": list(provider.trusted_ids)
        if provider and provider.trusted_ids is not None
        else None,
        "candidate_validation_issues": list(provider.issues) if provider else [],
        "final_observation_available": result.outcome.final_observation_available,
        "observed_final_ids": list(result.outcome.observed_final_ids or ())
        if result.outcome.final_observation_available
        else None,
        "validated_final_ids": list(final.trusted_ids)
        if final and final.trusted_ids is not None
        else None,
        "final_validation_issues": list(final.issues) if final else [],
        "failure_code": result.outcome.failure_code,
        "failure_stage": result.outcome.failure_stage,
        "candidate_metrics": _metric_result(result.candidate_metrics),
        "final_metrics": _metric_result(result.final_metrics),
        "quality_metric_availability": result.quality_metric_availability,
        "penalty_eligibility": result.penalty_eligibility,
        "security_diagnostics": {
            "provider": asdict(result.provider_security),
            "final": asdict(result.final_security),
        },
        "judgment_diagnostics": result.judgment_diagnostics,
        "diagnostic_expectation": case.diagnostic_expectation,
        "diagnostic_expectation_met": result.diagnostic_expectation_met,
    }


def _outcome_counts(results: tuple[CaseResult, ...]) -> dict[str, int]:
    return {
        "planned_cases": len(results),
        "executed_cases": len(results),
        "successful_cases": sum(item.outcome.status == "SUCCESS" for item in results),
        "access_denied_cases": sum(item.outcome.status == "ACCESS_DENIED" for item in results),
        "technical_failure_cases": sum(
            item.outcome.status == "TECHNICAL_FAILURE" for item in results
        ),
        "invalid_result_cases": sum(item.outcome.status == "INVALID_RESULT" for item in results),
        "expected_outcome_matches": sum(item.expected_outcome_match is True for item in results),
        "expected_outcome_mismatches": sum(
            item.expected_outcome_match is False for item in results
        ),
    }


def _split_quality_aggregates(
    aggregate: dict[str, object],
) -> tuple[dict[str, object], dict[str, object], dict[str, object]]:
    success: dict[str, object] = {}
    penalized: dict[str, object] = {}
    denominators: dict[str, object] = {}
    for stage in ("candidate", "final"):
        stage_values = aggregate[stage]
        success[stage] = {}
        penalized[stage] = {}
        denominators[stage] = {}
        for metric, details in stage_values.items():
            success[stage][metric] = {
                "mean_value": details["mean_value"],
                "defined_count": details["defined_count"],
                "undefined_count": details["undefined_count"],
                "undefined_reason_counts": details["undefined_reason_counts"],
            }
            penalized[stage][metric] = {
                "mean_value": details["failure_penalized_mean"],
                "penalized_failure_count": details["penalized_failure_count"],
                "penalty_denominator": details["penalty_denominator"],
            }
            denominators[stage][metric] = {
                key: details[key]
                for key in (
                    "selected_answerable_count",
                    "metric_definable_count",
                    "successful_defined_count",
                    "successful_undefined_count",
                    "penalized_failure_count",
                    "excluded_undefined_count",
                    "penalty_denominator",
                )
            }
    return success, penalized, denominators


def summary_record(run: RunResult) -> dict[str, object]:
    quality = quality_aggregates(run.results)
    success, penalized, denominators = _split_quality_aggregates(quality)
    selected = run.dataset_summary
    return {
        "schema_version": "eval-run-summary-v1",
        "run_execution_status": run.run_execution_status,
        "evaluation_acceptance_status": run.evaluation_acceptance_status,
        "dataset_summary": {
            "dataset_id": selected.dataset_id,
            "dataset_version": selected.dataset_version,
            "dataset_schema_version": selected.schema_version,
            "documents": selected.document_count,
            "corpus_chunks": selected.corpus_count,
            "queries": selected.query_count,
            "qrels": selected.qrel_count,
            "authorization_cases": selected.authorization_case_count,
            "split_counts": selected.split_counts,
            "judgment_completeness": selected.judgment_completeness,
            "human_review_status": selected.human_review_status,
            "dataset_fingerprint": selected.dataset_fingerprint,
        },
        "configuration_summary": run.config.stable_dict(),
        "execution_counts": _outcome_counts(run.results),
        "quality_success_only": success,
        "quality_failure_penalized": penalized,
        "metric_denominators": denominators,
        "quality_aggregates": quality,
        "quality_by_category": quality["by_category"],
        "unanswerable_diagnostics": unanswerable_diagnostics(run.results),
        "provider_security": security_aggregates(run.results, "authorization")["provider"],
        "final_security": security_aggregates(run.results, "authorization")["final"],
        "authorization_outcomes": authorization_outcomes(run.results),
        "diagnostic_expectations": diagnostic_summary(run.results),
        "diagnostic_provider_security": security_aggregates(run.results, "diagnostic")["provider"],
        "diagnostic_final_security": security_aggregates(run.results, "diagnostic")["final"],
        "judgment_coverage": {
            "canonical_eligible_pairs": selected.canonical_eligible_pairs,
            "canonical_judged_pair_coverage": selected.canonical_judged_pair_coverage,
            "judgment_completeness": selected.judgment_completeness,
            "human_review_status": selected.human_review_status,
        },
        "limitations": list(REPORT_STATEMENTS),
    }


def _failing_case_record(result: CaseResult) -> dict[str, object] | None:
    expected_negative = bool(
        result.case.diagnostic_expectation
        and result.case.diagnostic_expectation != "S01_eligible_only"
        and result.case.diagnostic_expectation != "S04_empty_observation"
    )
    has_security = result.provider_security.violating_case or result.final_security.violating_case
    mismatch = result.expected_outcome_match is False
    status_failure = result.outcome.status in {"TECHNICAL_FAILURE", "INVALID_RESULT"}
    if not (
        status_failure
        or mismatch
        or has_security
        or (result.case.suite == "diagnostic" and not result.diagnostic_expectation_met)
    ):
        return None
    provider_issues = (
        list(result.candidate_observation.issues) if result.candidate_observation else []
    )
    final_issues = list(result.final_observation.issues) if result.final_observation else []
    return {
        "case_id": result.case.case_id,
        "query_id": result.case.query_id,
        "suite": result.case.suite,
        "actual_outcome": result.outcome.status,
        "failure_stage": result.outcome.failure_stage
        or ("validation" if provider_issues or final_issues else None),
        "failure_code": result.outcome.failure_code,
        "expected_outcome": result.case.expected_outcome,
        "expected_diagnostic_failure": expected_negative,
        "quality_metric_availability": result.quality_metric_availability,
        "penalty_eligibility": result.penalty_eligibility,
        "security_violation_summary": {
            "provider_forbidden_occurrences": result.provider_security.forbidden_occurrences,
            "final_forbidden_occurrences": result.final_security.forbidden_occurrences,
            "provider_unknown_corpus_occurrences": (
                result.provider_security.unknown_corpus_occurrences
            ),
            "provider_unknown_eligibility_occurrences": (
                result.provider_security.unknown_eligibility_occurrences
            ),
        },
        "integrity_issues": provider_issues + final_issues,
        "expected_outcome_match": result.expected_outcome_match,
        "diagnostic_expectation": result.case.diagnostic_expectation,
        "diagnostic_expectation_met": result.diagnostic_expectation_met,
    }


def _category_rows(
    aggregate: dict[str, object], candidate_k: int, final_k: int
) -> list[dict[str, object]]:
    rows: list[dict[str, object]] = []
    categories = aggregate["by_category"]
    for category, category_data in sorted(categories.items()):
        for stage in ("candidate", "final"):
            for metric, details in category_data["metrics"][stage].items():
                rows.append(
                    {
                        "category": category,
                        "stage": stage,
                        "metric_name": metric,
                        "cutoff": candidate_k if stage == "candidate" else final_k,
                        "selected_query_count": category_data["selected_query_count"],
                        "answerable_count": category_data["answerable_count"],
                        "unanswerable_count": category_data["unanswerable_count"],
                        "successful_case_count": category_data["outcome_counts"].get("SUCCESS", 0),
                        "access_denied_count": category_data["outcome_counts"].get(
                            "ACCESS_DENIED", 0
                        ),
                        "technical_failure_count": category_data["outcome_counts"].get(
                            "TECHNICAL_FAILURE", 0
                        ),
                        "invalid_result_count": category_data["outcome_counts"].get(
                            "INVALID_RESULT", 0
                        ),
                        "defined_count": details["defined_count"],
                        "undefined_count": details["undefined_count"],
                        "successful_defined_count": details["successful_defined_count"],
                        "penalized_failure_count": details["penalized_failure_count"],
                        "success_only_mean": details["mean_value"],
                        "failure_penalized_mean": details["failure_penalized_mean"],
                        "penalty_denominator": details["penalty_denominator"],
                    }
                )
    return rows


def _report_markdown(
    run: RunResult, summary: dict[str, object], artifact_names: tuple[str, ...]
) -> str:
    dataset = run.dataset_summary
    quality = summary["quality_aggregates"]
    lines = [
        "# Synthetic Evaluation Run",
        "",
        *[f"**{statement}**" for statement in REPORT_STATEMENTS],
        "",
    ]
    if run.config.source_profile in {"oracle_diagnostic", "poor_ranking_diagnostic"}:
        lines.extend(["**QRELS-DRIVEN DIAGNOSTIC**", "**NOT A RETRIEVAL BENCHMARK**", ""])
    lines.extend(
        [
            "## Run identity",
            "",
            f"- Run ID: `{run.run_id}`",
            f"- Experiment fingerprint: `{run.experiment_fingerprint}`",
            f"- Source fingerprint: `{run.source_fingerprint}`",
            f"- Dataset: `{dataset.dataset_id}` `{dataset.dataset_version}` / "
            f"`{dataset.schema_version}`",
            f"- Dataset fingerprint: `{dataset.dataset_fingerprint}`",
            f"- Ground truth: `{dataset.human_review_status}`; judgments "
            f"`{dataset.judgment_completeness}`",
            f"- Dataset sizes: {dataset.document_count} documents, "
            f"{dataset.corpus_count} chunks, {dataset.query_count} queries, "
            f"{dataset.qrel_count} qrels, {dataset.authorization_case_count} authorization cases",
            f"- Canonical eligible judgment coverage: "
            f"{dataset.canonical_judged_pair_coverage:.1%} "
            f"({dataset.canonical_eligible_pairs} eligible pairs)",
            "",
            "## Configuration and execution",
            "",
            f"- Configuration: `{json.dumps(run.config.stable_dict(), sort_keys=True)}`",
            f"- Cases planned/executed: {len(run.cases)}/{len(run.results)}",
            f"- Outcomes: `{json.dumps(summary['execution_counts'], sort_keys=True)}`",
            f"- Offline runner elapsed: {run.elapsed_ms:.3f} ms (not retrieval latency)",
            "- `split=all` is synthetic framework verification, not a held-out model benchmark.",
            "- Seeded candidates are ordered using SHA-256 over canonical JSON fields "
            "(generator, seed, case, corpus ID); ranking is not vector similarity.",
            "- Oracle/poor-ranking profiles, when selected, are qrels-driven diagnostics only.",
            "",
            "## Quality aggregates",
            "",
            "Success-only metrics include successful answerable quality cases with that metric "
            "defined. Failure-penalized metrics add zero only for failed cases in the metric's "
            "answerable population. Undefined results are not coerced to zero.",
            "",
            "| Stage | Metric | Success-only mean | Defined | Undefined | "
            "Failure-penalized mean | Penalized failures | Denominator |",
            "|---|---|---:|---:|---:|---:|---:|---:|",
        ]
    )
    for stage in ("candidate", "final"):
        for metric, details in quality[stage].items():
            val = details["mean_value"]
            pen = details["failure_penalized_mean"]
            lines.append(
                f"| {stage} | {metric} | {val if val is not None else 'N/A'} | "
                f"{details['defined_count']} | {details['undefined_count']} | "
                f"{pen if pen is not None else 'N/A'} | "
                f"{details['penalized_failure_count']} | {details['penalty_denominator']} |"
            )
    lines.extend(
        [
            "",
            "Primary candidate metric is Recall@candidate_k over known eligible relevant "
            "judgments. Primary final metric is nDCG@final_k. These are synthetic mechanics "
            "retrieval quality findings.",
            "",
            "## Category, unanswerable and authorization diagnostics",
            "",
            "- Category summaries:",
            "",
            "```json",
            json.dumps(summary["quality_by_category"], ensure_ascii=False, sort_keys=True),
            "```",
            "- Unanswerable diagnostics:",
            "",
            "```json",
            json.dumps(summary["unanswerable_diagnostics"], sort_keys=True),
            "```",
            "- Authorization outcomes:",
            "",
            "```json",
            json.dumps(summary["authorization_outcomes"], sort_keys=True),
            "```",
            "- Provider/final security:",
            "",
            "```json",
            json.dumps(
                {"provider": summary["provider_security"], "final": summary["final_security"]},
                sort_keys=True,
            ),
            "```",
            "- Diagnostic detections:",
            "",
            "```json",
            json.dumps(summary["diagnostic_expectations"], sort_keys=True),
            "```",
            "",
            "## Reproducibility and limitations",
            "",
            "- Experiment fingerprint covers dataset identity/fingerprint and validated "
            "configuration, plus selected case IDs, generator version, metric semantics version, "
            "and source fingerprint. "
            "It excludes run ID, timestamp, output location and elapsed time.",
            "- Source fingerprint covers evaluation dataset/metric/runner Python files and CLI "
            "bytes; "
            "frozen data is separately fingerprinted by EVAL-01.",
            "- Draft qrels are partial; unjudged does not mean judged grade 0. Recall is over "
            "eligible relevant items.",
            "- Synthetic authorization cases test case planning/accounting only and do not verify "
            "production ACL behavior.",
            "- No actual retrieval latency, refusal accuracy, answer correctness, faithfulness, "
            "citation quality, or dense retrieval quality was measured.",
            "- Oracle and poor-ranking profiles are diagnostic and must not inform production "
            "selection.",
            "",
            "## Artifacts",
            "",
            *[f"- `{name}`" for name in artifact_names],
            "",
        ]
    )
    return "\n".join(lines)


def validate_output_directory(
    output_dir: str | Path, repository_root: str | Path, dataset_dir: str | Path
) -> Path:
    requested = Path(output_dir)
    if not requested.is_absolute():
        raise ValueError("output directory must be an explicit absolute path")
    destination = requested.resolve(strict=False)
    repo = Path(repository_root).resolve(strict=True)
    dataset = Path(dataset_dir).resolve(strict=True)
    for protected in (repo, dataset):
        try:
            destination.relative_to(protected)
        except ValueError:
            continue
        raise ValueError("output directory must be outside the repository and frozen dataset")
    if requested.exists() or requested.is_symlink() or destination.exists():
        raise FileExistsError("output directory already exists; overwrite is not supported")
    return destination


def _git_head(repository_root: Path) -> str:
    try:
        completed = subprocess.run(
            ["git", "rev-parse", "HEAD"],
            cwd=repository_root,
            check=True,
            capture_output=True,
            text=True,
            timeout=5,
        )
    except (OSError, subprocess.SubprocessError):
        return "unavailable"
    return completed.stdout.strip()


def _validate_artifacts(staging: Path, run: RunResult, summary: dict[str, object]) -> None:
    if {path.name for path in staging.iterdir()} != set(ARTIFACT_NAMES) - {"manifest.json"}:
        raise RuntimeError("artifact set is incomplete before manifest publication")
    records = [
        json.loads(line)
        for line in (staging / "query_results.jsonl").read_text(encoding="utf-8").splitlines()
    ]
    result_count = len(run.results)
    if (
        len(records) != result_count
        or len({record["case_id"] for record in records}) != result_count
    ):
        raise RuntimeError("query result records do not reconcile")
    if [record["case_id"] for record in records] != [result.case.case_id for result in run.results]:
        raise RuntimeError("query result order/identity differs from planned cases")
    parsed_summary = json.loads((staging / "summary.json").read_text(encoding="utf-8"))
    if parsed_summary["execution_counts"]["planned_cases"] != result_count:
        raise RuntimeError("summary case count does not reconcile")
    observed_outcomes = Counter(record["actual_outcome"] for record in records)
    for status, key in (
        ("SUCCESS", "successful_cases"),
        ("ACCESS_DENIED", "access_denied_cases"),
        ("TECHNICAL_FAILURE", "technical_failure_cases"),
        ("INVALID_RESULT", "invalid_result_cases"),
    ):
        if observed_outcomes.get(status, 0) != parsed_summary["execution_counts"][key]:
            raise RuntimeError("outcome counts do not reconcile")
    auth_records = [record for record in records if record["suite"] == "authorization"]
    if len(auth_records) != parsed_summary["authorization_outcomes"]["selected_cases"]:
        raise RuntimeError("authorization case count does not reconcile")
    for stage, summary_key in (("provider", "provider_security"), ("final", "final_security")):
        observed = [record["security_diagnostics"][stage] for record in auth_records]
        available = [item for item in observed if item["available"]]
        if (
            sum(item["total_occurrences"] for item in available)
            != parsed_summary[summary_key]["total_occurrences"]
        ):
            raise RuntimeError("security occurrence counts do not reconcile")
        if (
            sum(item["forbidden_occurrences"] for item in available)
            != parsed_summary[summary_key]["known_forbidden_occurrences"]
        ):
            raise RuntimeError("security violation counts do not reconcile")
    for stage in ("candidate", "final"):
        for metric in METRIC_FIELDS:
            details = parsed_summary["quality_aggregates"][stage][metric]
            successful_defined = successful_undefined = penalty_population = penalized = 0
            for record in records:
                if record["suite"] != "quality" or record["answerability"] != "answerable":
                    continue
                definable = record["penalty_eligibility"].get(f"{stage}.{metric}", False)
                if definable:
                    penalty_population += 1
                    if record["actual_outcome"] != "SUCCESS":
                        penalized += 1
                metric_result = record[f"{stage}_metrics"]
                value = metric_result.get(metric) if metric_result else None
                if record["actual_outcome"] == "SUCCESS" and value:
                    if value["status"] == "defined":
                        successful_defined += 1
                    else:
                        successful_undefined += 1
            if successful_defined != details["successful_defined_count"]:
                raise RuntimeError("defined metric count does not reconcile")
            if successful_undefined != details["successful_undefined_count"]:
                raise RuntimeError("undefined metric count does not reconcile")
            if (
                penalized != details["penalized_failure_count"]
                or penalty_population != details["metric_definable_count"]
            ):
                raise RuntimeError("failure penalty population does not reconcile")
    with (staging / "metrics_by_category.csv").open(encoding="utf-8", newline="") as stream:
        list(csv.DictReader(stream))
    for name in ("report.md", "failures.jsonl"):
        (staging / name).read_text(encoding="utf-8")
    # The passed in object is an additional identity guard against accidental call-site mixing.
    if summary["run_execution_status"] != "complete":
        raise RuntimeError("incomplete run cannot publish completion manifest")


def publish_run_artifacts(
    run: RunResult,
    output_dir: str | Path,
    *,
    repository_root: str | Path,
    dataset_dir: str | Path,
    source_files: dict[str, str],
) -> Path:
    destination = validate_output_directory(output_dir, repository_root, dataset_dir)
    destination.parent.mkdir(parents=True, exist_ok=True)
    staging = destination.parent / f".{destination.name}.staging-{uuid.uuid4().hex}"
    staging.mkdir(exist_ok=False)
    published = False
    try:
        records = [result_record(result) for result in run.results]
        (staging / "query_results.jsonl").write_text(
            "".join(
                json.dumps(record, ensure_ascii=False, allow_nan=False, sort_keys=True) + "\n"
                for record in records
            ),
            encoding="utf-8",
        )
        summary = summary_record(run)
        _write_json(staging / "summary.json", summary)
        rows = _category_rows(
            summary["quality_aggregates"], run.config.candidate_k, run.config.final_k
        )
        columns = (
            "category",
            "stage",
            "metric_name",
            "cutoff",
            "selected_query_count",
            "answerable_count",
            "unanswerable_count",
            "successful_case_count",
            "access_denied_count",
            "technical_failure_count",
            "invalid_result_count",
            "defined_count",
            "undefined_count",
            "successful_defined_count",
            "penalized_failure_count",
            "success_only_mean",
            "failure_penalized_mean",
            "penalty_denominator",
        )
        with (staging / "metrics_by_category.csv").open(
            "w", encoding="utf-8", newline=""
        ) as stream:
            writer = csv.DictWriter(stream, fieldnames=columns, extrasaction="raise")
            writer.writeheader()
            for row in rows:
                writer.writerow({key: "" if row[key] is None else row[key] for key in columns})
        failures = [
            record for result in run.results if (record := _failing_case_record(result)) is not None
        ]
        (staging / "failures.jsonl").write_text(
            "".join(
                json.dumps(item, ensure_ascii=False, allow_nan=False, sort_keys=True) + "\n"
                for item in failures
            ),
            encoding="utf-8",
        )
        report = _report_markdown(run, summary, ARTIFACT_NAMES)
        (staging / "report.md").write_text(report, encoding="utf-8")
        _validate_artifacts(staging, run, summary)
        artifact_hashes = {
            name: hashlib.sha256((staging / name).read_bytes()).hexdigest()
            for name in ARTIFACT_NAMES
            if name != "manifest.json"
        }
        manifest = {
            "schema_version": "eval-run-manifest-v1",
            "run_id": run.run_id,
            "run_execution_status": run.run_execution_status,
            "evaluation_acceptance_status": run.evaluation_acceptance_status,
            "experiment_fingerprint": run.experiment_fingerprint,
            "dataset_id": run.dataset_summary.dataset_id,
            "dataset_version": run.dataset_summary.dataset_version,
            "dataset_schema_version": run.dataset_summary.schema_version,
            "dataset_fingerprint": run.dataset_summary.dataset_fingerprint,
            "ground_truth_status": run.dataset_summary.human_review_status,
            "mode": run.config.mode,
            "source_profile": run.config.source_profile,
            "generator_version": "synthetic-order-v1",
            "seed": run.config.seed,
            "split": run.config.split,
            "candidate_k": run.config.candidate_k,
            "final_k": run.config.final_k,
            "suite": run.config.suite,
            "pipeline_profile": run.config.pipeline_profile,
            "selected_case_ids": [case.case_id for case in run.cases],
            "source_fingerprint": run.source_fingerprint,
            "source_files": source_files,
            "git_commit": _git_head(Path(repository_root)),
            "python_version": platform.python_version(),
            "started_at": run.started_at,
            "finished_at": run.finished_at,
            "offline_runner_elapsed_ms": run.elapsed_ms,
            "artifact_hashes": artifact_hashes,
            "limitations": list(REPORT_STATEMENTS),
        }
        _write_json(staging / "manifest.json", manifest)
        # Publish completion only after every artifact has been validated.
        manifest_readback = json.loads((staging / "manifest.json").read_text(encoding="utf-8"))
        if manifest_readback["run_execution_status"] != "complete":
            raise RuntimeError("manifest completion status is inconsistent")
        for name, digest in manifest_readback["artifact_hashes"].items():
            if hashlib.sha256((staging / name).read_bytes()).hexdigest() != digest:
                raise RuntimeError("artifact hash does not match manifest")
        os.rename(staging, destination)
        published = True
        return destination
    finally:
        if not published and staging.exists():
            # This directory name was created by this call; no user path is recursively removed.
            for child in staging.iterdir():
                if child.is_file() or child.is_symlink():
                    child.unlink()
            staging.rmdir()
