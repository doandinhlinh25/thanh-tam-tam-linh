from __future__ import annotations

import shutil
from dataclasses import replace
from pathlib import Path

import pytest
from pydantic import ValidationError

from evaluation.dataset.loader import DatasetLoadError, load_dataset
from evaluation.dataset.models import QrelRecord
from evaluation.dataset.validator import DatasetValidationError, validate_dataset

DATASET = Path(__file__).parents[2] / "evaluation" / "datasets" / "synthetic-se-v0.1"


def loaded():
    return load_dataset(DATASET)


def test_canonical_dataset_is_structurally_valid_and_fingerprint_is_repeatable():
    first = validate_dataset(loaded())
    second = validate_dataset(loaded())

    assert first.dataset_id == "synthetic-se"
    assert first.dataset_version == "0.1.0"
    assert (first.document_count, first.corpus_count, first.query_count) == (13, 45, 20)
    assert first.authorization_case_count == 29
    assert first.judgment_completeness == "partial"
    assert first.human_review_status == "pending"
    assert first.dataset_fingerprint == second.dataset_fingerprint
    assert first.split_counts == {"calibration": 4, "development": 6, "test": 10}
    assert first.canonical_eligible_pairs == 200
    assert 0 < first.canonical_judged_pair_coverage < 1


def test_dataset_has_required_tenants_courses_scenarios_and_draft_qrels():
    dataset = loaded()
    assert {item.tenant_id for item in dataset.corpus} == {"tenant-a", "tenant-b"}
    courses = {}
    for item in dataset.corpus:
        courses.setdefault(item.tenant_id, set()).add(item.course_id)
    assert all(len(value) == 2 for value in courses.values())
    assert {case.scenario for case in dataset.authorization_cases} >= {
        "valid_course_access",
        "cross_tenant_access_denied",
        "cross_course_access_denied",
        "restricted_document_excluded",
        "deleted_document_excluded",
        "unpublished_document_excluded",
        "not_ready_document_excluded",
        "stale_document_version_excluded",
        "revoked_membership_denied",
        "revoked_course_access_denied",
    }
    assert all(qrel.review_status == "draft" for qrel in dataset.qrels)
    assert all(qrel.judgment_source == "synthetic_author" for qrel in dataset.qrels)


def test_loader_rejects_missing_directory_and_required_file(tmp_path: Path):
    with pytest.raises(DatasetLoadError, match="directory"):
        load_dataset(tmp_path / "missing")
    copied = tmp_path / "dataset"
    shutil.copytree(DATASET, copied)
    (copied / "queries.jsonl").unlink()
    with pytest.raises(DatasetLoadError, match="queries.jsonl"):
        load_dataset(copied)


@pytest.mark.parametrize(
    ("filename", "payload", "message"),
    [
        ("queries.jsonl", b"{broken}\n", "invalid JSON"),
        ("queries.jsonl", b"\xff\xfe", "invalid UTF-8"),
        ("queries.jsonl", b'{"query_id":"q","query_id":"q"}\n', "duplicate JSON"),
        ("queries.jsonl", b"\n", "blank JSONL"),
        ("queries.jsonl", b"[]\n", "expected a JSON object"),
    ],
)
def test_loader_rejects_malformed_jsonl(
    tmp_path: Path, filename: str, payload: bytes, message: str
):
    copied = tmp_path / "dataset"
    shutil.copytree(DATASET, copied)
    (copied / filename).write_bytes(payload)
    with pytest.raises(DatasetLoadError, match=message):
        load_dataset(copied)


def test_strict_qrel_schema_rejects_bool_string_and_out_of_range_grades():
    base = {
        "query_id": "q-001",
        "corpus_id": "c-a1-arch-01",
        "judgment_source": "synthetic_author",
        "review_status": "draft",
        "rationale": "A synthetic rationale.",
    }
    for grade in (True, "3", 4, -1):
        with pytest.raises(ValidationError):
            QrelRecord.model_validate({**base, "relevance": grade})


def test_content_hash_and_page_range_are_validated_at_model_boundary():
    source = next(item for item in loaded().corpus if item.corpus_id == "c-a1-arch-01")
    with pytest.raises(ValidationError):
        type(source).model_validate({**source.model_dump(), "page_to": source.page_from - 1})
    with pytest.raises(ValidationError):
        type(source).model_validate({**source.model_dump(), "content_sha256": "0" * 64})


def test_manifest_hash_mismatch_is_reported_without_repair(tmp_path: Path):
    copied = tmp_path / "dataset"
    shutil.copytree(DATASET, copied)
    target = copied / "corpus.jsonl"
    target.write_bytes(target.read_bytes().rstrip(b"\n") + b"  \n")
    before = (copied / "manifest.json").read_bytes()
    with pytest.raises(DatasetValidationError, match="hash mismatch"):
        validate_dataset(load_dataset(copied))
    assert (copied / "manifest.json").read_bytes() == before


def test_duplicate_source_identity_is_rejected():
    dataset = loaded()
    duplicate = dataset.corpus[0].model_copy(update={"corpus_id": "c-duplicate"})
    broken = replace(dataset, corpus=dataset.corpus + (duplicate,))
    with pytest.raises(DatasetValidationError, match="duplicate source identity"):
        validate_dataset(broken)


def test_cross_tenant_eligible_candidate_is_rejected():
    dataset = loaded()
    case = next(
        case for case in dataset.authorization_cases if case.case_id == "auth-q-001-canonical"
    )
    forged = case.model_copy(
        update={
            "eligible_corpus_ids": [*case.eligible_corpus_ids, "c-b1-test-01"],
            "forbidden_corpus_ids": [x for x in case.forbidden_corpus_ids if x != "c-b1-test-01"],
        }
    )
    changed_cases = tuple(
        forged if item.case_id == case.case_id else item for item in dataset.authorization_cases
    )
    with pytest.raises(DatasetValidationError, match="eligible set violates"):
        validate_dataset(replace(dataset, authorization_cases=changed_cases))


def test_query_requires_one_canonical_case_with_exact_context():
    dataset = loaded()
    canonical = next(case for case in dataset.authorization_cases if case.case_role == "canonical")
    changed = canonical.model_copy(update={"course_id": "course-a2"})
    cases = tuple(
        changed if item.case_id == canonical.case_id else item
        for item in dataset.authorization_cases
    )
    with pytest.raises(DatasetValidationError, match="context does not match"):
        validate_dataset(replace(dataset, authorization_cases=cases))


def test_unanswerable_query_requires_exhaustive_eligible_nonrelevant_judgments():
    dataset = loaded()
    target = next(q for q in dataset.queries if q.query_id == "q-010")
    qrels = tuple(
        q
        for q in dataset.qrels
        if not (q.query_id == target.query_id and q.corpus_id == "c-a2-req-01")
    )
    with pytest.raises(DatasetValidationError, match="lacks exhaustive eligible qrels"):
        validate_dataset(replace(dataset, qrels=qrels))


def test_answerable_query_requires_known_eligible_relevant_evidence():
    dataset = loaded()
    qrels = tuple(
        q.model_copy(update={"relevance": 1})
        if q.query_id == "q-001" and q.corpus_id.startswith("c-a1-")
        else q
        for q in dataset.qrels
    )
    with pytest.raises(DatasetValidationError, match="lacks eligible relevant evidence"):
        validate_dataset(replace(dataset, qrels=qrels))


def test_split_group_leakage_is_rejected():
    dataset = loaded()
    q1 = next(q for q in dataset.queries if q.query_id == "q-001")
    q2 = next(q for q in dataset.queries if q.query_id == "q-003")
    changed = tuple(
        item.model_copy(update={"query_group_id": "shared-leak"})
        if item.query_id in {q1.query_id, q2.query_id}
        else item
        for item in dataset.queries
    )
    with pytest.raises(DatasetValidationError, match="query group leakage"):
        validate_dataset(replace(dataset, queries=changed))
