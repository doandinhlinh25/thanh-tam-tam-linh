"""Report publishing safety and the CLI contract."""

import asyncio
import json

import pytest

from app.evaluation import cli
from app.evaluation.config import EvalRunConfig
from app.evaluation.dataset import load_dataset
from app.evaluation.report import (
    ReportError,
    publish_report,
    secret_findings,
)
from app.evaluation.runner import run_evaluation

EXPECTED_ARTIFACTS = {
    "manifest.json",
    "observations.jsonl",
    "metrics.json",
    "metrics.csv",
    "error_analysis.md",
    "faithfulness_labels_template.csv",
}


@pytest.fixture(scope="module")
def dataset():
    return load_dataset()


@pytest.fixture(scope="module")
def result(dataset):
    return asyncio.run(run_evaluation(dataset, EvalRunConfig(split="all")))


def _publish(result, dataset, target, **kwargs):
    return publish_report(
        result,
        target,
        dataset_manifest=dataset.manifest,
        questions={c.case_id: c.question for c in dataset.cases},
        git_sha="abc123",
        **kwargs,
    )


def test_publish_writes_the_full_artifact_set_atomically(tmp_path, result, dataset):
    target = tmp_path / "run1"
    assert _publish(result, dataset, target) == target
    assert {p.name for p in target.iterdir()} == EXPECTED_ARTIFACTS
    assert not [p for p in tmp_path.iterdir() if "staging" in p.name]


def test_manifest_states_every_variant_and_the_dataset_limits(
    tmp_path, result, dataset
):
    target = _publish(result, dataset, tmp_path / "run")
    manifest = json.loads((target / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["variants"]["A"]["status"] == "ran"
    for name in ("B", "C"):
        assert manifest["variants"][name]["status"] == "not_run"
        assert "reranker unavailable" in manifest["variants"][name]["reason"]
    assert manifest["dataset"]["fingerprint"] == dataset.fingerprint
    assert manifest["dataset"]["human_review_status"] == "pending"
    assert manifest["git_sha"] == "abc123"
    assert manifest["pipeline_constants"]["candidate_k"] == 20
    analysis = (target / "error_analysis.md").read_text(encoding="utf-8")
    assert "not a quality benchmark" in analysis
    assert "scripted LLM" in analysis
    assert "q-015" in analysis  # retrieval miss is listed as a label mismatch


def test_metrics_report_not_measured_instead_of_inventing_faithfulness(
    tmp_path, result, dataset
):
    target = _publish(result, dataset, tmp_path / "run")
    metrics = json.loads((target / "metrics.json").read_text(encoding="utf-8"))
    cohort = metrics["test"]
    assert cohort["faithfulness"]["value"] is None
    assert "not measured" in cohort["faithfulness"]["reason"]
    assert cohort["false_answer_rate"]["denominator"] == 2


def test_labels_flow_into_the_metrics(tmp_path, result, dataset):
    answered = next(
        o.case_id
        for o in result.observations
        if o.split == "test" and o.actual_outcome == "answered"
    )
    target = _publish(result, dataset, tmp_path / "run", labels={answered: (3, 4)})
    metrics = json.loads((target / "metrics.json").read_text(encoding="utf-8"))
    assert metrics["test"]["faithfulness"]["numerator"] == 3
    assert metrics["test"]["faithfulness"]["denominator"] == 4


def test_existing_output_is_never_overwritten(tmp_path, result, dataset):
    target = tmp_path / "run"
    target.mkdir()
    (target / "keep.txt").write_text("precious", encoding="utf-8")
    with pytest.raises(ReportError, match="already exists"):
        _publish(result, dataset, target)
    assert (target / "keep.txt").read_text(encoding="utf-8") == "precious"


def test_relative_path_and_missing_parent_are_rejected(tmp_path, result, dataset):
    with pytest.raises(ReportError, match="absolute"):
        _publish(result, dataset, "relative/run")
    with pytest.raises(ReportError, match="parent does not exist"):
        _publish(result, dataset, tmp_path / "missing" / "run")


def test_configured_credential_in_an_artifact_blocks_publication(
    tmp_path, result, dataset
):
    leaking = result.observations[0]
    original = leaking.answer
    leaking.answer = "the key is SENTINEL-SECRET-VALUE-123456"
    try:
        with pytest.raises(ReportError, match="credential"):
            _publish(
                result,
                dataset,
                tmp_path / "run",
                environ={"LLM_API_KEY": "SENTINEL-SECRET-VALUE-123456"},
            )
    finally:
        leaking.answer = original
    assert not (tmp_path / "run").exists()
    assert not [p for p in tmp_path.iterdir() if "staging" in p.name]


@pytest.mark.parametrize(
    "text",
    [
        "AIzaSyA1234567890abcdefghijklmnop",
        "AQ.FAKEFAKEFAKEFAKEFAKEFAKEFAKE00",
        "sk-abcdefghijklmnopqrstuvwxyz",
        "Authorization: Bearer abcdefghijklmnopqrstuvwxyz123",
    ],
)
def test_credential_shaped_strings_are_detected(text):
    assert secret_findings({"a.txt": text}, environ={})


def test_credential_only_present_in_dotenv_is_still_scanned(
    tmp_path, monkeypatch, result, dataset
):
    (tmp_path / ".env").write_text(
        "LLM_API_KEY=DOTENV-ONLY-SECRET-987654321\n", encoding="utf-8"
    )
    monkeypatch.chdir(tmp_path)
    monkeypatch.delenv("LLM_API_KEY", raising=False)
    leaking = result.observations[0]
    original = leaking.answer
    leaking.answer = "oops DOTENV-ONLY-SECRET-987654321"
    try:
        with pytest.raises(ReportError, match="credential"):
            _publish(result, dataset, tmp_path / "run")  # default environ -> .env aware
    finally:
        leaking.answer = original


def test_clean_artifacts_have_no_findings(tmp_path, result, dataset):
    target = _publish(result, dataset, tmp_path / "run")
    texts = {p.name: p.read_text(encoding="utf-8") for p in target.iterdir()}
    assert (
        secret_findings(texts, environ={"LLM_API_KEY": "not-present-anywhere-xyz"})
        == []
    )


def test_not_run_variant_publishes_an_honest_empty_report(tmp_path, dataset):
    not_run = asyncio.run(
        run_evaluation(dataset, EvalRunConfig(variant="B", split="test"))
    )
    target = _publish(not_run, dataset, tmp_path / "b")
    manifest = json.loads((target / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["variants"]["B"] == {
        "status": "not_run",
        "reason": "reranker unavailable",
    }
    assert manifest["cases_run"] == 0
    assert (target / "observations.jsonl").read_text(encoding="utf-8") == ""


# ---------------------------------------------------------------- CLI
def test_cli_offline_run_succeeds_and_prints_a_summary(tmp_path, capsys):
    target = tmp_path / "cli-run"
    code = cli.main(
        [
            "run",
            "--variant",
            "A",
            "--mode",
            "offline",
            "--split",
            "test",
            "--output",
            str(target),
        ]
    )
    assert code == 0
    assert {p.name for p in target.iterdir()} == EXPECTED_ARTIFACTS
    assert "status=complete" in capsys.readouterr().out


def test_cli_variant_without_reranker_exits_5_but_still_publishes(tmp_path):
    target = tmp_path / "b"
    assert cli.main(["run", "--variant", "B", "--output", str(target)]) == 5
    assert (target / "manifest.json").exists()


def test_cli_existing_output_exits_3(tmp_path):
    target = tmp_path / "exists"
    target.mkdir()
    assert cli.main(["run", "--output", str(target)]) == 3


def test_cli_tampered_dataset_exits_2(tmp_path, capsys):
    import shutil

    from app.evaluation.dataset import DEFAULT_DATASET_DIR

    copy = tmp_path / "ds"
    shutil.copytree(DEFAULT_DATASET_DIR, copy)
    (copy / "queries.jsonl").write_bytes((copy / "queries.jsonl").read_bytes() + b" ")
    assert (
        cli.main(["run", "--dataset", str(copy), "--output", str(tmp_path / "o")]) == 2
    )
    assert "hash mismatch" in capsys.readouterr().err


def test_cli_llm_mode_without_credentials_exits_2(tmp_path, monkeypatch, capsys):
    monkeypatch.setenv("LLM_API_KEY", "")
    monkeypatch.setenv("LLM_MODEL", "")
    monkeypatch.chdir(tmp_path)  # no .env here
    assert cli.main(["run", "--mode", "llm", "--output", str(tmp_path / "o")]) == 2
    assert "LLM_API_KEY" in capsys.readouterr().err


def test_cli_rejects_invalid_arguments():
    with pytest.raises(SystemExit):
        cli.main(["run", "--variant", "Z", "--output", "x"])
    with pytest.raises(SystemExit):
        cli.main([])


def test_cli_invalid_budget_exits_2(tmp_path):
    assert (
        cli.main(["run", "--max-requests", "0", "--output", str(tmp_path / "o")]) == 2
    )


def test_cli_resume_reuses_finished_cases(tmp_path, capsys):
    first = tmp_path / "first"
    assert cli.main(["run", "--split", "test", "--output", str(first)]) == 0
    second = tmp_path / "second"
    assert (
        cli.main(
            [
                "run",
                "--split",
                "test",
                "--output",
                str(second),
                "--resume-from",
                str(first / "observations.jsonl"),
            ]
        )
        == 0
    )
    manifest = json.loads((second / "manifest.json").read_text(encoding="utf-8"))
    assert len(manifest["resumed_case_ids"]) == manifest["cases_run"] == 10


def _score_inputs(tmp_path, result, *, extra_label=None):
    observations = tmp_path / "observations.jsonl"
    observations.write_text(
        "".join(
            json.dumps(o.to_dict(), ensure_ascii=False) + "\n"
            for o in result.observations
        ),
        encoding="utf-8",
    )
    answered = [
        o.case_id for o in result.observations if o.actual_outcome == "answered"
    ]
    rows = [f"{case},1,2" for case in answered[:2]]
    if extra_label:
        rows.append(f"{extra_label},1,1")
    labels = tmp_path / "labels.csv"
    labels.write_bytes(
        (
            "\ufeffcase_id,claims_supported,claims_total\n" + "\n".join(rows) + "\n"
        ).encode()
    )
    return observations, labels, answered


def test_score_rescores_observations_with_ai_proposed_labels(tmp_path, result):
    observations, labels, answered = _score_inputs(tmp_path, result)
    target = tmp_path / "scored"
    code = cli.main(
        [
            "score",
            "--observations",
            str(observations),
            "--labels",
            str(labels),
            "--label-source",
            "ai-proposed",
            "--output",
            str(target),
        ]
    )
    assert code == 0
    assert {p.name for p in target.iterdir()} == {
        "score_manifest.json",
        "metrics.json",
        "metrics.csv",
    }
    manifest = json.loads((target / "score_manifest.json").read_text(encoding="utf-8"))
    assert manifest["label_source"] == "ai-proposed"
    assert manifest["faithfulness_status"] == "proposed, not independently calibrated"
    assert manifest["labelled_answers"] == 2 and manifest["answered"] == len(answered)
    pooled = json.loads((target / "metrics.json").read_text(encoding="utf-8"))[
        "all (descriptive only)"
    ]
    assert pooled["faithfulness"]["numerator"] == 2
    assert pooled["faithfulness"]["denominator"] == 4
    # Only aggregates are published: no answer text leaks into the score.
    answer = next(o.answer for o in result.observations if o.case_id == answered[0])
    assert answer not in (target / "metrics.json").read_text(encoding="utf-8")


def test_score_rejects_unknown_cases_and_existing_output(tmp_path, result):
    observations, labels, _ = _score_inputs(tmp_path, result, extra_label="nope")
    args = [
        "score",
        "--observations",
        str(observations),
        "--labels",
        str(labels),
        "--label-source",
        "human",
        "--output",
    ]
    assert cli.main([*args, str(tmp_path / "out")]) == 3
    existing = tmp_path / "exists"
    existing.mkdir()
    observations, labels, _ = _score_inputs(tmp_path, result)
    assert cli.main([*args, str(existing)]) == 3
    with pytest.raises(SystemExit):
        cli.main(
            [*args[:-3], "--label-source", "guess", "--output", str(tmp_path / "x")]
        )
