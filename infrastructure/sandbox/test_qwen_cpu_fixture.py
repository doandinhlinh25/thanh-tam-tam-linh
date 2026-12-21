"""Contract tests use no model, network or filesystem credentials."""

import unittest

from qwen_cpu_fixture import MODEL, read_input


class CpuFixtureTest(unittest.TestCase):
    def test_native_single_input(self):
        self.assertEqual(["lesson"], read_input({"model": MODEL, "input": ["lesson"]}))

    def test_rejects_profile_or_batch_mismatch(self):
        for body in (
            {"model": MODEL.split("@")[0], "input": ["lesson"]},
            {"model": MODEL, "input": ["lesson"], "dimensions": 1024},
            {"model": MODEL, "input": ["a", "b"]},
            {"model": MODEL, "input": ["  "]},
            {"model": MODEL, "input": "lesson"},
            {"model": MODEL, "input": [None]},
            None,
        ):
            with self.subTest(body=body), self.assertRaises(ValueError):
                read_input(body)
