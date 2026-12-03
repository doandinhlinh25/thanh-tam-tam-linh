from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

from evaluation.runner.config import GENERATOR_VERSION, RunConfig
from evaluation.runner.models import EvaluationCase


def canonical_json_bytes(value: Any) -> bytes:
    return json.dumps(
        value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False
    ).encode("utf-8")


def source_manifest(service_root: Path) -> tuple[dict[str, str], str]:
    roots = (
        service_root / "evaluation" / "dataset",
        service_root / "evaluation" / "metrics",
        service_root / "evaluation" / "runner",
    )
    files: dict[str, str] = {}
    for root in roots:
        for path in root.rglob("*.py"):
            if "__pycache__" in path.parts:
                continue
            relative = path.relative_to(service_root).as_posix()
            files[relative] = hashlib.sha256(path.read_bytes()).hexdigest()
    included_files = (
        service_root / "evaluation" / "__init__.py",
        service_root / "evaluation" / "cli.py",
        service_root / "pyproject.toml",
        service_root / "uv.lock",
    )
    for path in included_files:
        if path.is_file():
            files[path.relative_to(service_root).as_posix()] = hashlib.sha256(
                path.read_bytes()
            ).hexdigest()
    entries = [{"path": name, "sha256": files[name]} for name in sorted(files)]
    return files, hashlib.sha256(canonical_json_bytes(entries)).hexdigest()


def experiment_fingerprint(
    *,
    dataset_id: str,
    dataset_version: str,
    dataset_schema_version: str,
    dataset_fingerprint: str,
    config: RunConfig,
    cases: tuple[EvaluationCase, ...],
    source_fingerprint: str,
) -> str:
    payload = {
        "experiment_schema": "eval-experiment-v1",
        "dataset": {
            "id": dataset_id,
            "version": dataset_version,
            "schema_version": dataset_schema_version,
            "fingerprint": dataset_fingerprint,
        },
        "configuration": config.stable_dict(),
        "generator_version": GENERATOR_VERSION,
        "case_plan": [case.case_id for case in cases],
        "source_fingerprint": source_fingerprint,
        "metric_semantics": "retrieval-metrics-v1",
    }
    return hashlib.sha256(canonical_json_bytes(payload)).hexdigest()
