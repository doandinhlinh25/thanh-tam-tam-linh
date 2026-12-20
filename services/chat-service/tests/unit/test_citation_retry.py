"""D08 phase 1: one bounded retry after an invalid citation, then a refusal."""

from datetime import UTC, datetime, timedelta

import pytest

from app.ai.llm.schemas import LLMResponse
from app.ai.pipeline import AIPipeline
from app.ai.retrieval.result import RetrievalBatch
from app.domain.value_objects.evidence import Evidence
from app.domain.value_objects.tenant_context import TenantContext
from app.integrations.auth_actor_delegation.context import (
    DelegationIssueContext,
    OpaqueActorDelegation,
)

GOOD = "Dependency Injection supplies dependencies from outside [1]."
BAD = "Dependency Injection supplies dependencies from outside [9]."


class _Auth:
    async def issue(self, _context):
        return OpaqueActorDelegation("ref"), datetime.now(UTC) + timedelta(seconds=60)

    async def revoke(self, _reference):
        return None


class _Retrieval:
    async def retrieve(self, request, _reference):
        evidence = Evidence(
            evidence_id="ev-1",
            document_id="doc-1",
            document_name="Guide",
            text="Dependency Injection supplies dependencies from outside.",
            rank=1,
        )
        return RetrievalBatch(request.request_id, "A", "r1", "i1", "e1", (evidence,))


class _ScriptedLLM:
    def __init__(self, *steps):
        self.steps = list(steps)
        self.requests = []

    async def generate(self, request):
        self.requests.append(request)
        step = self.steps.pop(0)
        if isinstance(step, BaseException):
            raise step
        return step


def _response(content, prompt=100, completion=10):
    return LLMResponse(
        content=content,
        model="gemini-2.5-flash",
        prompt_tokens=prompt,
        completion_tokens=completion,
        total_tokens=prompt + completion,
    )


async def _run(llm, usage=None, started=None):
    async def record_usage(facts):
        usage.append(facts)

    async def record_start():
        started.append(True)

    pipeline = AIPipeline(
        retrieval_client=_Retrieval(), llm_provider=llm, auth_delegation_client=_Auth()
    )
    return await pipeline.run(
        user_query="Dependency Injection là gì?",
        tenant_context=TenantContext("t1", "u1", "c1", "req-1"),
        delegation_context=DelegationIssueContext(
            "t1", "c1", "u1", "req-1", "tokenAdmin=x", "csrf"
        ),
        inference_started=record_start if started is not None else None,
        usage_recorded=record_usage if usage is not None else None,
    )


@pytest.mark.asyncio
async def test_valid_answer_is_not_retried():
    llm = _ScriptedLLM(_response(GOOD))
    usage = []
    result = await _run(llm, usage)
    assert result.result_state == "answered"
    assert result.metadata["llm_attempts"] == 1
    assert len(llm.requests) == 1
    assert usage[0]["input_tokens"] == 100


@pytest.mark.asyncio
async def test_retry_with_a_valid_citation_is_answered():
    llm = _ScriptedLLM(_response(BAD), _response(GOOD, 150, 20))
    usage, started = [], []
    result = await _run(llm, usage, started)

    assert result.result_state == "answered"
    assert [c.evidence_id for c in result.citations] == ["ev-1"]
    assert result.metadata["llm_attempts"] == 2
    # The retry keeps the conversation and says what was wrong.
    retry = llm.requests[1].messages
    assert [m.role for m in retry] == ["system", "user", "assistant", "user"]
    assert retry[2].content == BAD
    assert "từ 1 đến 1" in retry[3].content
    # One inference operation: started once, usage recorded once and summed.
    assert started == [True]
    assert len(usage) == 1
    assert usage[0]["input_tokens"] == 250
    assert usage[0]["output_tokens"] == 30
    assert usage[0]["total_tokens"] == 280
    assert usage[0]["usage_status"] == "known"


@pytest.mark.asyncio
async def test_two_invalid_answers_become_citation_invalid_refusal():
    llm = _ScriptedLLM(_response(BAD), _response(BAD))
    usage = []
    result = await _run(llm, usage)

    assert result.result_state == "insufficient_evidence"
    assert result.metadata["reason"] == "citation_invalid"
    assert result.citations == []
    assert "[9]" not in result.answer
    assert len(llm.requests) == 2
    assert len(usage) == 1 and usage[0]["total_tokens"] == 220


@pytest.mark.asyncio
async def test_semantic_refusal_on_retry_stays_a_semantic_refusal():
    refusal = "Xin lỗi, tài liệu không chứa thông tin này."
    llm = _ScriptedLLM(_response(BAD), _response(refusal))
    result = await _run(llm)
    assert result.result_state == "insufficient_evidence"
    assert result.metadata["reason"] == "semantic_refusal"


@pytest.mark.asyncio
async def test_partial_token_counts_are_not_summed_as_known():
    second = LLMResponse(content=GOOD, model="gemini-2.5-flash")
    llm = _ScriptedLLM(_response(BAD), second)
    usage = []
    await _run(llm, usage)
    assert usage[0]["input_tokens"] is None
    assert usage[0]["usage_status"] == "not_returned"


@pytest.mark.asyncio
async def test_retry_failure_records_first_attempt_usage_then_raises():
    llm = _ScriptedLLM(_response(BAD), TimeoutError("provider timeout"))
    usage = []
    with pytest.raises(TimeoutError):
        await _run(llm, usage)
    assert len(usage) == 1
    assert usage[0]["input_tokens"] == 100


@pytest.mark.asyncio
async def test_first_call_failure_records_no_usage():
    llm = _ScriptedLLM(TimeoutError("provider timeout"))
    usage = []
    with pytest.raises(TimeoutError):
        await _run(llm, usage)
    assert usage == []
