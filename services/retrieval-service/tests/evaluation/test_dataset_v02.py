"""Checks for synthetic-se v0.2, which adds the adjudicated Vietnamese L08 review."""

from __future__ import annotations

import json
from dataclasses import replace
from pathlib import Path

import pytest
from pydantic import ValidationError

from evaluation.dataset.loader import load_dataset
from evaluation.dataset.models import DatasetManifest, QrelRecord
from evaluation.dataset.validator import DatasetValidationError, validate_dataset
from evaluation.runner.executor import EXPECTED_DATASET_FINGERPRINT

ROOT = Path(__file__).parents[2] / "evaluation" / "datasets"
V01 = ROOT / "synthetic-se-v0.1"
V02 = ROOT / "synthetic-se-v0.2"
V02_FINGERPRINT = "64de87496d43dafe847e9d5038ca43a222e3ca71cbd41ddaee6cf8a0b323de5a"
VI_QUERIES = {
    "vi-001",
    "vi-003",
    "vi-009",
    "vi-010",
    "vi-012",
    "vi-013",
    "vi-015",
    "vi-018",
    "vi-020",
}
HUMAN_BASE = {
    "query_id": "vi-001",
    "corpus_id": "c-a1-arch-01",
    "relevance": 3,
    "judgment_source": "human_adjudicated",
    "review_status": "adjudicated",
    "rationale": "Trang 1: trả lời trực tiếp.",
    "hard_negative": False,
    "reviewer": "Thanh Tâm",
    "reviewed_on": "2026-12-21",
}


def test_v02_is_valid_and_leaves_the_frozen_v01_dataset_untouched():
    summary = validate_dataset(load_dataset(V02))

    assert summary.dataset_version == "0.2.0"
    assert summary.dataset_fingerprint == V02_FINGERPRINT
    assert (summary.query_count, summary.qrel_count, summary.authorization_case_count) == (
        29,
        168,
        38,
    )
    assert summary.split_counts == {"calibration": 5, "development": 8, "test": 16}
    assert summary.human_review_status == "partial"
    assert validate_dataset(load_dataset(V01)).dataset_fingerprint == EXPECTED_DATASET_FINGERPRINT


@pytest.mark.parametrize("name", ["queries.jsonl", "qrels.jsonl", "authorization_cases.jsonl"])
def test_v02_appends_to_the_v01_records_byte_for_byte(name):
    assert (V02 / name).read_bytes().startswith((V01 / name).read_bytes())


@pytest.mark.parametrize("name", ["documents.jsonl", "corpus.jsonl"])
def test_v02_reuses_the_v01_corpus(name):
    assert (V02 / name).read_bytes() == (V01 / name).read_bytes()


def test_every_eligible_vietnamese_pair_has_one_adjudicated_human_judgment():
    dataset = load_dataset(V02)
    human = [qrel for qrel in dataset.qrels if qrel.judgment_source == "human_adjudicated"]
    canonical = {
        case.query_id: set(case.eligible_corpus_ids)
        for case in dataset.authorization_cases
        if case.case_role == "canonical"
    }

    assert len(human) == 90
    assert {qrel.query_id for qrel in human} == VI_QUERIES
    for query_id in VI_QUERIES:
        judged = {qrel.corpus_id for qrel in human if qrel.query_id == query_id}
        assert judged == canonical[query_id]
    assert all(qrel.reviewer and qrel.reviewed_on == "2026-12-21" for qrel in human)
    assert not any(qrel.hard_negative and qrel.relevance >= 2 for qrel in human)


def test_adjudicated_decisions_are_recorded():
    dataset = load_dataset(V02)
    grade = {
        (qrel.query_id, qrel.corpus_id): qrel.relevance
        for qrel in dataset.qrels
        if qrel.judgment_source == "human_adjudicated"
    }
    queries = {query.query_id: query for query in dataset.queries}

    assert grade[("vi-009", "c-a2-process-01")] == 1
    assert grade[("vi-009", "c-a2-req-04")] == 0
    assert grade[("vi-012", "c-b1-test-03")] == 1
    assert grade[("vi-013", "c-b1-test-05")] == 0
    assert queries["vi-013"].category == "scenario_application"
    assert queries["q-013"].category == "multi_evidence"
    for query_id in ("vi-010", "vi-020"):
        assert queries[query_id].expected_outcome == "unanswerable"
        assert max(value for (qid, _), value in grade.items() if qid == query_id) < 2


def test_vietnamese_queries_stay_in_their_parent_split_and_group():
    dataset = load_dataset(V02)
    queries = {query.query_id: query for query in dataset.queries}
    drafts = [
        json.loads(line)
        for line in (ROOT.parent / "review" / "vi-queries.jsonl")
        .read_text(encoding="utf-8")
        .splitlines()
    ]

    for draft in drafts:
        query, parent = queries[draft["query_id"]], queries[draft["parent_id"]]
        assert (query.split, query.query_group_id) == (parent.split, parent.query_group_id)
        assert (query.tenant_id, query.course_id, query.actor_id) == (
            parent.tenant_id,
            parent.course_id,
            parent.actor_id,
        )
        assert query.language == "vi"


def test_human_judgments_require_full_review_metadata():
    assert QrelRecord.model_validate(HUMAN_BASE).hard_negative is False
    for field in ("hard_negative", "reviewer", "reviewed_on"):
        with pytest.raises(ValidationError):
            QrelRecord.model_validate({**HUMAN_BASE, field: None})
    for changes in (
        {"review_status": "draft"},
        {"reviewer": " "},
        {"reviewed_on": "21/12/2026"},
        {"hard_negative": True, "relevance": 2},
    ):
        with pytest.raises(ValidationError):
            QrelRecord.model_validate({**HUMAN_BASE, **changes})


def test_synthetic_judgments_cannot_carry_review_metadata():
    synthetic = {
        **HUMAN_BASE,
        "judgment_source": "synthetic_author",
        "review_status": "draft",
        "hard_negative": None,
        "reviewer": None,
        "reviewed_on": None,
    }
    assert QrelRecord.model_validate(synthetic).review_status == "draft"
    with pytest.raises(ValidationError):
        QrelRecord.model_validate({**synthetic, "reviewer": "Thanh Tâm"})
    with pytest.raises(ValidationError):
        QrelRecord.model_validate({**synthetic, "review_status": "adjudicated"})


def test_manifest_review_status_must_match_judgment_source():
    manifest = load_dataset(V02).manifest.model_dump()
    with pytest.raises(ValidationError):
        DatasetManifest.model_validate({**manifest, "human_review_status": "pending"})
    with pytest.raises(ValidationError):
        DatasetManifest.model_validate(
            {**manifest, "judgment_source": "synthetic_author", "human_review_status": "partial"}
        )


def test_v01_rules_still_reject_human_judgments():
    dataset = load_dataset(V01)
    human = QrelRecord.model_validate({**HUMAN_BASE, "query_id": "q-001"})
    others = tuple(
        qrel
        for qrel in dataset.qrels
        if (qrel.query_id, qrel.corpus_id) != ("q-001", "c-a1-arch-01")
    )
    with pytest.raises(DatasetValidationError, match="must remain synthetic draft"):
        validate_dataset(replace(dataset, qrels=(*others, human)))


def test_mixed_dataset_rejects_partial_human_review_of_a_query():
    dataset = load_dataset(V02)
    trimmed = tuple(
        qrel
        for qrel in dataset.qrels
        if (qrel.query_id, qrel.corpus_id) != ("vi-001", "c-a1-arch-01")
    )
    with pytest.raises(DatasetValidationError, match="must judge every eligible pair"):
        validate_dataset(replace(dataset, qrels=trimmed))


def test_mixed_dataset_rejects_mixing_sources_within_one_query():
    dataset = load_dataset(V02)
    synthetic = QrelRecord.model_validate(
        {
            "query_id": "vi-001",
            "corpus_id": "c-a1-private-01",
            "relevance": 0,
            "judgment_source": "synthetic_author",
            "review_status": "draft",
            "rationale": "Đoạn bị cấm.",
        }
    )
    with pytest.raises(DatasetValidationError, match="must not mix"):
        validate_dataset(replace(dataset, qrels=(*dataset.qrels, synthetic)))
