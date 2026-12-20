"""Export a blind Vietnamese review sheet for the frozen synthetic corpus."""

import json
from pathlib import Path

from evaluation.dataset.loader import load_dataset
from evaluation.dataset.models import QueryRecord
from evaluation.dataset.validator import validate_dataset
from evaluation.runner.executor import EXPECTED_DATASET_FINGERPRINT
from evaluation.runner.planner import index_dataset

ROOT = Path(__file__).parent


def build_sheet(drafts: Path) -> list[dict]:
    dataset = load_dataset(ROOT / "datasets" / "synthetic-se-v0.1")
    if validate_dataset(dataset).dataset_fingerprint != EXPECTED_DATASET_FINGERPRINT:
        raise ValueError("unexpected synthetic dataset")
    index = index_dataset(dataset)
    seen = set(index.queries_by_id)
    rows = []
    for line in drafts.read_text(encoding="utf-8").splitlines():
        item = json.loads(line)
        if item.pop("review_status") != "pending" or set(item) != {
            "parent_id",
            "query_id",
            "query_group_id",
            "split",
            "language",
            "query",
        }:
            raise ValueError("expected an unlabeled pending draft")
        parent = index.queries_by_id[item.pop("parent_id")]
        query = QueryRecord.model_validate({**parent.model_dump(), **item})
        auth = index.canonical_cases_by_query[parent.query_id]
        if (
            query.query_id in seen
            or query.language != "vi"
            or query.split != parent.split
            or query.query_group_id != parent.query_group_id
            or not auth.partition_complete
            or not auth.expected_authorized
            or not auth.eligible_corpus_ids
        ):
            raise ValueError("invalid draft or incomplete authorization")
        seen.add(query.query_id)
        for key in sorted(auth.eligible_corpus_ids):
            chunk = index.corpus_by_id[key]
            rows.append(
                {
                    "query_id": query.query_id,
                    "query": query.query,
                    "split": query.split,
                    "corpus_id": key,
                    "document_id": chunk.document_id,
                    "document_version": chunk.document_version,
                    "page_from": chunk.page_from,
                    "page_to": chunk.page_to,
                    "text": chunk.text,
                    "grade": None,
                    "rationale": None,
                    "hard_negative": None,
                }
            )
    if not rows:
        raise ValueError("no review candidates")
    return rows


if __name__ == "__main__":
    for row in build_sheet(ROOT / "review" / "vi-queries.jsonl"):
        print(json.dumps(row, ensure_ascii=False))
