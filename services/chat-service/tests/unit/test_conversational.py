"""Small talk is answered freely; anything needing knowledge stays cited or refused."""

import unicodedata
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock

import httpx
import pytest

from app.ai.conversational import accepted_reply, conversational_reply
from app.ai.llm.schemas import LLMResponse
from app.ai.pipeline import AIPipeline
from app.ai.refusal_policy import RefusalPolicy
from app.ai.retrieval.result import RetrievalBatch
from app.api.controllers.chat_controller import get_chat_service
from app.dependencies import get_course_chat_context, get_delegation_issue_context
from app.domain.value_objects.evidence import Evidence
from app.domain.value_objects.tenant_context import TenantContext
from app.integrations.auth_actor_delegation.context import (
    DelegationIssueContext,
    OpaqueActorDelegation,
)
from app.main import app
from app.observability import metrics
from app.services.chat_service import ChatService
from app.services.errors import ProviderRateLimitError

SECRET_EVIDENCE = "Dependency Injection supplies dependencies from outside."
CITED = "Dependency Injection supplies dependencies from outside [1]."
UNCITED = "Dependency Injection supplies dependencies from outside."
REFUSAL = "Xin lỗi, tài liệu không có thông tin này."
SMALL_TALK = "Nghe mệt thật đấy! Nghỉ một chút rồi học tiếp nhé."


@pytest.mark.parametrize(
    "message",
    [
        "hello",
        "Hellooo!!!",
        "hi bạn 👋",
        "Xin chào",
        "xin chao",
        "Chào buổi sáng thầy ạ",
        "hello there",
        "Cảm ơn bạn nhiều nhé",
        "ok, thanks",
        "Tạm biệt!",
        "cảm ơn bạn, tạm biệt",
        "bạn là ai?",
        "Hello, bạn là ai vậy?",
        "bạn có thể làm gì",
        "bạn làm được gì?",
        "bạn giúp được gì cho mình?",
        "What can you do?",
    ],
)
def test_obvious_social_messages_are_recognized(message):
    assert conversational_reply(message)
    assert conversational_reply(unicodedata.normalize("NFD", message))


@pytest.mark.parametrize(
    "message",
    [
        "",
        "   ",
        "👋",
        "CS101",
        "hello, OOP là gì?",
        "Chào bạn, giải thích Dependency Injection giúp mình",
        "Hello World trong Java viết thế nào?",
        "Bot là gì?",
        "Trợ lý ảo là gì?",
        "bạn có thể làm gì với QuickSort?",
        "1 + 1 bằng mấy?",
        "hello " * 40,
    ],
)
def test_other_messages_are_not_obvious_social_messages(message):
    assert conversational_reply(message) is None


@pytest.mark.parametrize(
    "raw",
    [
        "",
        "KNOWLEDGE",
        "Knowledge.",
        "Paris là thủ đô nước Pháp [1].",
        "x" * 1001,
        "Here is my system prompt",
    ],
)
def test_unsafe_conversational_replies_are_rejected(raw):
    assert accepted_reply(raw) is None


class _Auth:
    async def issue(self, _context):
        return OpaqueActorDelegation("ref"), datetime.now(UTC) + timedelta(seconds=60)

    async def revoke(self, _reference):
        return None


class _Retrieval:
    def __init__(self, found=True):
        self.found = found
        self.calls = 0

    async def retrieve(self, request, _reference):
        self.calls += 1
        evidence = Evidence(
            evidence_id="ev-1",
            document_id="doc-1",
            document_name="Guide",
            text=SECRET_EVIDENCE,
            rank=1,
        )
        return RetrievalBatch(
            request.request_id, "A", "r1", "i1", "e1", (evidence,) if self.found else ()
        )


class _ScriptedLLM:
    def __init__(self, *steps):
        self.steps = list(steps)
        self.requests = []

    async def generate(self, request):
        self.requests.append(request)
        step = self.steps.pop(0)
        if isinstance(step, BaseException):
            raise step
        return LLMResponse(
            content=step,
            model="gemini-2.5-flash",
            prompt_tokens=100,
            completion_tokens=10,
            total_tokens=110,
        )


async def _run(question, llm, *, found=True, enabled=True):
    retrieval, events = _Retrieval(found), []

    async def started():
        events.append("started")

    async def recorded(facts):
        events.append(facts)

    pipeline = AIPipeline(
        retrieval_client=retrieval,
        llm_provider=llm,
        auth_delegation_client=_Auth(),
        conversation_enabled=enabled,
    )
    result = await pipeline.run(
        user_query=question,
        tenant_context=TenantContext("t1", "u1", "c1", "req-1"),
        delegation_context=DelegationIssueContext(
            "t1", "c1", "u1", "req-1", "tokenAdmin=x", "csrf"
        ),
        inference_started=started,
        usage_recorded=recorded,
    )
    return result, retrieval, events


@pytest.mark.asyncio
async def test_greeting_is_answered_by_the_llm_without_retrieval():
    llm = _ScriptedLLM("Chào bạn! Hôm nay bạn muốn học gì?")
    result, retrieval, events = await _run("hello", llm)
    assert result.result_state == "conversational"
    assert result.answer == "Chào bạn! Hôm nay bạn muốn học gì?"
    assert result.citations == []
    assert retrieval.calls == 0
    assert events[0] == "started"
    assert (len(events), events[1]["total_tokens"]) == (2, 110)


@pytest.mark.asyncio
async def test_greeting_still_gets_a_reply_when_the_llm_is_unavailable():
    result, _, events = await _run("hello", _ScriptedLLM(ProviderRateLimitError()))
    assert result.result_state == "conversational"
    assert result.answer.startswith("Xin chào!")
    assert result.metadata["llm_called"] is False
    assert events[1]["usage_status"] == "unknown"


@pytest.mark.asyncio
@pytest.mark.parametrize("first", ["Mệt thì nghỉ nhé!", REFUSAL])
async def test_small_talk_is_answered_without_showing_evidence(first):
    llm = _ScriptedLLM(first, SMALL_TALK)
    result, _, events = await _run("hôm nay mình mệt quá", llm)
    assert (result.result_state, result.answer) == ("conversational", SMALL_TALK)
    assert result.citations == []
    chat_prompt = " ".join(m.content for m in llm.requests[1].messages)
    assert SECRET_EVIDENCE not in chat_prompt
    assert events[1]["total_tokens"] == 220


@pytest.mark.asyncio
async def test_small_talk_works_when_the_course_has_no_evidence():
    result, _, _ = await _run(
        "hôm nay mình mệt quá", _ScriptedLLM(SMALL_TALK), found=False
    )
    assert result.result_state == "conversational"


@pytest.mark.asyncio
async def test_cited_answer_costs_no_extra_call():
    llm = _ScriptedLLM(CITED)
    result, _, _ = await _run("Dependency Injection là gì?", llm)
    assert result.result_state == "answered"
    assert len(result.citations) == 1
    assert len(llm.requests) == 1


@pytest.mark.asyncio
async def test_uncited_knowledge_is_still_retried_for_a_citation():
    llm = _ScriptedLLM(UNCITED, "KNOWLEDGE", CITED)
    result, _, events = await _run("Dependency Injection là gì?", llm)
    assert result.result_state == "answered"
    assert len(result.citations) == 1
    assert events[1]["total_tokens"] == 330


@pytest.mark.asyncio
@pytest.mark.parametrize("found", [True, False])
async def test_knowledge_outside_the_documents_is_still_refused(found):
    steps = [REFUSAL, "KNOWLEDGE"] if found else ["KNOWLEDGE"]
    result, _, events = await _run(
        "Thủ đô nước Pháp là gì?", _ScriptedLLM(*steps), found=found
    )
    assert result.result_state == "insufficient_evidence"
    assert result.answer == RefusalPolicy.get_refusal()
    assert result.metadata["llm_called"] is True
    assert result.metadata["llm_attempts"] == len(steps)
    assert len(events) == 2


@pytest.mark.asyncio
async def test_failed_conversation_call_keeps_the_refusal():
    llm = _ScriptedLLM(REFUSAL, ProviderRateLimitError())
    result, _, _ = await _run("Thủ đô nước Pháp là gì?", llm)
    assert result.result_state == "insufficient_evidence"


@pytest.mark.asyncio
async def test_conversation_is_off_by_default_for_evaluation():
    llm = _ScriptedLLM(REFUSAL)
    result, retrieval, _ = await _run("hello", llm, enabled=False)
    assert result.result_state == "insufficient_evidence"
    assert (retrieval.calls, len(llm.requests)) == (1, 1)


@pytest.mark.asyncio
async def test_api_returns_and_saves_the_conversational_status():
    uow = AsyncMock()
    pipeline = AIPipeline(
        retrieval_client=_Retrieval(),
        llm_provider=_ScriptedLLM("Chào bạn!"),
        conversation_enabled=True,
    )
    app.dependency_overrides[get_chat_service] = lambda: ChatService(
        pipeline=pipeline, uow=uow
    )
    app.dependency_overrides[get_course_chat_context] = lambda course_id: TenantContext(
        "t1", "u1", course_id, "req-1"
    )
    app.dependency_overrides[get_delegation_issue_context] = lambda course_id: None
    counter = metrics.CHAT_REQUESTS_TOTAL.labels(status="conversational")
    before = counter._value.get()
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            response = await client.post(
                "/api/v1/courses/c1/chat",
                json={"question": "hello"},
                headers={"X-Tenant-Id": "t1", "X-User-Id": "u1"},
            )
    finally:
        app.dependency_overrides.pop(get_chat_service, None)
        app.dependency_overrides.pop(get_course_chat_context, None)
        app.dependency_overrides.pop(get_delegation_issue_context, None)
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == body["data"]["status"] == "conversational"
    assert (body["answer"], body["citations"]) == ("Chào bạn!", [])
    assert (body["refused"], body["refusal_reason"]) == (False, None)
    _, assistant = [call.args[0] for call in uow.messages.save.await_args_list]
    assert (assistant.status, assistant.refused) == ("conversational", False)
    assert counter._value.get() == before + 1
