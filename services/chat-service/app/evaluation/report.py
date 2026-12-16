"""Publish evaluation artifacts safely and describe the run honestly."""

from __future__ import annotations

import contextlib
import csv
import hashlib
import io
import json
import os
import platform
import re
import shutil
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from app.evaluation.config import PIPELINE_CONSTANTS, VARIANTS
from app.evaluation.metrics.summary import summarize
from app.evaluation.observation import TECHNICAL_ERROR, Observation
from app.evaluation.runner import RUN_ABORTED_BUDGET, RUN_NOT_RUN, RunResult

REPORT_SCHEMA = "chat-eval-report-v1"
SECRET_ENV_NAMES = ("LLM_API_KEY", "OPENAI_API_KEY", "LLM_API_ACCESS_TOKEN")
SECRET_PATTERNS = (
    re.compile(r"AIza[0-9A-Za-z_-]{20,}"),
    re.compile(r"\bAQ\.[0-9A-Za-z_-]{20,}"),
    re.compile(r"\bsk-[0-9A-Za-z_-]{20,}"),
    re.compile(r"Bearer\s+[0-9A-Za-z._~+/-]{20,}"),
)
MIN_SECRET_LENGTH = 8


class ReportError(RuntimeError):
    """Raised when artifacts cannot be published safely."""


def limitations(result: RunResult, observations: list[Observation]) -> list[str]:
    items = [
        (
            "The dataset is synthetic and its labels are author-written drafts; human "
            "review is pending. This is not a quality benchmark."
        ),
        (
            "Variant A uses a seeded pseudo-random order over the authorized pool, not "
            "a real dense retriever. A refusal caused by the supporting chunk falling "
            "outside the final top-K is a retrieval miss (see support_in_context_rate), "
            "not a generation failure."
        ),
        (
            "Recall, MRR and nDCG are not computed here; they belong to the retrieval "
            "evaluation owned by Người 3."
        ),
    ]
    if result.config.mode == "offline":
        items.append(
            "Offline mode uses a scripted LLM. It verifies pipeline mechanics (gate, "
            "parser, citation validation, refusal, error classification, metric "
            "arithmetic) and says nothing about answer quality. Its latencies are "
            "not representative."
        )
    else:
        items.append(
            "LLM mode is a single run against a rate-limited free-tier provider; "
            "model output is not perfectly deterministic. Fault-injection hard cases "
            "(provider errors, spoofed citation index) still use the scripted LLM."
        )
    unanswerable = sum(
        1 for o in observations if o.expected_outcome == "insufficient_evidence"
    )
    items.append(
        f"Only {unanswerable} unanswerable case(s) in this selection: false-answer "
        "rate and refusal accuracy rest on very small samples."
    )
    return items


def build_manifest(
    result: RunResult,
    *,
    dataset_manifest: dict[str, Any],
    git_sha: str,
    generated_at: datetime | None = None,
) -> dict[str, Any]:
    variants: dict[str, dict[str, Any]] = {}
    for name in VARIANTS:
        if name == result.config.variant:
            variants[name] = {
                "status": "not_run" if result.run_status == RUN_NOT_RUN else "ran",
                "reason": result.status_reason,
            }
        else:
            variants[name] = {
                "status": "not_run",
                "reason": (
                    "not selected for this invocation"
                    if name == "A"
                    else "reranker unavailable: no reranker has been delivered "
                    "(owner: Người 3)"
                ),
            }
    return {
        "report_schema": REPORT_SCHEMA,
        "generated_at": (generated_at or datetime.now(UTC)).isoformat(),
        "git_sha": git_sha,
        "python": platform.python_version(),
        "dataset": {
            "id": dataset_manifest.get("dataset_id"),
            "version": dataset_manifest.get("dataset_version"),
            "fingerprint": result.dataset_fingerprint,
            "execution_mode": dataset_manifest.get("execution_mode"),
            "judgment_source": dataset_manifest.get("judgment_source"),
            "human_review_status": dataset_manifest.get("human_review_status"),
        },
        "config": result.config.to_dict(),
        "pipeline_constants": PIPELINE_CONSTANTS,
        "run_status": result.run_status,
        "status_reason": result.status_reason,
        "variants": variants,
        "reranker_version": result.reranker_version,
        "llm_usage": result.llm_usage,
        "resumed_case_ids": result.resumed_case_ids,
        "cases_run": len(result.observations),
    }


def flatten_summary(summary: dict[str, dict]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for cohort, metrics in summary.items():
        for name, value in metrics.items():
            if name == "latency":
                for stage, stats in value.items():
                    for key in ("n", "p50", "p95"):
                        rows.append(_row(cohort, f"latency.{stage}.{key}", stats[key]))
            elif isinstance(value, dict) and "value" in value and "reason" in value:
                rows.append(
                    {
                        "cohort": cohort,
                        "metric": name,
                        "value": value["value"],
                        "numerator": value["numerator"],
                        "denominator": value["denominator"],
                        "reason": value["reason"] or "",
                    }
                )
            elif isinstance(value, dict):
                for key, count in value.items():
                    rows.append(_row(cohort, f"{name}.{key}", count))
            else:
                rows.append(_row(cohort, name, value))
    return rows


def _row(cohort: str, metric: str, value: Any) -> dict[str, Any]:
    return {
        "cohort": cohort,
        "metric": metric,
        "value": value,
        "numerator": "",
        "denominator": "",
        "reason": "",
    }


def _csv(rows: list[dict[str, Any]], fields: list[str]) -> str:
    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, fieldnames=fields, lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
    return buffer.getvalue()


def error_analysis(result: RunResult, manifest: dict[str, Any]) -> str:
    rows = result.observations
    lines = [
        "# Error analysis (auto-generated skeleton)",
        "",
        (
            f"- Variant: `{result.config.variant}`, mode: `{result.config.mode}`, "
            f"split: `{result.config.split}`, seed: `{result.config.seed}`"
        ),
        (
            f"- Dataset: `{manifest['dataset']['id']}` v{manifest['dataset']['version']} "
            f"(`{result.dataset_fingerprint[:16]}…`, human review: "
            f"{manifest['dataset']['human_review_status']})"
        ),
        f"- Run status: `{result.run_status}`"
        + (f" ({result.status_reason})" if result.status_reason else ""),
        "",
        "## Variant status",
        "",
    ]
    for name, info in manifest["variants"].items():
        reason = f" — {info['reason']}" if info["reason"] else ""
        lines.append(f"- **{name}**: {info['status']}{reason}")
    lines += ["", "## Cases whose outcome differs from the label", ""]
    mismatches = [o for o in rows if not o.outcome_matches]
    if not mismatches:
        lines.append("None.")
    else:
        lines += [
            "| case | category | expected | actual | error | support in context | known defect |",
            "| --- | --- | --- | --- | --- | --- | --- |",
        ]
        for o in mismatches:
            lines.append(
                f"| {o.case_id} | {o.category} | {o.expected_outcome} | "
                f"{o.actual_outcome} | {o.error_code or ''} | "
                f"{'' if o.support_in_context is None else o.support_in_context} | "
                f"{o.known_defect or ''} |"
            )
    technical = [o for o in rows if o.actual_outcome == TECHNICAL_ERROR]
    lines += ["", "## Technical errors", ""]
    if not technical:
        lines.append("None.")
    else:
        for o in technical:
            lines.append(
                f"- {o.case_id} ({o.category}): `{o.error_code}`"
                + (" — expected" if o.outcome_matches else " — UNEXPECTED")
            )
    lines += ["", "## Limitations", ""]
    lines += [f"- {text}" for text in limitations(result, rows)]
    lines += [
        "",
        "## Human analysis",
        "",
        (
            "_To be written by the reviewer after reading `observations.jsonl`: root "
            "causes, whether each mismatch is a data, retrieval, generation or "
            "pipeline problem, and follow-ups._"
        ),
        "",
    ]
    return "\n".join(lines)


def labels_template(rows: list[Observation], questions: dict[str, str]) -> str:
    out = [
        {
            "case_id": o.case_id,
            "question": questions.get(o.case_id, ""),
            "answer": o.answer.replace("\n", " "),
            "claims_supported": "",
            "claims_total": "",
        }
        for o in rows
        if o.actual_outcome == "answered"
    ]
    return _csv(
        out, ["case_id", "question", "answer", "claims_supported", "claims_total"]
    )


def credential_environment() -> dict[str, str]:
    """Process environment plus credentials that only live in ``.env``.

    pydantic-settings reads ``.env`` without exporting it to ``os.environ``, so
    the secret scan must consult ``Settings`` too, otherwise a key configured
    only in ``.env`` would be invisible to it.
    """
    env = dict(os.environ)
    # Scanning must never block on config errors, so any failure is ignored.
    with contextlib.suppress(Exception):
        from app.core.config import Settings, secret_value

        settings = Settings()
        for name in SECRET_ENV_NAMES:
            raw = secret_value(getattr(settings, name, ""))
            if raw and not env.get(name):
                env[name] = raw
    return env


def secret_findings(
    texts: dict[str, str], environ: dict[str, str] | None = None
) -> list[str]:
    env = os.environ if environ is None else environ
    sentinels = [
        value.strip()
        for name in SECRET_ENV_NAMES
        if (value := env.get(name)) and len(value.strip()) >= MIN_SECRET_LENGTH
    ]
    findings: list[str] = []
    for artifact, text in texts.items():
        if any(secret in text for secret in sentinels):
            findings.append(f"{artifact}: contains a configured credential value")
        for pattern in SECRET_PATTERNS:
            if pattern.search(text):
                findings.append(
                    f"{artifact}: matches credential pattern {pattern.pattern[:12]}…"
                )
    return findings


def publish_report(
    result: RunResult,
    output: Path | str,
    *,
    dataset_manifest: dict[str, Any],
    questions: dict[str, str],
    git_sha: str = "unknown",
    labels: dict[str, tuple[int, int]] | None = None,
    environ: dict[str, str] | None = None,
) -> Path:
    """Write the artifact set to a new absolute path; never overwrite."""
    target = Path(output)
    if not target.is_absolute():
        raise ReportError("output path must be absolute")
    if target.exists():
        raise ReportError(f"output path already exists: {target}")
    if not target.parent.is_dir():
        raise ReportError(f"output parent does not exist: {target.parent}")

    manifest = build_manifest(
        result, dataset_manifest=dataset_manifest, git_sha=git_sha
    )
    summary = summarize(result.observations, labels) if result.observations else {}
    artifacts = {
        "manifest.json": json.dumps(
            manifest, indent=2, sort_keys=True, ensure_ascii=False
        )
        + "\n",
        "observations.jsonl": "".join(
            json.dumps(o.to_dict(), sort_keys=True, ensure_ascii=False) + "\n"
            for o in result.observations
        ),
        "metrics.json": json.dumps(
            summary, indent=2, sort_keys=True, ensure_ascii=False
        )
        + "\n",
        "metrics.csv": _csv(
            flatten_summary(summary),
            ["cohort", "metric", "value", "numerator", "denominator", "reason"],
        ),
        "error_analysis.md": error_analysis(result, manifest),
        "faithfulness_labels_template.csv": labels_template(
            result.observations, questions
        ),
    }
    findings = secret_findings(
        artifacts, credential_environment() if environ is None else environ
    )
    if findings:
        raise ReportError(
            "refusing to publish, credential-like content found: " + "; ".join(findings)
        )

    staging = target.parent / f".{target.name}.staging-{os.getpid()}"
    try:
        staging.mkdir()
        for name, text in artifacts.items():
            (staging / name).write_text(text, encoding="utf-8", newline="\n")
        os.rename(staging, target)
    except Exception:
        shutil.rmtree(staging, ignore_errors=True)
        raise
    return target


SCORE_SCHEMA = "chat-eval-score-v1"
LABEL_SOURCES = ("human", "ai-proposed")


def _write_new_directory(target: Path, artifacts: dict[str, str]) -> Path:
    if not target.is_absolute():
        raise ReportError("output path must be absolute")
    if target.exists():
        raise ReportError(f"output path already exists: {target}")
    if not target.parent.is_dir():
        raise ReportError(f"output parent does not exist: {target.parent}")
    staging = target.parent / f".{target.name}.staging-{os.getpid()}"
    try:
        staging.mkdir()
        for name, text in artifacts.items():
            (staging / name).write_text(text, encoding="utf-8", newline="\n")
        os.rename(staging, target)
    except Exception:
        shutil.rmtree(staging, ignore_errors=True)
        raise
    return target


def publish_scores(
    observations: list[Observation],
    labels: dict[str, tuple[int, int]],
    output: Path | str,
    *,
    observations_bytes: bytes,
    labels_bytes: bytes,
    label_source: str,
    git_sha: str = "unknown",
    environ: dict[str, str] | None = None,
) -> Path:
    """Re-score an earlier run with faithfulness labels, without calling an LLM.

    Only aggregate metrics and provenance are written; answers and questions
    stay in the source observations. ``label_source`` records whether the
    labels came from a person or were proposed by an AI reviewer.
    """
    if label_source not in LABEL_SOURCES:
        raise ReportError(f"label source must be one of {', '.join(LABEL_SOURCES)}")
    if not observations:
        raise ReportError("observations are empty")
    answered = {o.case_id for o in observations if o.actual_outcome == "answered"}
    unknown = sorted(set(labels) - {o.case_id for o in observations})
    if unknown:
        raise ReportError(
            "labels name cases missing from observations: " + ", ".join(unknown)
        )
    summary = summarize(observations, labels)
    manifest = {
        "schema": SCORE_SCHEMA,
        "generated_at": datetime.now(UTC).isoformat(),
        "git_sha": git_sha,
        "label_source": label_source,
        "faithfulness_status": (
            "measured"
            if label_source == "human"
            else "proposed, not independently calibrated"
        ),
        "observations_sha256": hashlib.sha256(observations_bytes).hexdigest(),
        "labels_sha256": hashlib.sha256(labels_bytes).hexdigest(),
        "cases": len(observations),
        "answered": len(answered),
        "labelled_answers": len(set(labels) & answered),
        "variants": sorted({o.variant for o in observations}),
        "models": sorted({o.model for o in observations if o.model}),
    }
    artifacts = {
        "score_manifest.json": json.dumps(
            manifest, indent=2, sort_keys=True, ensure_ascii=False
        )
        + "\n",
        "metrics.json": json.dumps(
            summary, indent=2, sort_keys=True, ensure_ascii=False
        )
        + "\n",
        "metrics.csv": _csv(
            flatten_summary(summary),
            ["cohort", "metric", "value", "numerator", "denominator", "reason"],
        ),
    }
    findings = secret_findings(
        artifacts, credential_environment() if environ is None else environ
    )
    if findings:
        raise ReportError(
            "refusing to publish, credential-like content found: " + "; ".join(findings)
        )
    return _write_new_directory(Path(output), artifacts)


__all__ = [
    "LABEL_SOURCES",
    "RUN_ABORTED_BUDGET",
    "ReportError",
    "build_manifest",
    "publish_report",
    "publish_scores",
]
