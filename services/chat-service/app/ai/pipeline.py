"""Canonical, fail-closed Retrieval-to-answer pipeline."""

import asyncio
import hashlib
import re
import time
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass, field
from types import TracebackType
from typing import Any, Self

from app.ai.answer_parser import ParsedAnswer, parse_answer
from app.ai.answer_validator import AnswerValidator
from app.ai.citation_validator import CitationValidator
from app.ai.context_builder import ContextBuilder
from app.ai.conversational import (
    CONVERSATIONAL,
    accepted_reply,
    conversational_reply,
)
from app.ai.evidence_gate import EvidenceGate
from app.ai.follow_up import (
    MAX_QUESTION_LENGTH,
    REWRITE_TIMEOUT_SECONDS,
    accepted_question,
    rewrite_prompt,
)
from app.ai.llm.base import BaseLLMProvider
from app.ai.llm.factory import LLMFactory
from app.ai.llm.schemas import LLMMessage, LLMRequest
from app.ai.prompts.loader import load_prompt
from app.ai.refusal_policy import RefusalPolicy
from app.ai.retrieval.client import RetrievalClient
from app.ai.retrieval.schemas import SearchRequest
from app.domain.value_objects.citation import ChatCitation
from app.domain.value_objects.retrieval_provenance import RetrievalProvenance
from app.domain.value_objects.tenant_context import TenantContext
from app.integrations.auth_actor_delegation.context import DelegationIssueContext
from app.integrations.auth_actor_delegation.errors import ActorDelegationException
from app.integrations.auth_actor_delegation.lifecycle import run_with_delegation
from app.integrations.final_authority import (
    ExposedSourceRef,
    FinalAuthorityVerifier,
)
from app.observability import metrics
from app.services.errors import (
    FinalAuthorityDeniedError,
    FinalAuthorityUnavailableError,
    LLMServiceError,
)

CITATION_RETRY_INSTRUCTION = (
    "Câu trả lời trước có trích dẫn không hợp lệ hoặc không được Context hỗ trợ. "
    "Hãy trả lời lại: mỗi khẳng định thực tế phải kèm chỉ số dạng [n] với n từ 1 "
    "đến {count}, chỉ dùng thông tin trong Context. Nếu không đủ căn cứ, hãy từ "
    "chối lịch sự và không kèm trích dẫn."
)


_CITATION_BRACKET = re.compile(r"[\[【［]")


def _raw_text(response: Any) -> str:
    raw = (
        response.content
        if hasattr(response, "content")
        else getattr(response, "text", "")
    )
    return str(raw or "")


def _token_counts(response: Any) -> tuple[Any, Any, Any]:
    input_tokens = getattr(response, "prompt_tokens", None)
    output_tokens = getattr(response, "completion_tokens", None)
    total_tokens = getattr(response, "total_tokens", None)
    usage = getattr(response, "usage", None)
    if usage is not None:
        input_tokens = getattr(usage, "input_tokens", input_tokens)
        output_tokens = getattr(usage, "output_tokens", output_tokens)
        total_tokens = getattr(usage, "total_tokens", total_tokens)
    if total_tokens is None and input_tokens is not None and output_tokens is not None:
        total_tokens = input_tokens + output_tokens
    return input_tokens, output_tokens, total_tokens


def _combined_usage(responses: list[Any]) -> dict[str, Any]:
    """Usage facts for one inference operation, summed over its LLM calls.

    A count is kept only when every call reported it, so a partial sum is never
    presented as the operation's real usage. ``model`` is the last call's, so pass
    the call that produced the answer last. ``mixed_models`` means that a backup
    model handled only some of the calls.
    """
    if not responses:
        # Every call failed, so the provider reported nothing.
        return {
            "model": None,
            "input_tokens": None,
            "output_tokens": None,
            "total_tokens": None,
            "usage_status": "unknown",
            "provider_outcome": "unknown",
            "mixed_models": False,
        }
    per_call = [_token_counts(response) for response in responses]
    combined = []
    for position in range(3):
        values = [counts[position] for counts in per_call]
        combined.append(
            sum(values)
            if all(isinstance(v, int) and not isinstance(v, bool) for v in values)
            else None
        )
    input_tokens, output_tokens, total_tokens = combined
    present = sum(value is not None for value in combined)
    return {
        "model": getattr(responses[-1], "model", None),
        "input_tokens": input_tokens,
        "output_tokens": output_tokens,
        "total_tokens": total_tokens,
        "usage_status": (
            "known" if present == 3 else "partial" if present else "not_returned"
        ),
        "provider_outcome": "success",
        "mixed_models": len({getattr(r, "model", None) for r in responses}) > 1,
    }


@dataclass
class PipelineResult:
    result_state: str
    answer: str
    citations: list[ChatCitation] = field(default_factory=list)
    metadata: dict[str, Any] = field(default_factory=dict)
    retrieval_provenance: RetrievalProvenance | None = None

    @property
    def status(self) -> str:
        return self.result_state

    @property
    def answer_text(self) -> str:
        return self.answer

    def __getitem__(self, item: str) -> Any:
        if item in {"result_state", "answer", "citations", "metadata"}:
            return getattr(self, item)
        if item == "status":
            return self.status
        raise KeyError(item)

    def to_dict(self) -> dict[str, Any]:
        return {
            "result_state": self.result_state,
            "status": self.status,
            "answer": self.answer,
            "citations": [citation.to_dict() for citation in self.citations],
            "metadata": self.metadata,
        }


class AIPipeline:
    # One answer plus one bounded retry after an invalid citation (D08 phase 1).
    MAX_ANSWER_ATTEMPTS = 2

    def __init__(
        self,
        retrieval_client: RetrievalClient | None = None,
        evidence_gate: EvidenceGate | None = None,
        context_builder: ContextBuilder | None = None,
        citation_validator: CitationValidator | None = None,
        answer_validator: AnswerValidator | None = None,
        llm_provider: BaseLLMProvider | None = None,
        min_confidence: float | None = None,
        auth_delegation_client: Any | None = None,
        final_authority_verifier: FinalAuthorityVerifier | None = None,
        require_final_authority: bool = False,
        conversation_enabled: bool = False,
    ):
        self._owns_retrieval_client = retrieval_client is None
        self.retrieval_client = retrieval_client or RetrievalClient()
        self.auth_delegation_client = auth_delegation_client
        self.final_authority_verifier = final_authority_verifier
        self.require_final_authority = require_final_authority
        # Off for evaluation, which measures cited answers and refusals only.
        self.conversation_enabled = conversation_enabled
        self.evidence_gate = evidence_gate or EvidenceGate(
            min_confidence=min_confidence
        )
        self.context_builder = context_builder or ContextBuilder()
        self.citation_validator = citation_validator or CitationValidator()
        self.answer_validator = answer_validator or AnswerValidator()
        self._llm_provider = llm_provider

    @property
    def llm_provider(self) -> BaseLLMProvider:
        if self._llm_provider is None:
            self._llm_provider = LLMFactory.get_provider()
        return self._llm_provider

    async def run(
        self,
        user_query: str,
        tenant_context: TenantContext | dict[str, Any],
        delegation_context: DelegationIssueContext | None = None,
        *,
        history: Sequence[Any] = (),
        inference_started: Callable[[], Awaitable[None]] | None = None,
        usage_recorded: Callable[[dict[str, Any]], Awaitable[None]] | None = None,
    ) -> PipelineResult:
        started = time.perf_counter()
        if not user_query or not user_query.strip():
            return PipelineResult(
                "insufficient_evidence",
                RefusalPolicy.get_refusal("empty_query"),
                metadata={
                    "reason": "empty_query",
                    "variant": "A",
                    "llm_called": False,
                    "latency_ms": int((time.perf_counter() - started) * 1000),
                },
            )
        social = conversational_reply(user_query) if self.conversation_enabled else None
        if social is not None:
            if inference_started is not None:
                await inference_started()
            chat_responses: list[Any] = []
            reply = await self._converse(user_query, chat_responses)
            if usage_recorded is not None:
                await usage_recorded(_combined_usage(chat_responses))
            return self._conversational_result(reply or social, chat_responses, started)
        if self.auth_delegation_client is None or delegation_context is None:
            raise ActorDelegationException("Actor delegation is unavailable.")
        tenant_id = (
            tenant_context.tenant_id
            if isinstance(tenant_context, TenantContext)
            else str(tenant_context.get("tenant_id", ""))
        )
        course_id = (
            tenant_context.course_id
            if isinstance(tenant_context, TenantContext)
            else str(tenant_context.get("course_id", ""))
        )
        actor_id = (
            tenant_context.user_id
            if isinstance(tenant_context, TenantContext)
            else str(tenant_context.get("user_id", ""))
        )
        request_id = delegation_context.request_id
        if len(user_query) > 4000:
            from app.core.exceptions import ValidationException

            raise ValidationException("Question is invalid.")
        # Earlier turns only make the question standalone; they are never evidence.
        rewrite_responses: list[Any] = []
        original_query = user_query
        if history:
            user_query = await self._standalone_question(
                user_query, history, rewrite_responses
            )
        request = SearchRequest(
            request_id=request_id,
            scope="course_only",
            tenant_id=tenant_id,
            course_id=course_id,
            actor_user_id=actor_id,
            action="chat:ask",
            query=user_query,
            candidate_k=20,
            final_k=8,
            pipeline_variant="A",
        )

        async def retrieve(reference):
            return await self.retrieval_client.retrieve(request, reference)

        # The retrieval step includes the actor delegation issue/revoke round trip.
        retrieval_started = time.perf_counter()
        try:
            batch = await run_with_delegation(
                delegation_context, self.auth_delegation_client, retrieve
            )
        finally:
            metrics.observe_step("retrieval", time.perf_counter() - retrieval_started)
        provenance = RetrievalProvenance(
            batch.pipeline_variant,
            batch.retriever_version,
            batch.index_version,
            batch.embedding_model_version,
        )
        candidates = list(batch.candidates)
        common = {
            "variant": batch.pipeline_variant,
            "retriever_version": batch.retriever_version,
            "index_version": batch.index_version,
            "embedding_model_version": batch.embedding_model_version,
            "request_id": batch.request_id,
            "candidates_count": len(candidates),
            "latency_ms": int((time.perf_counter() - started) * 1000),
            "llm_called": False,
            "reranker_version": None,
            "llm_model": None,
            "prompt_version": None,
        }
        if history:
            common["question_rewritten"] = user_query != original_query
        # Starts with the rewrite, so its tokens are part of this operation's usage.
        chat_responses = [*rewrite_responses]
        if not candidates:
            if self.conversation_enabled:
                if inference_started is not None:
                    await inference_started()
                reply = await self._converse(user_query, chat_responses)
                if usage_recorded is not None:
                    await usage_recorded(_combined_usage(chat_responses))
                if reply is not None:
                    return self._conversational_result(
                        reply, chat_responses, started, provenance
                    )
                common["llm_called"] = True
                common["llm_attempts"] = len(chat_responses)
            return PipelineResult(
                "insufficient_evidence",
                RefusalPolicy.get_refusal("insufficient_evidence"),
                metadata={**common, "reason": "insufficient_evidence"},
                retrieval_provenance=provenance,
            )

        context = self.context_builder.build_context(candidates)
        system = load_prompt("v1", "system")
        template = load_prompt("v1", "answer")
        prompt = (
            template.replace("{{ context }}", context)
            .replace("{{context}}", context)
            .replace("{{ question }}", user_query)
            .replace("{{question}}", user_query)
        )
        messages = [
            LLMMessage(role="system", content=system),
            LLMMessage(role="user", content=prompt),
        ]
        if inference_started is not None:
            await inference_started()
        responses: list[Any] = []
        parsed: ParsedAnswer | None = None
        for attempt in range(self.MAX_ANSWER_ATTEMPTS):
            if attempt:
                # D08 phase 1: one bounded retry after an invalid or unsupported
                # citation, telling the model what was wrong.
                messages = [
                    *messages,
                    LLMMessage(role="assistant", content=_raw_text(responses[-1])),
                    LLMMessage(
                        role="user",
                        content=CITATION_RETRY_INSTRUCTION.format(
                            count=len(candidates)
                        ),
                    ),
                ]
            llm_started = time.perf_counter()
            try:
                response = await self.llm_provider.generate(
                    LLMRequest(messages=messages, temperature=0.1)
                )
            except Exception:
                if responses and usage_recorded is not None:
                    await usage_recorded(_combined_usage([*chat_responses, *responses]))
                raise
            finally:
                metrics.observe_step("llm", time.perf_counter() - llm_started)
            responses.append(response)
            parsed = self._checked_answer(_raw_text(response), candidates)
            if (
                self.conversation_enabled
                and attempt == 0
                and (parsed is None or parsed.semantic_refusal)
                and not _CITATION_BRACKET.search(_raw_text(response))
            ):
                # An uncited answer or a refusal may just be small talk.
                reply = await self._converse(user_query, chat_responses)
                if reply is not None:
                    all_responses = [*responses, *chat_responses]
                    if usage_recorded is not None:
                        await usage_recorded(_combined_usage(all_responses))
                    # No source is exposed, so there is no authority to re-verify.
                    return self._conversational_result(
                        reply, all_responses, started, provenance
                    )
            if parsed is not None:
                break
        if usage_recorded is not None:
            await usage_recorded(_combined_usage([*chat_responses, *responses]))
        if self.require_final_authority:
            verifier = self.final_authority_verifier
            if verifier is None or delegation_context is None:
                raise FinalAuthorityUnavailableError()
            sources = tuple(
                ExposedSourceRef(
                    document_id=candidate.document_id,
                    document_version=candidate.document_version,
                    evidence_id=candidate.evidence_id,
                    chunk_id=candidate.chunk_id,
                    page_from=candidate.page_from,
                    page_to=candidate.page_to,
                    index_version=batch.index_version,
                    text_sha256=hashlib.sha256(
                        candidate.text.encode("utf-8")
                    ).hexdigest(),
                )
                for candidate in candidates
            )
            if any(
                not source.document_id.strip()
                or not source.evidence_id.strip()
                or type(source.document_version) is not int
                or source.document_version < 1
                for source in sources
            ):
                raise FinalAuthorityUnavailableError()
            deadline = started + 55.0
            if time.monotonic() >= deadline:
                raise FinalAuthorityUnavailableError()
            try:
                async with asyncio.timeout_at(deadline):
                    verified = await verifier.verify_current_sources(
                        context=(
                            tenant_context
                            if isinstance(tenant_context, TenantContext)
                            else TenantContext(
                                tenant_id=tenant_id,
                                user_id=actor_id,
                                course_id=course_id,
                                request_id=request_id,
                            )
                        ),
                        delegation_context=delegation_context,
                        sources=sources,
                        deadline=deadline,
                    )
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001 - upstream failures must fail closed.
                raise FinalAuthorityUnavailableError() from None
            if verified is not True:
                raise FinalAuthorityDeniedError()
        response = responses[-1]
        model = getattr(response, "model", "")
        llm_metadata = {
            **common,
            "latency_ms": int((time.perf_counter() - started) * 1000),
            "llm_called": True,
            "llm_attempts": len(responses) + len(chat_responses),
            "llm_model": model,
            "model": model,
            "prompt_version": "v1",
        }
        if parsed is None:
            return PipelineResult(
                "insufficient_evidence",
                RefusalPolicy.get_refusal("insufficient_evidence"),
                metadata={**llm_metadata, "reason": "citation_invalid"},
                retrieval_provenance=provenance,
            )
        if parsed.semantic_refusal:
            return PipelineResult(
                "insufficient_evidence",
                RefusalPolicy.get_refusal("insufficient_evidence"),
                metadata={
                    **llm_metadata,
                    "reason": "semantic_refusal",
                    "prompt_tokens": getattr(response, "prompt_tokens", 0),
                    "completion_tokens": getattr(response, "completion_tokens", 0),
                    "total_tokens": getattr(response, "total_tokens", 0),
                },
                retrieval_provenance=provenance,
            )
        citations = self.citation_validator.build_citations(parsed.text, candidates)
        return PipelineResult(
            "answered",
            parsed.text,
            citations,
            {
                **llm_metadata,
                "prompt_tokens": getattr(response, "prompt_tokens", None),
                "completion_tokens": getattr(response, "completion_tokens", None),
                "total_tokens": getattr(response, "total_tokens", None),
                "candidates_count": len(candidates),
            },
            provenance,
        )

    async def _standalone_question(
        self, user_query: str, history: Sequence[Any], responses: list[Any]
    ) -> str:
        """Rewrite a follow-up so it names its topic; fall back to it unchanged."""
        if len(user_query) > MAX_QUESTION_LENGTH:
            return user_query
        llm_started = time.perf_counter()
        try:
            async with asyncio.timeout(REWRITE_TIMEOUT_SECONDS):
                response = await self.llm_provider.generate(
                    LLMRequest(
                        messages=[
                            LLMMessage(
                                role="system", content=load_prompt("v1", "rewrite")
                            ),
                            LLMMessage(
                                role="user", content=rewrite_prompt(history, user_query)
                            ),
                        ],
                        temperature=0.0,
                    )
                )
        except (LLMServiceError, TimeoutError):
            return user_query
        finally:
            metrics.observe_step("llm", time.perf_counter() - llm_started)
        responses.append(response)
        return accepted_question(_raw_text(response)) or user_query

    async def _converse(self, user_query: str, responses: list[Any]) -> str | None:
        """Ask the LLM for a conversational reply, without any course evidence.

        ``None`` means the message needs knowledge or the call failed; the caller
        then keeps its evidence-based outcome.
        """
        llm_started = time.perf_counter()
        try:
            response = await self.llm_provider.generate(
                LLMRequest(
                    messages=[
                        LLMMessage(role="system", content=load_prompt("v1", "chat")),
                        LLMMessage(role="user", content=user_query),
                    ],
                    temperature=0.5,
                )
            )
        except LLMServiceError:
            return None
        finally:
            metrics.observe_step("llm", time.perf_counter() - llm_started)
        responses.append(response)
        return accepted_reply(_raw_text(response))

    @staticmethod
    def _conversational_result(
        reply: str,
        responses: list[Any],
        started: float,
        provenance: RetrievalProvenance | None = None,
    ) -> PipelineResult:
        usage = _combined_usage(responses)
        return PipelineResult(
            CONVERSATIONAL,
            reply,
            metadata={
                "reason": "conversation",
                "llm_called": bool(responses),
                "llm_attempts": len(responses),
                "llm_model": usage["model"],
                "prompt_version": "v1" if responses else None,
                "prompt_tokens": usage["input_tokens"],
                "completion_tokens": usage["output_tokens"],
                "total_tokens": usage["total_tokens"],
                "latency_ms": int((time.perf_counter() - started) * 1000),
            },
            retrieval_provenance=provenance,
        )

    def _checked_answer(self, raw: str, candidates: list[Any]) -> ParsedAnswer | None:
        """Parse and verify one LLM answer; ``None`` means its citations fail."""
        try:
            parsed = parse_answer(raw, len(candidates))
        except ValueError:
            return None
        if parsed.semantic_refusal:
            return parsed
        if not self.citation_validator.validate_citations(parsed.text, candidates):
            return None
        cited_candidates = [candidates[index - 1] for index in parsed.citation_indices]
        cited_context = self.context_builder.build_context(cited_candidates)
        if not self.answer_validator.validate(parsed.text, cited_context):
            return None
        return parsed

    async def close(self) -> None:
        if self._owns_retrieval_client and hasattr(self.retrieval_client, "close"):
            await self.retrieval_client.close()

    async def aclose(self) -> None:
        await self.close()

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc_val: BaseException | None,
        exc_tb: TracebackType | None,
    ) -> None:
        await self.close()
