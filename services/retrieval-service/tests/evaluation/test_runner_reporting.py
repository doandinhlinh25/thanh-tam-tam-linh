from __future__ import annotations

import hashlib
import json
from pathlib import Path

import pytest

from evaluation.runner.config import RunConfig
from evaluation.runner.executor import run_evaluation
from evaluation.runner.identity import source_manifest
from evaluation.runner.reporting import (
    ARTIFACT_NAMES,
    publish_run_artifacts,
    validate_output_directory,
)

SERVICE = Path(__file__).parents[2]
REPOSITORY = SERVICE.parents[1]
DATASET = SERVICE / "evaluation" / "datasets" / "synthetic-se-v0.1"


def completed_run():
    return run_evaluation(DATASET, RunConfig(suite="quality"))


def test_publish_produces_six_strict_reconciled_artifacts_outside_repository(tmp_path):
    run = completed_run()
    output = tmp_path / "run-a"
    files, _ = source_manifest(SERVICE)
    published = publish_run_artifacts(
        run,
        output,
        repository_root=REPOSITORY,
        dataset_dir=DATASET,
        source_files=files,
    )
    assert published == output.resolve()
    assert {item.name for item in output.iterdir()} == set(ARTIFACT_NAMES)
    assert not output.is_relative_to(REPOSITORY)
    manifest = json.loads((output / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["run_execution_status"] == "complete"
    assert manifest["dataset_fingerprint"] == run.dataset_summary.dataset_fingerprint
    for name, digest in manifest["artifact_hashes"].items():
        assert hashlib.sha256((output / name).read_bytes()).hexdigest() == digest
    query_records = [
        json.loads(line)
        for line in (output / "query_results.jsonl").read_text(encoding="utf-8").splitlines()
    ]
    assert len(query_records) == 20
    report = (output / "report.md").read_text(encoding="utf-8")
    for required in (
        "SYNTHETIC EVALUATION ONLY",
        "NOT AN ACTUAL DENSE RETRIEVAL BENCHMARK",
        "NOT PRODUCTION AUTHORIZATION VERIFICATION",
        "GROUND TRUTH HUMAN REVIEW PENDING",
        "NO ACTUAL RETRIEVAL LATENCY MEASURED",
    ):
        assert required in report


def test_output_directory_must_be_absolute_outside_repo_and_dataset(tmp_path):
    with pytest.raises(ValueError, match="absolute"):
        validate_output_directory("relative-output", REPOSITORY, DATASET)
    with pytest.raises(ValueError, match="outside"):
        validate_output_directory(REPOSITORY / "generated-run", REPOSITORY, DATASET)
    with pytest.raises(ValueError, match="outside"):
        validate_output_directory(DATASET / "run", REPOSITORY, DATASET)
    with pytest.raises(FileExistsError):
        validate_output_directory(tmp_path, REPOSITORY, DATASET)


def test_existing_output_is_not_overwritten(tmp_path):
    run = completed_run()
    output = tmp_path / "existing"
    output.mkdir()
    sentinel = output / "keep.txt"
    sentinel.write_text("preserve", encoding="utf-8")
    files, _ = source_manifest(SERVICE)
    with pytest.raises(FileExistsError):
        publish_run_artifacts(
            run, output, repository_root=REPOSITORY, dataset_dir=DATASET, source_files=files
        )
    assert sentinel.read_text(encoding="utf-8") == "preserve"
    assert list(output.iterdir()) == [sentinel]


def test_failed_publication_removes_only_owned_staging_directory(tmp_path, monkeypatch):
    from evaluation.runner import reporting

    run = completed_run()
    output = tmp_path / "will-not-publish"
    files, _ = source_manifest(SERVICE)

    def fail_validation(*args, **kwargs):
        raise RuntimeError("synthetic writer failure")

    monkeypatch.setattr(reporting, "_validate_artifacts", fail_validation)
    with pytest.raises(RuntimeError, match="writer failure"):
        reporting.publish_run_artifacts(
            run, output, repository_root=REPOSITORY, dataset_dir=DATASET, source_files=files
        )
    assert not output.exists()
    assert not list(tmp_path.glob(".will-not-publish.staging-*"))


def test_source_fingerprint_includes_actual_filesystem_sources(tmp_path):
    service = tmp_path / "service"
    for rel in (
        "evaluation/dataset/loader.py",
        "evaluation/metrics/calc.py",
        "evaluation/runner/run.py",
    ):
        path = service / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("before", encoding="utf-8")
    (service / "evaluation/cli.py").write_text("cli", encoding="utf-8")
    before_files, before = source_manifest(service)
    (service / "evaluation/runner/run.py").write_text("after", encoding="utf-8")
    after_files, after = source_manifest(service)
    assert before != after
    assert before_files["evaluation/runner/run.py"] != after_files["evaluation/runner/run.py"]


def test_metric_result_handles_absent_metrics_and_qrels_diagnostic_report(tmp_path):
    from evaluation.runner.reporting import _metric_result, _report_markdown, summary_record

    assert _metric_result(None) is None
    diagnostic = run_evaluation(
        DATASET,
        RunConfig(suite="quality", source_profile="oracle_diagnostic"),
    )
    report = _report_markdown(diagnostic, summary_record(diagnostic), ARTIFACT_NAMES)
    assert "QRELS-DRIVEN DIAGNOSTIC" in report
    assert "NOT A RETRIEVAL BENCHMARK" in report


def test_cli_runs_offline_and_reports_invalid_config_without_sensitive_detail(tmp_path, capsys):
    from evaluation.cli import main

    output = tmp_path / "cli-run"
    result = main(
        [
            "run",
            "--dataset",
            str(DATASET),
            "--output-dir",
            str(output),
            "--suite",
            "quality",
            "--candidate-k",
            "20",
            "--final-k",
            "8",
        ]
    )
    captured = capsys.readouterr()
    assert result == 0
    assert "Evaluation run complete" in captured.out
    assert (output / "manifest.json").is_file()

    bad = main(
        [
            "run",
            "--dataset",
            str(DATASET),
            "--output-dir",
            str(tmp_path / "invalid"),
            "--mode",
            "live",
        ]
    )
    captured = capsys.readouterr()
    assert bad == 2
    assert "invalid evaluation request" in captured.err
    assert "live" not in captured.err
    assert not (tmp_path / "invalid").exists()
