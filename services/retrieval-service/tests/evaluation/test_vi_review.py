"""Keep Vietnamese review candidates out of the frozen benchmark and its labels."""

import json
import unicodedata
from pathlib import Path

from evaluation.dataset.loader import load_dataset
from evaluation.dataset.models import QueryRecord
from evaluation.dataset.validator import validate_dataset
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
