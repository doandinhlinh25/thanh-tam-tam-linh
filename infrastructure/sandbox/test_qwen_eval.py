import unittest
from types import SimpleNamespace
from unittest.mock import patch

import qwen_eval as evaluation
from qwen_smoke import MODEL, PREFIX, validate


class QwenEvaluationTest(unittest.TestCase):
    def test_filters_before_cutoff_and_orders_ties(self):
        eligible = [f"c{i:02}" for i in range(22)]
        vectors = dict.fromkeys(reversed(eligible), (0, 1))
        vectors["private"] = (1, 0)
        self.assertEqual(evaluation.rank((1, 0), vectors, eligible), eligible[:20])

    def test_uses_different_cutoffs(self):
        pool = tuple(f"c{i}" for i in range(20))
        case = SimpleNamespace(
            query_id="q",
            known_corpus_ids=pool,
            eligible_corpus_ids=pool,
            eligibility_complete=True,
        )
        indexes = SimpleNamespace(qrels_by_query={"q": {pool[8]: 3}})
        result = evaluation.metrics(case, indexes, pool, pool)
        self.assertEqual(result, {"recall20": 1, "mrr8": 0, "ndcg8": 0})

    def test_latency_includes_unanswerable_queries(self):
        rows = [
            {
                "answerable": True,
                "recall20": 1,
                "mrr8": 1,
                "ndcg8": 1,
                "latency_ms": [1, 2],
            },
            {
                "answerable": False,
                "recall20": None,
                "mrr8": 0,
                "ndcg8": None,
                "latency_ms": [4, 3],
            },
        ]
        result = evaluation.summary(rows)
        self.assertEqual(
            (result["p50_ms"], result["p95_ms"], result["mrr8"]), (2, 4, 1)
        )

    def test_invalid_vector_is_rejected(self):
        for vector in ([0] * 1024, [1] * 512, [float("nan")] * 1024):
            with self.assertRaises(ValueError):
                validate(
                    {"model": MODEL, "data": [{"index": 0, "embedding": vector}]}, 1
                )

    def test_prefix_only_on_instruction_query_and_shared_corpus(self):
        case = SimpleNamespace(
            query_id="vi-001",
            query=SimpleNamespace(query="question"),
            answerability="answerable",
            known_corpus_ids=("c",),
            eligible_corpus_ids=("c",),
            eligibility_complete=True,
        )
        indexes = SimpleNamespace(
            corpus_by_id={"c": SimpleNamespace(text="document")},
            qrels_by_query={"vi-001": {"c": 3}},
        )
        with (
            patch.object(evaluation, "dataset_cases", return_value=([case], indexes)),
            patch.object(evaluation, "embed", return_value=[[1, 0]]) as embed,
        ):
            evaluation.run(None)
        calls = [item.args[0][0] for item in embed.call_args_list]
        self.assertEqual(calls.count("document"), 1)
        self.assertEqual(
            calls[-4:],
            ["question", PREFIX + "question", PREFIX + "question", "question"],
        )
