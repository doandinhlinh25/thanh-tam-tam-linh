"""Follow-up questions through ChatService and real Mongo; retrieval and LLM are stubs."""

import re
from datetime import UTC, datetime, timedelta

import pytest

from app.ai.llm.schemas import LLMResponse
from app.ai.pipeline import AIPipeline
from app.ai.retrieval.result import RetrievalBatch
from app.domain.entities.conversation import Conversation
from app.domain.entities.message import Message
from app.domain.value_objects.evidence import Evidence
from app.domain.value_objects.tenant_context import TenantContext
from app.integrations.auth_actor_delegation.context import (
    DelegationIssueContext,
    OpaqueActorDelegation,
)
from app.services.chat_service import ChatService

FACT = "Dependency Injection supplies dependencies from outside."
STANDALONE = "Giải thích kỹ hơn về Dependency Injection"


class _Auth:
    async def issue(self, _context):
        return OpaqueActorDelegation("ref"), datetime.now(UTC) + timedelta(seconds=60)

    async def revoke(self, _reference):
        return None


class _KeywordRetrieval:
    """Finds the document only when the query names its topic."""

    def __init__(self):
        self.queries = []

    async def retrieve(self, request, _reference):
        self.queries.append(request.query)
        found = "dependency injection" in request.query.lower()
        evidence = Evidence(
            evidence_id="ev-1",
            document_id="doc-1",
            document_name="Guide",
            text=FACT,
            rank=1,
        )
        return RetrievalBatch(
            request.request_id, "A", "r1", "i1", "e1", (evidence,) if found else ()
        )


class _LLM:
    """Answers from Context, rewrites when shown a transcript, else KNOWLEDGE."""

    def __init__(self):
        self.rewrite_prompts = []

    async def generate(self, request):
        prompt = request.messages[-1].content
        if "<conversation>" in prompt:
            self.rewrite_prompts.append(prompt)
            known = re.search("dependency injection", prompt, re.IGNORECASE)
            content = STANDALONE if known else "giải thích kỹ hơn đi"
        elif FACT in prompt:
            content = f"{FACT[:-1]} [1]."
        else:
            content = "KNOWLEDGE"
        return LLMResponse(
            content=content,
            model="stub",
            prompt_tokens=10,
            completion_tokens=5,
            total_tokens=15,
        )


def _service(uow, llm, retrieval, user="u1"):
    return ChatService(
        uow=uow,
        pipeline=AIPipeline(
            retrieval_client=retrieval,
            llm_provider=llm,
            auth_delegation_client=_Auth(),
            conversation_enabled=True,
        ),
        delegation_context=DelegationIssueContext(
            "t1", "c1", user, "req-1", "tokenAdmin=x", "csrf"
        ),
    )


@pytest.mark.asyncio
async def test_follow_up_finds_the_document_of_the_previous_question(mongo_uow):
    llm, retrieval = _LLM(), _KeywordRetrieval()
    service = _service(mongo_uow, llm, retrieval)
    context = TenantContext("t1", "u1", "c1", "req-1")

    first = await service.answer_question(context, "Dependency Injection là gì?")
    assert first.status == "answered"
    second = await service.answer_question(
        context, "giải thích kỹ hơn đi", conversation_id=first.conversation_id
    )

    assert second.status == "answered"
    assert len(second.citations) == 1
    assert retrieval.queries == ["Dependency Injection là gì?", STANDALONE]
    messages = await mongo_uow.messages.list_by_conversation(
        first.conversation_id, "t1", "u1"
    )
    # History keeps the student's own words, not the rewritten question.
    assert messages[2].content == "giải thích kỹ hơn đi"
    usage = [row async for row in mongo_uow.database["inference_usage"].find({})]
    assert sorted(row["totalTokens"] for row in usage) == [15, 30]


@pytest.mark.asyncio
async def test_recent_messages_are_the_newest_and_scoped_to_the_owner(mongo_uow):
    created = datetime(2026, 1, 1, tzinfo=UTC)
    await mongo_uow.conversations.save(
        Conversation(
            id="conv-1",
            tenant_id="t1",
            user_id="u1",
            course_id="c1",
            source_scope="course_only",
            title="t",
            created_at=created,
            updated_at=created,
        )
    )
    for index in range(5):
        await mongo_uow.messages.save(
            Message(
                f"m{index}",
                "conv-1",
                "user",
                f"q{index}",
                created + timedelta(seconds=index),
            )
        )
    await mongo_uow.commit()
    repo = mongo_uow.messages
    recent = await repo.list_recent("conv-1", "t1", "u1", limit=3)
    assert [m.content for m in recent] == ["q2", "q3", "q4"]
    assert await repo.list_recent("conv-1", "t1", "u2", limit=3) == []
    assert await repo.list_recent("conv-1", "t2", "u1", limit=3) == []
