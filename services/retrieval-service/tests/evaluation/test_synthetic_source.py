from __future__ import annotations

import os
import subprocess
import sys
from dataclasses import replace
from pathlib import Path

from evaluation.runner.config import RunConfig
from evaluation.runner.models import EvaluationCase
from evaluation.runner.source import (
    SyntheticCandidateSource,
    canonical_order_bytes,
    stable_order_key,
)


def case(eligible=("c-3", "c-1", "c-2")):
    return EvaluationCase(
        case_id="quality:q1",
        query_id="q1",
        suite="quality",
        category="comparison",
        answerability="answerable",
        expected_outcome="success",
        known_corpus_ids=("c-1", "c-2", "c-3", "forbidden"),
        eligible_corpus_ids=tuple(eligible),
        forbidden_corpus_ids=("forbidden",),
        eligibility_complete=True,
    )


def test_canonical_order_encoding_and_independent_golden_hash():
    expected = (
        '{"case_id":"case-α","corpus_id":"chunk-7",'
        '"generator_version":"synthetic-order-v1","seed":42}'
    ).encode()
    assert canonical_order_bytes(42, "case-α", "chunk-7") == expected
    assert (
        stable_order_key(42, "case-α", "chunk-7")[0]
        == "a62850ff364e3c6238298d2ee852a68378ce69675c2c2d0cfe5522f945ed6b03"
    )


def test_seeded_generation_is_eligible_only_and_iteration_order_independent():
    source = SyntheticCandidateSource({"q1": {"c-1": 3}})
    config = RunConfig(candidate_k=3, final_k=2, suite="quality")
    first = source.execute(case(), config)
    permuted = source.execute(case(("c-2", "c-3", "c-1")), config)
    assert first.observed_candidate_ids == permuted.observed_candidate_ids
    assert set(first.observed_candidate_ids).issubset(set(case().eligible_corpus_ids))
    assert len(first.observed_candidate_ids) == len(set(first.observed_candidate_ids))


def test_candidate_order_is_case_specific_and_k_independent_prefix():
    source = SyntheticCandidateSource()
    small = source.execute(case(), RunConfig(candidate_k=2, final_k=1, suite="quality"))
    large = source.execute(case(), RunConfig(candidate_k=3, final_k=2, suite="quality"))
    assert small.observed_candidate_ids == large.observed_candidate_ids[:2]
    other = source.execute(
        replace(case(), case_id="quality:q2"),
        RunConfig(candidate_k=3, final_k=2, suite="quality"),
    )
    assert other.observed_candidate_ids != large.observed_candidate_ids


def test_seeded_order_does_not_consult_qrels_and_final_is_pool_prefix():
    case_value = case()
    config = RunConfig(candidate_k=3, final_k=2, suite="quality")
    a = SyntheticCandidateSource({"q1": {"c-1": 0}}).execute(case_value, config)
    b = SyntheticCandidateSource({"q1": {"c-3": 3, "c-2": 2}}).execute(case_value, config)
    assert a.observed_candidate_ids == b.observed_candidate_ids
    assert a.observed_final_ids == a.observed_candidate_ids[:2]


def test_different_python_hash_seeds_do_not_change_order():
    service = Path(__file__).parents[2]
    script = """
from evaluation.runner.config import RunConfig
from evaluation.runner.models import EvaluationCase
from evaluation.runner.source import SyntheticCandidateSource
case = EvaluationCase(
    case_id='quality:q', query_id='q', suite='quality', category='comparison',
    answerability='answerable', expected_outcome='success',
    known_corpus_ids=('a', 'b', 'c', 'd'), eligible_corpus_ids=('d', 'c', 'b', 'a'),
    forbidden_corpus_ids=(), eligibility_complete=True,
)
outcome = SyntheticCandidateSource().execute(
    case, RunConfig(candidate_k=4, final_k=2, suite='quality')
)
print(','.join(outcome.observed_candidate_ids))
"""
    outputs = []
    for hash_seed in ("1", "73"):
        env = os.environ.copy()
        env["PYTHONDONTWRITEBYTECODE"] = "1"
        env["PYTHONHASHSEED"] = hash_seed
        completed = subprocess.run(
            [sys.executable, "-B", "-c", script],
            cwd=service,
            env=env,
            check=True,
            capture_output=True,
            text=True,
            timeout=10,
        )
        outputs.append(completed.stdout.strip())
    assert outputs[0] == outputs[1]


def test_oracle_and_poor_profiles_are_deterministic_qrels_diagnostics():
    source = SyntheticCandidateSource({"q1": {"c-1": 3, "c-2": 0}})
    oracle = source.execute(
        case(),
        RunConfig(source_profile="oracle_diagnostic", suite="quality", candidate_k=3, final_k=2),
    )
    poor = source.execute(
        case(),
        RunConfig(
            source_profile="poor_ranking_diagnostic", suite="quality", candidate_k=3, final_k=2
        ),
    )
    grades = {"c-1": 3, "c-2": 0}
    assert grades[oracle.observed_candidate_ids[0]] == 3
    assert poor.observed_candidate_ids[0] == "c-3"  # unjudged is explicitly ordered first
    assert grades[poor.observed_candidate_ids[1]] == 0
    assert set(oracle.observed_candidate_ids).issubset(set(case().eligible_corpus_ids))
    assert oracle.observed_final_ids == oracle.observed_candidate_ids[:2]
