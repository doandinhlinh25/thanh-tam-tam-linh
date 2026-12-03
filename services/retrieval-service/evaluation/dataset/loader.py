from __future__ import annotations

import json
from pathlib import Path
from typing import Any, TypeVar

from pydantic import ValidationError

from evaluation.dataset.models import (
    DATA_FILE_NAMES,
    AuthorizationCase,
    CorpusRecord,
    DatasetManifest,
    DocumentRecord,
    LoadedDataset,
    QrelRecord,
    QueryRecord,
    SplitDefinitions,
)

T = TypeVar("T")


class DatasetLoadError(ValueError):
    """Sanitized dataset parse/schema error with source location."""


def _no_duplicate_keys(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    result: dict[str, Any] = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate JSON object key")
        result[key] = value
    return result


def _parse_json(raw: bytes, source: str) -> Any:
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise DatasetLoadError(f"{source}: invalid UTF-8 at byte {exc.start}") from None
    try:
        return json.loads(text, object_pairs_hook=_no_duplicate_keys)
    except json.JSONDecodeError as exc:
        raise DatasetLoadError(
            f"{source}: invalid JSON at line {exc.lineno}, column {exc.colno}"
        ) from None
    except ValueError:
        raise DatasetLoadError(f"{source}: duplicate JSON object key") from None


def _validate_model(model_type: type[T], value: Any, source: str) -> T:
    try:
        return model_type.model_validate(value)
    except ValidationError as exc:
        first = exc.errors(include_input=False)[0]
        location = ".".join(str(part) for part in first["loc"]) or "<record>"
        raise DatasetLoadError(f"{source}: invalid schema at {location}: {first['msg']}") from None


def _jsonl(root: Path, filename: str, model_type: type[T]) -> tuple[T, ...]:
    path = root / filename
    if not path.is_file() or path.is_symlink():
        raise DatasetLoadError(f"{filename}: required regular file is missing")
    try:
        lines = path.read_bytes().decode("utf-8").splitlines()
    except UnicodeDecodeError as exc:
        raise DatasetLoadError(f"{filename}: invalid UTF-8 at byte {exc.start}") from None
    records = []
    for line_number, line in enumerate(lines, start=1):
        if not line.strip():
            raise DatasetLoadError(f"{filename}:{line_number}: blank JSONL lines are not allowed")
        value = _parse_json(line.encode("utf-8"), f"{filename}:{line_number}")
        if not isinstance(value, dict):
            raise DatasetLoadError(f"{filename}:{line_number}: expected a JSON object")
        records.append(_validate_model(model_type, value, f"{filename}:{line_number}"))
    if not records:
        raise DatasetLoadError(f"{filename}: at least one JSONL record is required")
    return tuple(records)


def load_dataset(dataset_dir: str | Path) -> LoadedDataset:
    root = Path(dataset_dir)
    if not root.is_dir() or root.is_symlink():
        raise DatasetLoadError("dataset directory is missing or is a symlink")
    manifest_path = root / "manifest.json"
    if not manifest_path.is_file() or manifest_path.is_symlink():
        raise DatasetLoadError("manifest.json: required regular file is missing")
    manifest = _validate_model(
        DatasetManifest, _parse_json(manifest_path.read_bytes(), "manifest.json"), "manifest.json"
    )

    loaded = {
        "documents": _jsonl(root, "documents.jsonl", DocumentRecord),
        "corpus": _jsonl(root, "corpus.jsonl", CorpusRecord),
        "queries": _jsonl(root, "queries.jsonl", QueryRecord),
        "qrels": _jsonl(root, "qrels.jsonl", QrelRecord),
        "authorization_cases": _jsonl(root, "authorization_cases.jsonl", AuthorizationCase),
    }
    for filename in DATA_FILE_NAMES:
        path = root / filename
        if not path.is_file() or path.is_symlink():
            raise DatasetLoadError(f"{filename}: required regular file is missing")
    splits = _validate_model(
        SplitDefinitions,
        _parse_json((root / "splits.json").read_bytes(), "splits.json"),
        "splits.json",
    )
    return LoadedDataset(
        root=root,
        manifest=manifest,
        documents=loaded["documents"],
        corpus=loaded["corpus"],
        queries=loaded["queries"],
        qrels=loaded["qrels"],
        authorization_cases=loaded["authorization_cases"],
        splits=splits,
    )
