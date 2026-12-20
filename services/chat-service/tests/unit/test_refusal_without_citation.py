"""A clear refusal without a citation token is a refusal, not a malformed answer.

The v1 prompt tells the model to refuse politely *without* citations. The parser
used to demand a ``[n]`` token before it looked for a refusal, so a compliant
refusal turned into ``LLM_INVALID_RESPONSE`` (HTTP 502) instead of the
``insufficient_evidence`` result the API contract promises.
"""

from datetime import UTC, datetime, timedelta

import pytest

from app.ai.answer_parser import parse_answer
from app.ai.answer_validator import AnswerValidator
from app.ai.llm.schemas import LLMResponse
from app.ai.pipeline import AIPipeline
from app.ai.refusal_policy import RefusalPolicy
from app.ai.retrieval.result import RetrievalBatch
from app.domain.value_objects.evidence import Evidence
from app.domain.value_objects.tenant_context import TenantContext
from app.integrations.auth_actor_delegation.context import (
    DelegationIssueContext,
    OpaqueActorDelegation,
)

PLAIN_REFUSAL = "Xin lỗi, tài liệu được cung cấp không chứa thông tin về nội dung này."


@pytest.mark.parametrize("marker", AnswerValidator.REFUSAL_INDICATORS)
def test_every_refusal_marker_is_a_refusal_without_a_citation_token(marker):
    parsed = parse_answer(f"{marker.capitalize()} để trả lời câu hỏi này.", 3)
    assert parsed.semantic_refusal is True
    assert parsed.citation_indices == ()


def test_refusal_text_is_preserved_and_cites_nothing():
    parsed = parse_answer(f"  {PLAIN_REFUSAL}  ", 2)
    assert parsed.text == PLAIN_REFUSAL
    assert parsed.citation_indices == ()


@pytest.mark.parametrize(
    "answer",
    [
        "Hạn nộp bài là ngày 20 tháng 12.",  # a claim with no citation
        "Câu trả lời không có citation.",
        "Thông tin quan trọng nằm trong tài liệu.",
    ],
)
def test_non_refusal_without_a_token_is_still_rejected(answer):
    with pytest.raises(ValueError, match="malformed citation"):
        parse_answer(answer, 1)


@pytest.mark.parametrize(
    "answer",
    [
        "Xin lỗi, tài liệu không chứa thông tin [",
        "Rất tiếc, không đủ thông tin 【1].",
        "Không có thông tin ］",
    ],
)
def test_refusal_with_stray_brackets_is_still_malformed(answer):
    with pytest.raises(ValueError, match="malformed citation"):
        parse_answer(answer, 1)


def test_empty_answer_and_existing_citation_behaviour_are_unchanged():
    with pytest.raises(ValueError, match="empty answer"):
        parse_answer("   ", 1)
    assert parse_answer("Không đủ thông tin [1].", 1).semantic_refusal is True
    assert parse_answer("Thông tin trong tài liệu [1].", 1).citation_indices == (1,)
    with pytest.raises(ValueError):
        parse_answer("Thông tin [2].", 1)  # out of range


class _Auth:
    async def issue(self, _context):
        return OpaqueActorDelegation("ref"), datetime.now(UTC) + timedelta(seconds=60)

    async def revoke(self, _reference):
        return None


class _Retrieval:
    def __init__(self, evidence):
        self.evidence = evidence

    async def retrieve(self, request, _reference):
        return RetrievalBatch(
            request.request_id, "A", "r1", "i1", "e1", tuple(self.evidence)
        )


class _LLM:
    def __init__(self, content):
        self.content = content
        self.calls = 0

    async def generate(self, _request):
        self.calls += 1
        return LLMResponse(content=self.content, model="fake")


def _pipeline(llm_content):
    evidence = [
        Evidence(
            evidence_id="ev-1",
            document_id="doc-1",
            document_name="Guide",
            text="Dependency Injection supplies dependencies from outside.",
            rank=1,
        )
    ]
    llm = _LLM(llm_content)
    return (
        AIPipeline(
            retrieval_client=_Retrieval(evidence),
            llm_provider=llm,
            auth_delegation_client=_Auth(),
        ),
        llm,
    )


async def _run(pipeline):
    return await pipeline.run(
        "Câu hỏi?",
        TenantContext("tenant-1", "user-1", "course-1", "req-1"),
        DelegationIssueContext(
            "tenant-1", "course-1", "user-1", "req-1", "tokenAdmin=x", "csrf"
        ),
    )


@pytest.mark.asyncio
async def test_pipeline_turns_a_plain_refusal_into_insufficient_evidence():
    pipeline, llm = _pipeline(PLAIN_REFUSAL)
    result = await _run(pipeline)
    assert result.result_state == "insufficient_evidence"
    assert result.answer == RefusalPolicy.get_refusal("insufficient_evidence")
    assert result.citations == []
    assert result.metadata["reason"] == "semantic_refusal"
    assert result.metadata["llm_called"] is True
    assert llm.calls == 1


@pytest.mark.asyncio
async def test_pipeline_never_releases_an_uncited_claim():
    pipeline, llm = _pipeline("Hạn nộp bài là ngày 20 tháng 12.")
    result = await _run(pipeline)
    # D08 phase 1: one retry, then a refusal; the uncited claim is never shown.
    assert result.result_state == "insufficient_evidence"
    assert result.metadata["reason"] == "citation_invalid"
    assert result.citations == []
    assert "20 tháng 12" not in result.answer
    assert llm.calls == 2
