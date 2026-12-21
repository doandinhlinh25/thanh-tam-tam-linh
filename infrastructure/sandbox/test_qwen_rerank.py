import unittest
from types import SimpleNamespace

from qwen_rerank import checked_pool


class RerankPoolTest(unittest.TestCase):
    def test_retains_exact_order(self):
        case = SimpleNamespace(eligible_corpus_ids=("a", "b"))
        self.assertEqual(checked_pool(case, {"pool": ["b", "a"]}), ["b", "a"])

    def test_rejects_duplicates_missing_and_forbidden_before_scoring(self):
        case = SimpleNamespace(eligible_corpus_ids=("a", "b"))
        for pool in (["a", "a"], ["a"], ["a", "c"], ["a", "b", "c"], "ab"):
            with self.subTest(pool=pool), self.assertRaises(ValueError):
                checked_pool(case, {"pool": pool})
