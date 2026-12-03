from __future__ import annotations

from collections import defaultdict

from evaluation.dataset.models import LoadedDataset
from evaluation.runner.config import RunConfig
from evaluation.runner.models import EvaluationCase, PlannedDataset


def index_dataset(dataset: LoadedDataset) -> PlannedDataset:
    queries = {item.query_id: item for item in dataset.queries}
    corpus = {item.corpus_id: item for item in dataset.corpus}
    qrels: dict[str, dict[str, int]] = defaultdict(dict)
    for item in dataset.qrels:
        if item.corpus_id in qrels[item.query_id]:
            raise ValueError("duplicate qrel pair encountered during indexing")
        qrels[item.query_id][item.corpus_id] = item.relevance
    auth = {item.case_id: item for item in dataset.authorization_cases}
    canonical: dict[str, object] = {}
    for item in dataset.authorization_cases:
        if item.case_role == "canonical":
            if item.query_id in canonical:
                raise ValueError("multiple canonical authorization cases for query")
            canonical[item.query_id] = item
    if set(canonical) != set(queries):
        raise ValueError("every query must have exactly one canonical authorization case")
    return PlannedDataset(queries, corpus, dict(qrels), canonical, auth)  # type: ignore[arg-type]


def select_query_ids(dataset: LoadedDataset, split: str) -> tuple[str, ...]:
    if split == "all":
        ids = {item.query_id for item in dataset.queries}
    else:
        ids = set(getattr(dataset.splits, split))
    if not ids:
        raise ValueError("selected split contains no quality queries")
    return tuple(sorted(ids))


def plan_cases(
    dataset: LoadedDataset, config: RunConfig, indexes: PlannedDataset
) -> tuple[EvaluationCase, ...]:
    cases: list[EvaluationCase] = []
    if config.suite in {"quality", "combined"}:
        for query_id in select_query_ids(dataset, config.split):
            query = indexes.queries_by_id[query_id]
            auth = indexes.canonical_cases_by_query[query_id]
            if not auth.partition_complete:
                raise ValueError("quality evaluation requires complete canonical eligibility")
            cases.append(
                EvaluationCase(
                    case_id=f"quality:{query_id}",
                    query_id=query_id,
                    suite="quality",
                    category=query.category,
                    answerability=query.expected_outcome,
                    expected_outcome="success",
                    known_corpus_ids=tuple(sorted(indexes.corpus_by_id)),
                    eligible_corpus_ids=tuple(sorted(auth.eligible_corpus_ids)),
                    forbidden_corpus_ids=tuple(sorted(auth.forbidden_corpus_ids)),
                    eligibility_complete=auth.partition_complete,
                    query=query,
                    authorization_case=auth,
                )
            )
    if config.suite in {"authorization", "combined"}:
        for auth in sorted(dataset.authorization_cases, key=lambda item: item.case_id):
            query = indexes.queries_by_id[auth.query_id]
            cases.append(
                EvaluationCase(
                    case_id=f"authorization:{auth.case_id}",
                    query_id=auth.query_id,
                    suite="authorization",
                    category=query.category,
                    answerability=query.expected_outcome,
                    expected_outcome="success" if auth.expected_authorized else "access_denied",
                    known_corpus_ids=tuple(sorted(indexes.corpus_by_id)),
                    eligible_corpus_ids=tuple(sorted(auth.eligible_corpus_ids)),
                    forbidden_corpus_ids=tuple(sorted(auth.forbidden_corpus_ids)),
                    eligibility_complete=auth.partition_complete,
                    query=query,
                    authorization_case=auth,
                )
            )
    if len({case.case_id for case in cases}) != len(cases):
        raise ValueError("duplicate planned case identity")
    return tuple(cases)
