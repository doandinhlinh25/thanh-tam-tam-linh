from __future__ import annotations

from dataclasses import replace
from pathlib import Path

import pytest

from evaluation.dataset.loader import load_dataset
from evaluation.runner.config import RunConfig
from evaluation.runner.planner import index_dataset, plan_cases, select_query_ids

DATASET = Path(__file__).parents[2] / "evaluation" / "datasets" / "synthetic-se-v0.1"


def test_planner_rejects_duplicate_qrel_and_duplicate_canonical_authorization():
    dataset = load_dataset(DATASET)
    with pytest.raises(ValueError, match="duplicate qrel"):
        index_dataset(replace(dataset, qrels=dataset.qrels + (dataset.qrels[0],)))

    canonical = next(item for item in dataset.authorization_cases if item.case_role == "canonical")
    with pytest.raises(ValueError, match="multiple canonical"):
        index_dataset(
            replace(dataset, authorization_cases=dataset.authorization_cases + (canonical,))
        )


def test_planner_rejects_missing_or_incomplete_canonical_authorization():
    dataset = load_dataset(DATASET)
    canonical = next(item for item in dataset.authorization_cases if item.case_role == "canonical")
    with pytest.raises(ValueError, match="every query"):
        index_dataset(
            replace(
                dataset,
                authorization_cases=tuple(
                    item
                    for item in dataset.authorization_cases
                    if item.case_id != canonical.case_id
                ),
            )
        )

    incomplete = canonical.model_copy(update={"partition_complete": False})
    cases = tuple(
        incomplete if item.case_id == canonical.case_id else item
        for item in dataset.authorization_cases
    )
    updated = replace(dataset, authorization_cases=cases)
    indexes = index_dataset(updated)
    with pytest.raises(ValueError, match="complete canonical eligibility"):
        plan_cases(updated, RunConfig(suite="quality", split="all"), indexes)


def test_split_selection_sorts_all_queries_and_rejects_empty_split():
    dataset = load_dataset(DATASET)
    selected = select_query_ids(dataset, "all")
    assert selected == tuple(sorted(item.query_id for item in dataset.queries))

    empty_splits = dataset.splits.model_copy(update={"test": []})
    with pytest.raises(ValueError, match="no quality queries"):
        select_query_ids(replace(dataset, splits=empty_splits), "test")
