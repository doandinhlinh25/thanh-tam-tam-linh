"""Keep Vietnamese review candidates out of the frozen benchmark and its labels."""

import json
import unicodedata
from pathlib import Path

import pytest

from evaluation.dataset.loader import load_dataset
from evaluation.dataset.models import QueryRecord
from evaluation.dataset.validator import validate_dataset
from evaluation.review_sheet import build_sheet
from evaluation.runner.executor import EXPECTED_DATASET_FINGERPRINT
from evaluation.runner.planner import index_dataset

ROOT = Path(__file__).parents[2] / "evaluation"


def normalized(text: str) -> str:
    return " ".join(unicodedata.normalize("NFC", text).casefold().split())


def test_pending_queries_preserve_split_and_actor_without_inheriting_judgments():
    dataset = load_dataset(ROOT / "datasets" / "synthetic-se-v0.1")
    assert validate_dataset(dataset).dataset_fingerprint == EXPECTED_DATASET_FINGERPRINT
    index = index_dataset(dataset)
    ids = set(index.queries_by_id)
    texts = {normalized(item.query) for item in dataset.queries}
    splits = set()
    review = ROOT / "review" / "vi-queries.jsonl"
    for line in review.read_text(encoding="utf-8").splitlines():
        item = json.loads(line)
        assert set(item) == {
            "query_id",
            "parent_id",
            "query_group_id",
            "split",
            "language",
            "review_status",
            "query",
        }
        assert item.pop("review_status") == "pending"
        parent = index.queries_by_id[item.pop("parent_id")]
        query = QueryRecord.model_validate({**parent.model_dump(), **item})
        assert query.language == "vi"
        assert (query.split, query.query_group_id) == (parent.split, parent.query_group_id)
        assert parent.query_id in getattr(dataset.splits, query.split)
        assert query.query_id not in getattr(dataset.splits, query.split)
        assert query.query_id not in ids
        assert query.query_id not in index.qrels_by_query
        assert query.query_id not in index.canonical_cases_by_query
        assert normalized(query.query) not in texts
        auth = index.canonical_cases_by_query[parent.query_id]
        assert auth.partition_complete
        assert (query.tenant_id, query.course_id, query.actor_id) == (
            auth.tenant_id,
            auth.course_id,
            auth.actor_id,
        )
        ids.add(query.query_id)
        texts.add(normalized(query.query))
        splits.add(query.split)
    assert splits == {"calibration", "development", "test"}


def test_review_sheet_covers_only_eligible_sources_and_hides_labels():
    drafts = ROOT / "review" / "vi-queries.jsonl"
    rows = build_sheet(drafts)
    dataset = load_dataset(ROOT / "datasets" / "synthetic-se-v0.1")
    index = index_dataset(dataset)
    for line in drafts.read_text(encoding="utf-8").splitlines():
        item = json.loads(line)
        auth = index.canonical_cases_by_query[item["parent_id"]]
        matches = [row for row in rows if row["query_id"] == item["query_id"]]
        assert [row["corpus_id"] for row in matches] == sorted(auth.eligible_corpus_ids)
        for row in matches:
            assert row["grade"] is row["rationale"] is row["hard_negative"] is None
            assert "expected_outcome" not in row and "relevance" not in row
            chunk = index.corpus_by_id[row["corpus_id"]]
            assert (row["text"], row["page_from"], row["page_to"]) == (
                chunk.text,
                chunk.page_from,
                chunk.page_to,
            )


@pytest.mark.parametrize("change", [{"split": "wrong"}, {"actor_id": "other"}, {"grade": 3}])
def test_reject_draft_overrides(tmp_path, change):
    draft = ROOT / "review" / "vi-queries.jsonl"
    item = json.loads(draft.read_text(encoding="utf-8").splitlines()[0])
    path = tmp_path / "bad.jsonl"
    path.write_text(json.dumps({**item, **change}), encoding="utf-8")
    with pytest.raises(ValueError):
        build_sheet(path)
