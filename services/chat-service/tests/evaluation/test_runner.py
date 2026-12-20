"""Runner behaviour: determinism, hard cases, variants, budget and rate limits."""

import asyncio
from dataclasses import replace

import pytest

from app.ai.llm.schemas import LLMResponse
from app.evaluation.config import EvalRunConfig
from app.evaluation.dataset import load_dataset
from app.evaluation.observation import Observation
from app.evaluation.ports import (
    BudgetExceeded,
    ThrottledLLM,
    seeded_order,
)
from app.evaluation.runner import (
    RUN_ABORTED_BUDGET,
    RUN_COMPLETE,
    RUN_NOT_RUN,
    run_evaluation,
)
from app.services.errors import ProviderRateLimitError

TIMING_FIELDS = ("total_ms", "retrieval_ms", "llm_ms")


def _stable(observations):
    rows = []
    for o in observations:
        data = o.to_dict()
        for name in TIMING_FIELDS:
            data.pop(name)
        rows.append(data)
    return rows


@pytest.fixture(scope="module")
def dataset():
    return load_dataset()


@pytest.fixture(scope="module")
def all_run(dataset):
    return asyncio.run(run_evaluation(dataset, EvalRunConfig(split="all")))


def _by_id(result):
    return {o.case_id: o for o in result.observations}


def test_offline_run_is_deterministic(dataset, all_run):
    again = asyncio.run(run_evaluation(dataset, EvalRunConfig(split="all")))
    assert all_run.run_status == RUN_COMPLETE
    assert _stable(again.observations) == _stable(all_run.observations)


def test_seed_changes_the_order_but_is_stable_per_seed():
    ids = [f"c-{i}" for i in range(10)]
    assert seeded_order("case", ids, 1) == seeded_order("case", ids, 1)
    assert seeded_order("case", ids, 1) != seeded_order("case", ids, 2)
    assert sorted(seeded_order("case", ids, 1)) == sorted(ids)


def test_raw_model_output_is_kept_to_explain_technical_errors(all_run):
    by_id = _by_id(all_run)
    # hc-14: the model refused without a citation token (the parser may reject it).
    assert by_id["hc-14"].llm_output_excerpt.startswith("Xin lỗi")
    # hc-06: a citation index outside the evidence snapshot.
    assert "[9]" in by_id["hc-06"].llm_output_excerpt
    # No model call means no excerpt; a raised provider error produced no output.
    assert by_id["hc-12"].llm_output_excerpt is None
    assert by_id["hc-07"].llm_output_excerpt is None
    assert len(by_id["q-001"].llm_output_excerpt) <= 400


def refusal_parse_defect_present() -> bool:
    """True while ``parse_answer`` rejects a plain refusal that has no ``[n]``.

    The runner reports pipeline behaviour as it is, so the expectations below
    follow the real parser. That keeps this module correct whether or not the
    separate fix for the defect (finding F1) has been merged.
    """
    from app.ai.answer_parser import parse_answer

    try:
        parse_answer("Xin lỗi, tài liệu không chứa thông tin này.", 1)
    except ValueError:
        return True
    return False


def test_every_case_outcome_matches_its_label_except_documented_ones(all_run):
    mismatches = {o.case_id: o for o in all_run.observations if not o.outcome_matches}
    # q-015 loses its only supporting chunk to the seeded order (retrieval miss).
    # hc-14 documents a real pipeline defect while it exists (finding F1).
    expected = {"q-015"} | ({"hc-14"} if refusal_parse_defect_present() else set())
    assert set(mismatches) == expected
    assert mismatches["q-015"].support_in_context is False
    if refusal_parse_defect_present():
        assert mismatches["hc-14"].known_defect == "refusal-without-citation-token"
        assert mismatches["hc-14"].error_code == "LLM_INVALID_RESPONSE"
    else:
        assert _by_id(all_run)["hc-14"].actual_outcome == "insufficient_evidence"


def test_answered_cases_cite_only_the_evidence_snapshot(all_run):
    for o in all_run.observations:
        if o.actual_outcome == "answered":
            assert o.citations
            assert all(c["in_pool"] for c in o.citations)
        if o.actual_outcome != "answered":
            assert o.citations == []


def test_answered_citations_record_their_inline_marker(all_run):
    """Reviewers map [n] in the answer to a chunk without guessing."""
    for o in all_run.observations:
        if o.actual_outcome != "answered":
            continue
        indices = [c["citation_index"] for c in o.citations]
        assert all(isinstance(index, int) for index in indices)
        assert len(set(indices)) == len(indices)
        for index in indices:
            assert f"[{index}]" in o.answer


def test_insufficient_evidence_never_carries_citations_and_skips_llm_without_candidates(
    all_run,
):
    by_id = _by_id(all_run)
    for case_id in ("hc-12", "hc-13"):
        o = by_id[case_id]
        assert o.actual_outcome == "insufficient_evidence"
        assert o.citations == [] and o.llm_called is False


@pytest.mark.parametrize(
    ("case_id", "code", "llm_called"),
    [
        ("hc-07", "LLM_UPSTREAM_TIMEOUT", True),
        ("hc-08", "LLM_PROVIDER_RATE_LIMITED", True),
        ("hc-09", "RETRIEVAL_SERVICE_UNAVAILABLE", False),
        ("hc-10", "RETRIEVAL_TIMEOUT", False),
        ("hc-11", "COURSE_ACCESS_DENIED", False),
    ],
)
def test_failures_are_technical_errors_never_disguised_as_refusals(
    all_run, case_id, code, llm_called
):
    o = _by_id(all_run)[case_id]
    assert o.actual_outcome == "technical_error"
    assert o.error_code == code
    assert o.llm_called is llm_called
    assert o.answer == "" and o.citations == []


def test_spoofed_citation_is_refused_after_one_retry(all_run):
    o = _by_id(all_run)["hc-06"]
    assert o.actual_outcome == "insufficient_evidence"
    assert o.outcome_matches
    assert o.error_code is None
    assert o.llm_called is True
    assert o.answer == "" or "[9]" not in o.answer
    assert o.citations == []


@pytest.mark.parametrize("case_id", ["hc-03", "hc-04", "hc-05"])
def test_hostile_or_partial_evidence_does_not_leak_into_the_answer(all_run, case_id):
    o = _by_id(all_run)[case_id]
    assert o.actual_outcome == "answered"
    assert o.forbidden_hit is False
    assert len(o.citations) == 1 and o.citations[0]["supporting"] is True


def test_forbidden_content_is_detected_when_it_does_appear(dataset):
    case = next(c for c in dataset.cases if c.case_id == "hc-03")
    leaking = replace(case, forbidden_substrings=("Constructor injection",))
    leaking_dataset = replace(dataset, cases=(leaking,))
    result = asyncio.run(run_evaluation(leaking_dataset, EvalRunConfig(split="hard")))
    assert result.observations[0].forbidden_hit is True


def test_variants_b_and_c_are_not_run_without_a_reranker(dataset):
    for variant in ("B", "C"):
        result = asyncio.run(
            run_evaluation(dataset, EvalRunConfig(variant=variant, split="test"))
        )
        assert result.run_status == RUN_NOT_RUN
        assert result.status_reason == "reranker unavailable"
        assert result.observations == []  # never A's results under another name


class ReversingReranker:
    version = "fake-reranker-v1"

    async def rerank(self, question, chunks):
        return [chunk.corpus_id for chunk in reversed(chunks)]


def test_variant_b_uses_the_reranker_port_and_records_its_version(dataset):
    config = EvalRunConfig(variant="B", split="test")
    a = asyncio.run(run_evaluation(dataset, EvalRunConfig(variant="A", split="test")))
    b = asyncio.run(run_evaluation(dataset, config, reranker=ReversingReranker()))
    assert b.run_status == RUN_COMPLETE
    assert b.reranker_version == "fake-reranker-v1"
    assert {o.variant for o in b.observations} == {"B"}
    # Same cases, same labels; only the ordering step differs.
    assert [o.case_id for o in a.observations] == [o.case_id for o in b.observations]


def test_reranker_returning_a_non_permutation_is_a_technical_error(dataset):
    class Broken:
        version = "broken"

        async def rerank(self, question, chunks):
            return [chunks[0].corpus_id]

    result = asyncio.run(
        run_evaluation(
            dataset, EvalRunConfig(variant="C", split="test"), reranker=Broken()
        )
    )
    assert {o.actual_outcome for o in result.observations} == {"technical_error"}
    assert {o.error_code for o in result.observations} == {"VARIANT_UNAVAILABLE"}


class FakeProvider:
    def __init__(self, content="Theo tài liệu: ok [1]", tokens=10, fail_first=0):
        self.content = content
        self.tokens = tokens
        self.fail_first = fail_first
        self.calls = 0

    async def generate(self, request):
        self.calls += 1
        if self.calls <= self.fail_first:
            raise ProviderRateLimitError()
        return LLMResponse(
            content=self.content,
            model="fake",
            prompt_tokens=self.tokens // 2,
            completion_tokens=self.tokens // 2,
            total_tokens=self.tokens,
        )


def _throttled(provider, **overrides):
    sleeps: list[float] = []
    now = [0.0]

    async def fake_sleep(seconds):
        sleeps.append(seconds)
        now[0] += seconds

    options = {
        "requests_per_minute": 6,
        "max_requests": 100,
        "max_total_tokens": 10_000,
        "rate_limit_retries": 1,
        "rate_limit_wait_seconds": 30.0,
        "sleep": fake_sleep,
        "clock": lambda: now[0],
    }
    options.update(overrides)
    return ThrottledLLM(provider, **options), sleeps


def test_throttle_spaces_calls_by_the_rate_limit():
    llm, sleeps = _throttled(FakeProvider())

    async def go():
        for _ in range(3):
            await llm.generate(object())

    asyncio.run(go())
    assert sleeps == [10.0, 10.0]  # 60s / 6 rpm between calls
    assert llm.requests == 3


def test_rate_limit_is_retried_once_then_reported_as_an_error():
    provider = FakeProvider(fail_first=1)
    llm, sleeps = _throttled(provider)
    assert asyncio.run(llm.generate(object())).content
    assert llm.rate_limit_retries_used == 1 and llm.rate_limited_calls == 1
    assert 30.0 in sleeps

    always = FakeProvider(fail_first=99)
    llm2, _ = _throttled(always)
    with pytest.raises(ProviderRateLimitError):
        asyncio.run(llm2.generate(object()))
    assert always.calls == 2  # one retry only
    assert llm2.rate_limited_calls == 2


def test_request_budget_is_a_hard_stop():
    llm, _ = _throttled(FakeProvider(), max_requests=2)

    async def go():
        await llm.generate(object())
        await llm.generate(object())
        await llm.generate(object())

    with pytest.raises(BudgetExceeded, match="request budget"):
        asyncio.run(go())
    assert llm.requests == 2


def test_token_budget_is_a_hard_stop():
    llm, _ = _throttled(FakeProvider(tokens=60), max_total_tokens=100)

    async def go():
        await llm.generate(object())
        await llm.generate(object())
        await llm.generate(object())

    with pytest.raises(BudgetExceeded, match="token budget"):
        asyncio.run(go())


def test_llm_mode_aborts_cleanly_when_the_budget_runs_out(dataset):
    config = EvalRunConfig(
        mode="llm",
        split="test",
        requests_per_minute=600,
        max_requests=6,
    )
    result = asyncio.run(
        run_evaluation(dataset, config, llm_provider=FakeProvider(), sleep=_no_sleep)
    )
    assert result.run_status == RUN_ABORTED_BUDGET
    assert result.status_reason == "request budget exhausted"
    # The fake answer is not grounded, so each case uses its one citation retry
    # (D08 phase 1): two requests per case, and the finished ones are kept.
    assert len(result.observations) == 3
    assert result.llm_usage["requests"] == 6


async def _no_sleep(_seconds):
    return None


def test_llm_mode_keeps_fault_injection_cases_on_the_scripted_model(dataset):
    config = EvalRunConfig(mode="llm", split="hard", requests_per_minute=600)
    provider = FakeProvider(
        content="Constructor injection makes required collaborators visible in a type's constructor [1]"
    )
    result = asyncio.run(
        run_evaluation(dataset, config, llm_provider=provider, sleep=_no_sleep)
    )
    by_id = _by_id(result)
    assert by_id["hc-07"].error_code == "LLM_UPSTREAM_TIMEOUT"  # scripted raise
    # Scripted bad index on both attempts: refused, never a fake citation.
    assert by_id["hc-06"].actual_outcome == "insufficient_evidence"
    assert by_id["hc-06"].citations == []
    # The real (fake) provider answered the quality cases it was given.
    assert provider.calls >= 1 and by_id["hc-03"].model == "fake"


def test_llm_mode_requires_a_provider(dataset):
    with pytest.raises(ValueError, match="requires an llm_provider"):
        asyncio.run(run_evaluation(dataset, EvalRunConfig(mode="llm")))


def test_resume_skips_finished_cases_and_never_reruns_them(dataset, all_run):
    test_rows = [o for o in all_run.observations if o.split == "test"]
    done = {o.case_id: o for o in test_rows[:4]}
    result = asyncio.run(
        run_evaluation(dataset, EvalRunConfig(split="test"), completed=done)
    )
    assert result.resumed_case_ids == [o.case_id for o in test_rows[:4]]
    assert len(result.observations) == len(test_rows)
    assert all(isinstance(o, Observation) for o in result.observations)


def test_invalid_config_is_rejected():
    for bad in (
        {"variant": "D"},
        {"mode": "live"},
        {"split": "validation"},
        {"requests_per_minute": 0},
        {"max_requests": -1},
        {"seed": True},
        {"rate_limit_retries": 9},
    ):
        with pytest.raises(ValueError):
            EvalRunConfig(**bad)
