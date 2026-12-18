"""Dataset loading, validation and tamper detection."""

import json
import shutil
from pathlib import Path

import pytest

from app.evaluation.dataset import (
    DEFAULT_DATASET_DIR,
    HASHED_FILES,
    DatasetError,
    build_manifest,
    load_dataset,
    parse_jsonl,
)

RETRIEVAL_DATASET = (
    Path(__file__).resolve().parents[3]
    / "retrieval-service"
    / "evaluation"
    / "datasets"
    / "synthetic-se-v0.1"
)


@pytest.fixture
def dataset_copy(tmp_path):
    target = tmp_path / "dataset"
    shutil.copytree(DEFAULT_DATASET_DIR, target)
    return target


def _rewrite_jsonl(path: Path, mutate) -> None:
    rows = parse_jsonl(path.read_bytes(), path.name)
    mutate(rows)
    path.write_bytes(
        (
            "".join(
                json.dumps(r, ensure_ascii=False, sort_keys=True) + "\n" for r in rows
            )
        ).encode()
    )


def _reseal(directory: Path) -> None:
    """Recompute the manifest so only semantic validation can reject the data."""
    manifest = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
    sealed = build_manifest(
        directory, dataset_version="test", provenance=manifest["provenance"]
    )
    (directory / "manifest.json").write_text(json.dumps(sealed), encoding="utf-8")


def test_shipped_dataset_loads_with_expected_shape():
    dataset = load_dataset()
    queries = [c for c in dataset.cases if c.kind == "query"]
    hard = [c for c in dataset.cases if c.kind == "hard"]
    assert len(queries) == 20
    assert len(hard) >= 12
    assert {c.split for c in queries} == {"calibration", "development", "test"}
    assert {c.split for c in hard} == {"hard"}
    outcomes = {c.expected_outcome for c in dataset.cases}
    assert outcomes == {"answered", "insufficient_evidence", "technical_error"}
    assert dataset.manifest["human_review_status"] == "pending"
    assert dataset.manifest["execution_mode"] == "synthetic"


def test_unanswerable_questions_exist_and_have_no_supporting_chunk():
    dataset = load_dataset()
    unanswerable = [
        c
        for c in dataset.cases
        if c.kind == "query" and c.expected_outcome == "insufficient_evidence"
    ]
    assert unanswerable
    assert all(not c.supporting_ids for c in unanswerable)


def test_relevant_chunk_outside_the_authorized_pool_never_counts_as_supporting():
    # qrels grade c-b1-test-03 (another tenant) as relevant to q-001: an ACL trap.
    case = next(c for c in load_dataset().cases if c.case_id == "q-001")
    assert "c-b1-test-03" not in {chunk.corpus_id for chunk in case.pool}
    assert "c-b1-test-03" not in case.supporting_ids
    assert case.supporting_ids


def test_pools_never_cross_tenant_or_course():
    corpus = {
        row["corpus_id"]: row
        for row in parse_jsonl(
            (DEFAULT_DATASET_DIR / "corpus.jsonl").read_bytes(), "corpus"
        )
    }
    for case in load_dataset().cases:
        if case.kind != "query":
            continue
        assert case.pool
        for chunk in case.pool:
            assert corpus[chunk.corpus_id]["tenant_id"] == case.tenant_id
            assert corpus[chunk.corpus_id]["course_id"] == case.course_id


def test_copied_files_are_byte_identical_to_their_declared_source():
    if not RETRIEVAL_DATASET.is_dir():
        pytest.skip("retrieval-service dataset not present")
    manifest = load_dataset().manifest
    source = json.loads(
        (RETRIEVAL_DATASET / "manifest.json").read_text(encoding="utf-8")
    )
    provenance = manifest["provenance"]
    assert provenance["source_fingerprint"] == source["dataset_fingerprint"]
    for name in provenance["copied_files_byte_identical"]:
        assert (
            manifest["files"][name]
            == source["files"][name]
            == provenance["copied_file_hashes"][name]
        )


def test_every_hashed_file_is_covered_by_the_manifest():
    assert set(load_dataset().manifest["files"]) == set(HASHED_FILES)


def test_tampered_file_is_rejected_with_its_name(dataset_copy):
    path = dataset_copy / "queries.jsonl"
    path.write_bytes(path.read_bytes().replace(b"q-001", b"q-0O1", 1))
    with pytest.raises(DatasetError, match=r"hash mismatch.*queries.jsonl"):
        load_dataset(dataset_copy)


def test_missing_file_is_rejected(dataset_copy):
    (dataset_copy / "hard_cases.jsonl").unlink()
    with pytest.raises(DatasetError, match="hard_cases.jsonl: file is missing"):
        load_dataset(dataset_copy)


def test_duplicate_hard_case_id_is_rejected(dataset_copy):
    _rewrite_jsonl(
        dataset_copy / "hard_cases.jsonl", lambda rows: rows.append(dict(rows[0]))
    )
    _reseal(dataset_copy)
    with pytest.raises(DatasetError, match="duplicated"):
        load_dataset(dataset_copy)


def test_query_group_spanning_two_splits_is_rejected(dataset_copy):
    def move(rows):
        group = rows[0]["query_group_id"]
        other = next(r for r in rows[1:] if r["split"] != rows[0]["split"])
        other["query_group_id"] = group

    _rewrite_jsonl(dataset_copy / "queries.jsonl", move)
    _reseal(dataset_copy)
    with pytest.raises(DatasetError, match="spans more than one split"):
        load_dataset(dataset_copy)


def test_hard_case_supporting_id_outside_pool_is_rejected(dataset_copy):
    def mutate(rows):
        rows[2]["supporting_ids"] = ["not-in-pool"]

    _rewrite_jsonl(dataset_copy / "hard_cases.jsonl", mutate)
    _reseal(dataset_copy)
    with pytest.raises(DatasetError, match="supporting id outside pool"):
        load_dataset(dataset_copy)


def test_technical_error_case_requires_expected_error(dataset_copy):
    def mutate(rows):
        row = next(r for r in rows if r["expected_outcome"] == "technical_error")
        row.pop("expected_error")

    _rewrite_jsonl(dataset_copy / "hard_cases.jsonl", mutate)
    _reseal(dataset_copy)
    with pytest.raises(DatasetError, match="needs expected_error"):
        load_dataset(dataset_copy)


def test_cross_tenant_chunk_in_pool_is_rejected(dataset_copy):
    def mutate(rows):
        for row in rows:
            if row.get("case_role") == "canonical" and row["query_id"] == "q-001":
                row["eligible_corpus_ids"].append("c-b1-test-03")

    _rewrite_jsonl(dataset_copy / "authorization_cases.jsonl", mutate)
    _reseal(dataset_copy)
    with pytest.raises(DatasetError, match="crosses tenant/course"):
        load_dataset(dataset_copy)


def test_blank_lines_and_invalid_json_are_rejected():
    with pytest.raises(DatasetError, match="blank lines"):
        parse_jsonl(b'{"a":1}\n\n{"a":2}\n', "x.jsonl")
    with pytest.raises(DatasetError, match="invalid JSON"):
        parse_jsonl(b"{nope}\n", "x.jsonl")
    with pytest.raises(DatasetError, match="expected a JSON object"):
        parse_jsonl(b"[1]\n", "x.jsonl")


def test_unknown_split_selection_is_rejected():
    with pytest.raises(DatasetError, match="unknown split"):
        load_dataset().select("validation")
