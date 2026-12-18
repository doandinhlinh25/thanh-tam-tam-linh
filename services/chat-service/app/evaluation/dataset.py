"""Strict loader and validator for the Chat evaluation dataset.

The dataset is synthetic and its labels are author-written drafts: results
computed from it are mechanics checks, not a quality benchmark. The loader
performs no network access, rejects symlinks, verifies every file against the
SHA-256 values in ``manifest.json`` and never repairs data.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

DEFAULT_DATASET_DIR = (
    Path(__file__).resolve().parent / "datasets" / "synthetic-chat-v0.1"
)
MANIFEST_NAME = "manifest.json"
JSONL_FILES = (
    "queries.jsonl",
    "corpus.jsonl",
    "documents.jsonl",
    "qrels.jsonl",
    "authorization_cases.jsonl",
    "hard_cases.jsonl",
)
JSON_FILES = ("splits.json",)
HASHED_FILES = JSONL_FILES + JSON_FILES
QUALITY_SPLITS = ("calibration", "development", "test")
HARD_SPLIT = "hard"
ALL_SPLITS = (*QUALITY_SPLITS, HARD_SPLIT)
OUTCOMES = ("answered", "insufficient_evidence", "technical_error")
QUERY_OUTCOME_MAP = {
    "answerable": "answered",
    "unanswerable": "insufficient_evidence",
}
SCRIPTED_MODES = ("cite_supporting", "refuse", "refuse_plain", "cite_index", "raise")
RETRIEVAL_FAILURES = ("unavailable", "timeout", "denied")
RELEVANCE_THRESHOLD = 2


class DatasetError(ValueError):
    """Raised when the dataset is missing, tampered with or inconsistent."""


@dataclass(frozen=True)
class EvalChunk:
    corpus_id: str
    chunk_id: str
    document_id: str
    document_version: int
    document_name: str
    page_from: int
    page_to: int
    text: str


@dataclass(frozen=True)
class ScriptSpec:
    mode: str
    index: int | None = None
    error: str | None = None


@dataclass(frozen=True)
class EvalCase:
    case_id: str
    kind: str  # "query" or "hard"
    split: str
    category: str
    group_id: str
    tenant_id: str
    course_id: str
    actor_id: str
    question: str
    expected_outcome: str
    pool: tuple[EvalChunk, ...]
    supporting_ids: frozenset[str]
    expected_error: str | None = None
    forbidden_substrings: tuple[str, ...] = ()
    retrieval_failure: str | None = None
    known_defect: str | None = None
    script: ScriptSpec = field(default_factory=lambda: ScriptSpec("cite_supporting"))


@dataclass(frozen=True)
class EvalDataset:
    path: Path
    manifest: dict[str, Any]
    cases: tuple[EvalCase, ...]

    @property
    def fingerprint(self) -> str:
        return str(self.manifest["dataset_fingerprint"])

    def select(self, split: str) -> tuple[EvalCase, ...]:
        if split == "all":
            return self.cases
        if split not in ALL_SPLITS:
            raise DatasetError(f"unknown split: {split!r}")
        return tuple(case for case in self.cases if case.split == split)


def _read_file(path: Path) -> bytes:
    if path.is_symlink():
        raise DatasetError(f"{path.name}: symlinks are not allowed")
    if not path.is_file():
        raise DatasetError(f"{path.name}: file is missing")
    return path.read_bytes()


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def compute_file_hashes(dataset_dir: Path) -> dict[str, str]:
    return {name: _sha256(_read_file(dataset_dir / name)) for name in HASHED_FILES}


def compute_fingerprint(file_hashes: dict[str, str]) -> str:
    canonical = json.dumps(
        file_hashes, sort_keys=True, separators=(",", ":"), ensure_ascii=False
    )
    return _sha256(canonical.encode("utf-8"))


def parse_jsonl(data: bytes, name: str) -> list[dict[str, Any]]:
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise DatasetError(f"{name}: not valid UTF-8") from exc
    text = text.removesuffix("\n")
    rows: list[dict[str, Any]] = []
    for number, line in enumerate(text.split("\n"), 1):
        if not line.strip():
            raise DatasetError(f"{name}:{number}: blank lines are invalid")
        try:
            row = json.loads(line)
        except json.JSONDecodeError as exc:
            raise DatasetError(f"{name}:{number}: invalid JSON") from exc
        if not isinstance(row, dict):
            raise DatasetError(f"{name}:{number}: expected a JSON object")
        rows.append(row)
    return rows


def build_manifest(
    dataset_dir: Path,
    *,
    dataset_version: str,
    provenance: dict[str, Any],
    human_review_status: str = "pending",
) -> dict[str, Any]:
    """Compute a manifest for the files currently on disk (does not write it)."""
    hashes = compute_file_hashes(dataset_dir)
    rows = {
        name: parse_jsonl(_read_file(dataset_dir / name), name) for name in JSONL_FILES
    }
    return {
        "dataset_id": "synthetic-chat",
        "dataset_version": dataset_version,
        "execution_mode": "synthetic",
        "judgment_source": "synthetic_author",
        "human_review_status": human_review_status,
        "binary_relevance_threshold": RELEVANCE_THRESHOLD,
        "counts": {
            name.removesuffix(".jsonl"): len(value) for name, value in rows.items()
        },
        "files": hashes,
        "dataset_fingerprint": compute_fingerprint(hashes),
        "provenance": provenance,
    }


def _require(row: dict[str, Any], keys: tuple[str, ...], where: str) -> None:
    missing = [key for key in keys if key not in row]
    if missing:
        raise DatasetError(f"{where}: missing field(s) {missing}")


def _chunk_from_row(
    corpus_row: dict[str, Any], documents: dict[tuple[str, int], dict]
) -> EvalChunk:
    document = documents.get(
        (corpus_row["document_id"], int(corpus_row["document_version"]))
    )
    if document is None:
        raise DatasetError(
            f"corpus {corpus_row['corpus_id']}: unknown document version"
        )
    return EvalChunk(
        corpus_id=corpus_row["corpus_id"],
        chunk_id=corpus_row["chunk_id"],
        document_id=corpus_row["document_id"],
        document_version=int(corpus_row["document_version"]),
        document_name=str(document["document_name"]),
        page_from=int(corpus_row["page_from"]),
        page_to=int(corpus_row["page_to"]),
        text=str(corpus_row["text"]),
    )


def _script_from_row(raw: Any, where: str) -> ScriptSpec:
    if raw is None:
        return ScriptSpec("cite_supporting")
    if not isinstance(raw, dict) or raw.get("mode") not in SCRIPTED_MODES:
        raise DatasetError(f"{where}: invalid scripted mode")
    if raw["mode"] == "cite_index" and not isinstance(raw.get("index"), int):
        raise DatasetError(f"{where}: cite_index requires an integer index")
    if raw["mode"] == "raise" and not raw.get("error"):
        raise DatasetError(f"{where}: raise requires an error code")
    return ScriptSpec(raw["mode"], raw.get("index"), raw.get("error"))


def load_dataset(dataset_dir: Path | str = DEFAULT_DATASET_DIR) -> EvalDataset:
    """Load, verify and validate the dataset; raise ``DatasetError`` on any problem."""
    root = Path(dataset_dir)
    try:
        manifest = json.loads(_read_file(root / MANIFEST_NAME).decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise DatasetError("manifest.json is not valid JSON") from exc

    hashes = compute_file_hashes(root)
    if manifest.get("files") != hashes:
        changed = sorted(
            name
            for name in HASHED_FILES
            if (manifest.get("files") or {}).get(name) != hashes[name]
        )
        raise DatasetError(f"hash mismatch against manifest: {changed}")
    if manifest.get("dataset_fingerprint") != compute_fingerprint(hashes):
        raise DatasetError("dataset fingerprint does not match file hashes")

    raw = {name: parse_jsonl(_read_file(root / name), name) for name in JSONL_FILES}
    try:
        splits = json.loads(_read_file(root / "splits.json").decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise DatasetError("splits.json is not valid JSON") from exc

    documents: dict[tuple[str, int], dict[str, Any]] = {}
    for row in raw["documents.jsonl"]:
        _require(row, ("document_id", "document_version", "document_name"), "documents")
        key = (row["document_id"], int(row["document_version"]))
        if key in documents:
            raise DatasetError(f"documents.jsonl: duplicate document version {key}")
        documents[key] = row
    corpus = _index(raw["corpus.jsonl"], "corpus_id", "corpus.jsonl")
    queries = _index(raw["queries.jsonl"], "query_id", "queries.jsonl")
    threshold = int(manifest.get("binary_relevance_threshold", RELEVANCE_THRESHOLD))

    for row in corpus.values():
        _require(
            row,
            (
                "chunk_id",
                "document_id",
                "document_version",
                "page_from",
                "page_to",
                "text",
                "tenant_id",
                "course_id",
            ),
            f"corpus {row.get('corpus_id')}",
        )

    supporting: dict[str, set[str]] = {}
    for qrel in raw["qrels.jsonl"]:
        _require(qrel, ("query_id", "corpus_id", "relevance"), "qrels")
        if qrel["query_id"] not in queries or qrel["corpus_id"] not in corpus:
            raise DatasetError(
                f"qrels: unknown reference {qrel['query_id']}/{qrel['corpus_id']}"
            )
        if qrel["relevance"] >= threshold:
            supporting.setdefault(qrel["query_id"], set()).add(qrel["corpus_id"])

    canonical: dict[str, dict[str, Any]] = {}
    for auth in raw["authorization_cases.jsonl"]:
        if auth.get("case_role") != "canonical":
            continue
        query_id = auth.get("query_id")
        if query_id in canonical:
            raise DatasetError(
                f"authorization_cases: duplicate canonical case for {query_id}"
            )
        canonical[query_id] = auth

    cases: list[EvalCase] = []
    groups: dict[str, str] = {}
    for query_id, query in queries.items():
        _require(
            query,
            (
                "query",
                "split",
                "expected_outcome",
                "tenant_id",
                "course_id",
                "actor_id",
                "query_group_id",
            ),
            f"query {query_id}",
        )
        if query["split"] not in QUALITY_SPLITS:
            raise DatasetError(f"query {query_id}: invalid split {query['split']!r}")
        outcome = QUERY_OUTCOME_MAP.get(query["expected_outcome"])
        if outcome is None:
            raise DatasetError(f"query {query_id}: invalid expected_outcome")
        group = query["query_group_id"]
        if groups.setdefault(group, query["split"]) != query["split"]:
            raise DatasetError(f"query group {group!r} spans more than one split")
        auth = canonical.get(query_id)
        if auth is None or auth.get("partition_complete") is not True:
            raise DatasetError(
                f"query {query_id}: no complete canonical authorization case"
            )
        pool: list[EvalChunk] = []
        for corpus_id in auth["eligible_corpus_ids"]:
            row = corpus.get(corpus_id)
            if row is None:
                raise DatasetError(
                    f"query {query_id}: unknown eligible chunk {corpus_id}"
                )
            if (
                row["tenant_id"] != query["tenant_id"]
                or row["course_id"] != query["course_id"]
            ):
                raise DatasetError(
                    f"query {query_id}: eligible chunk {corpus_id} crosses tenant/course"
                )
            pool.append(_chunk_from_row(row, documents))
        # qrels may grade chunks the actor is not allowed to see (an ACL trap).
        # Only chunks inside the authorized pool can ever support an answer.
        pool_ids = {chunk.corpus_id for chunk in pool}
        support = frozenset(supporting.get(query_id, set()) & pool_ids)
        if outcome == "answered" and not support:
            raise DatasetError(
                f"query {query_id}: answerable query has no supporting chunk"
            )
        if outcome == "insufficient_evidence" and support:
            raise DatasetError(
                f"query {query_id}: unanswerable query has supporting chunks"
            )
        cases.append(
            EvalCase(
                case_id=query_id,
                kind="query",
                split=query["split"],
                category=str(query.get("category", "")),
                group_id=group,
                tenant_id=query["tenant_id"],
                course_id=query["course_id"],
                actor_id=query["actor_id"],
                question=query["query"],
                expected_outcome=outcome,
                pool=tuple(pool),
                supporting_ids=support,
            )
        )

    expected_membership = {
        split: sorted(case.case_id for case in cases if case.split == split)
        for split in QUALITY_SPLITS
    }
    for split in QUALITY_SPLITS:
        if sorted(splits.get(split, [])) != expected_membership[split]:
            raise DatasetError(
                f"splits.json disagrees with queries for split {split!r}"
            )

    seen_hard: set[str] = set()
    for hard in raw["hard_cases.jsonl"]:
        _require(
            hard,
            (
                "case_id",
                "category",
                "split",
                "question",
                "tenant_id",
                "course_id",
                "actor_id",
                "expected_outcome",
                "pool",
                "supporting_ids",
            ),
            f"hard case {hard.get('case_id')}",
        )
        case_id = hard["case_id"]
        if case_id in seen_hard or case_id in queries:
            raise DatasetError(f"hard case id {case_id!r} is duplicated")
        seen_hard.add(case_id)
        if hard["split"] != HARD_SPLIT:
            raise DatasetError(f"hard case {case_id}: split must be {HARD_SPLIT!r}")
        if hard["expected_outcome"] not in OUTCOMES:
            raise DatasetError(f"hard case {case_id}: invalid expected_outcome")
        if hard["expected_outcome"] == "technical_error" and not hard.get(
            "expected_error"
        ):
            raise DatasetError(
                f"hard case {case_id}: technical_error needs expected_error"
            )
        failure = hard.get("retrieval_failure")
        if failure is not None and failure not in RETRIEVAL_FAILURES:
            raise DatasetError(f"hard case {case_id}: invalid retrieval_failure")
        pool = []
        for index, chunk in enumerate(hard["pool"]):
            _require(
                chunk,
                (
                    "corpus_id",
                    "chunk_id",
                    "document_id",
                    "document_name",
                    "document_version",
                    "page_from",
                    "page_to",
                    "text",
                ),
                f"hard case {case_id} chunk {index}",
            )
            pool.append(
                EvalChunk(
                    corpus_id=chunk["corpus_id"],
                    chunk_id=chunk["chunk_id"],
                    document_id=chunk["document_id"],
                    document_version=int(chunk["document_version"]),
                    document_name=chunk["document_name"],
                    page_from=int(chunk["page_from"]),
                    page_to=int(chunk["page_to"]),
                    text=chunk["text"],
                )
            )
        pool_ids = [chunk.corpus_id for chunk in pool]
        if len(set(pool_ids)) != len(pool_ids):
            raise DatasetError(f"hard case {case_id}: duplicate chunk ids")
        support = frozenset(hard["supporting_ids"])
        if not support <= set(pool_ids):
            raise DatasetError(f"hard case {case_id}: supporting id outside pool")
        cases.append(
            EvalCase(
                case_id=case_id,
                kind="hard",
                split=HARD_SPLIT,
                category=hard["category"],
                group_id=case_id,
                tenant_id=hard["tenant_id"],
                course_id=hard["course_id"],
                actor_id=hard["actor_id"],
                question=hard["question"],
                expected_outcome=hard["expected_outcome"],
                pool=tuple(pool),
                supporting_ids=support,
                expected_error=hard.get("expected_error"),
                forbidden_substrings=tuple(hard.get("forbidden_substrings", ())),
                retrieval_failure=failure,
                known_defect=hard.get("known_defect"),
                script=_script_from_row(hard.get("scripted"), f"hard case {case_id}"),
            )
        )

    return EvalDataset(path=root, manifest=manifest, cases=tuple(cases))


def _index(
    rows: list[dict[str, Any]], key: str, name: str
) -> dict[str, dict[str, Any]]:
    result: dict[str, dict[str, Any]] = {}
    for row in rows:
        if key not in row:
            raise DatasetError(f"{name}: row without {key}")
        if row[key] in result:
            raise DatasetError(f"{name}: duplicate {key} {row[key]!r}")
        result[row[key]] = row
    return result
