"""Chat service orchestrating RAG query workflow and persistence."""

import hashlib
import hmac
import json
import time
import uuid
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any, Self

from app.ai.follow_up import HISTORY_MESSAGES
from app.ai.pipeline import AIPipeline, PipelineResult
from app.core.config import get_settings
from app.core.exceptions import (
    ConflictException,
    NotFoundException,
    QuotaExceededException,
)
from app.domain.entities.chat_operation import ChatOperation
from app.domain.entities.conversation import Conversation
from app.domain.entities.inference_usage import InferenceUsage
from app.domain.entities.message import Message
from app.domain.repositories.conversation_repository import IConversationRepository
from app.domain.repositories.message_repository import IMessageRepository
from app.domain.value_objects.tenant_context import TenantContext
from app.integrations.auth_actor_delegation.context import DelegationIssueContext
from app.integrations.database.unit_of_work import UnitOfWork
from app.observability import metrics
from app.repositories.mongodb.usage_repository import (
    seconds_until_reset,
    utc_day_start,
)
from app.services.errors import (
    FinalAuthorityUnavailableError,
    IdempotencyConfigurationError,
    IdempotencyConflictError,
    IdempotencyInProgressError,
    IdempotencyOutcomeUnresolvedError,
)
from app.services.pricing import estimate_cost


@dataclass
class ChatServiceResult(PipelineResult):
    """Result object bridging PipelineResult and OpenAPI response envelope."""

    request_id: str = ""
    conversation_id: str = ""
    message_id: str = ""
    source_scope: str = "course_only"
    status: str = "answered"
    successful: bool = True
    data: dict[str, Any] = field(default_factory=dict)
    error: Any | None = None
    refused: bool = False
    refusal_reason: str | None = None

    def __getitem__(self, item: str) -> Any:
        if item in (
            "successful",
            "data",
            "error",
            "conversation_id",
            "message_id",
            "refused",
            "refusal_reason",
            "source_scope",
            "request_id",
        ):
            return getattr(self, item)
        return super().__getitem__(item)

    def to_envelope(self) -> dict[str, Any]:
        return {
            "successful": self.successful,
            "data": self.data,
            "error": self.error,
        }


def _get_attr_or_key(obj: Any, *keys: str, default: Any = None) -> Any:
    for k in keys:
        if isinstance(obj, dict):
            if k in obj and obj[k] is not None:
                return obj[k]
        elif hasattr(obj, k):
            v = getattr(obj, k)
            if v is not None:
                return v
    return default


def _generate_title(question: str) -> str:
    cleaned = " ".join(question.strip().split())
    if not cleaned:
        return "Cuộc trò chuyện mới"
    if len(cleaned) <= 50:
        return cleaned
    return cleaned[:47] + "..."


class ChatService:
    """Coordinates context retrieval, evidence gating, LLM response, citation validation, and persistence."""

    def __init__(
        self,
        pipeline: AIPipeline | None = None,
        uow: UnitOfWork | None = None,
        conversation_repo: IConversationRepository | None = None,
        message_repo: IMessageRepository | None = None,
        owns_pipeline: bool | None = None,
        delegation_context: DelegationIssueContext | None = None,
        auth_delegation_client: Any | None = None,
        idempotency_key_ring: Mapping[str, str] | None = None,
        idempotency_key_version: str = "v1",
        provider_name: str = "configured",
        usage_repo: Any | None = None,
        tenant_daily_request_limit: int = 0,
        billing_tier: str | None = None,
        quota_consumer: Callable[[TenantContext, str], Awaitable[Any]] | None = None,
    ):
        self.usage_repo = usage_repo
        # When set, Tenant owns the daily quota and the local counter is unused.
        self.quota_consumer = quota_consumer
        if billing_tier is None:
            billing_tier = get_settings().LLM_BILLING_TIER
        self.billing_tier = "free" if billing_tier == "free" else "paid"
        self.tenant_daily_request_limit = (
            tenant_daily_request_limit
            if isinstance(tenant_daily_request_limit, int)
            and not isinstance(tenant_daily_request_limit, bool)
            and tenant_daily_request_limit > 0
            else 0
        )
        self._owns_pipeline = (
            pipeline is None if owns_pipeline is None else owns_pipeline
        )
        self._pipeline_closed = False
        self.pipeline = (
            pipeline
            if pipeline is not None
            else (
                AIPipeline()
                if auth_delegation_client is None
                else AIPipeline(auth_delegation_client=auth_delegation_client)
            )
        )
        self.delegation_context = delegation_context
        self.uow = uow
        self.conversation_repo = conversation_repo
        self.message_repo = message_repo
        self.idempotency_key_ring = dict(idempotency_key_ring or {})
        self.idempotency_key_version = idempotency_key_version
        self.provider_name = provider_name

    async def answer_question(
        self,
        context: TenantContext,
        question: str,
        conversation_id: str | None = None,
        source_scope: str | None = None,
        idempotency_key: str | None = None,
    ) -> ChatServiceResult:
        """Answer a question and record its outcome in Prometheus metrics.

        Outcomes are counted only after the answer is committed, so a failure
        while persisting is a technical error, not an answer.
        """
        started = time.perf_counter()
        try:
            result = await self._answer_question(
                context, question, conversation_id, source_scope, idempotency_key
            )
        except Exception as exc:
            status, code = metrics.classify_failure(exc)
            metrics.record_request(status)
            if code is not None:
                metrics.record_technical_error(code)
            raise
        else:
            metrics.record_request(result.status)
            if result.status == "insufficient_evidence":
                reason = (result.metadata or {}).get("reason", "insufficient_evidence")
                metrics.record_refusal(reason)
            metrics.record_tokens(result.metadata)
            return result
        finally:
            metrics.observe_step("total", time.perf_counter() - started)

    async def _answer_question(
        self,
        context: TenantContext,
        question: str,
        conversation_id: str | None = None,
        source_scope: str | None = None,
        idempotency_key: str | None = None,
    ) -> ChatServiceResult:
        """Answer user question using RAG AI pipeline with persistence."""
        scope = source_scope or "course_only"
        active_conv_id = conversation_id or getattr(context, "conversation_id", None)
        is_existing_conversation = bool(active_conv_id)

        conv_repo = self.conversation_repo
        msg_repo = self.message_repo
        active_uow = self.uow

        if active_uow is None:
            raise RuntimeError("Chat persistence unit of work is required")
        if not conv_repo or not msg_repo:
            conv_repo = active_uow.conversations
            msg_repo = active_uow.messages

        operation_repo = (
            getattr(active_uow, "operations", None)
            if isinstance(active_uow, UnitOfWork)
            else None
        )
        usage_repo = (
            getattr(active_uow, "usage", None) if operation_repo is not None else None
        )
        operation_id = str(uuid.uuid4())
        inference_attempt_id = str(uuid.uuid4())
        operation_owned = False
        inference_has_started = False
        usage_has_been_recorded = False
        try:
            if operation_repo is not None:
                key_hash = None
                payload_fingerprint = None
                fingerprint_key_version = None
                if idempotency_key is not None:
                    try:
                        key_uuid = uuid.UUID(idempotency_key)
                    except (ValueError, TypeError, AttributeError):
                        from app.core.exceptions import ValidationException

                        raise ValidationException(
                            "Idempotency-Key must be UUIDv4."
                        ) from None
                    if key_uuid.version != 4:
                        from app.core.exceptions import ValidationException

                        raise ValidationException("Idempotency-Key must be UUIDv4.")
                    if (
                        not self.idempotency_key_ring
                        or self.idempotency_key_version not in self.idempotency_key_ring
                    ):
                        raise IdempotencyConfigurationError()
                    canonical_key = str(key_uuid)
                    key_hash = hashlib.sha256(canonical_key.encode()).hexdigest()
                    fingerprint_key_version = self.idempotency_key_version
                    fingerprint_input = json.dumps(
                        {
                            "course_id": context.course_id,
                            "conversation_id": conversation_id
                            or getattr(context, "conversation_id", None),
                            "source_scope": scope,
                            "question": question,
                        },
                        ensure_ascii=False,
                        sort_keys=True,
                        separators=(",", ":"),
                    ).encode("utf-8")
                    payload_fingerprint = hmac.new(
                        self.idempotency_key_ring[fingerprint_key_version].encode(
                            "utf-8"
                        ),
                        fingerprint_input,
                        hashlib.sha256,
                    ).hexdigest()
                operation = ChatOperation(
                    tenant_id=context.tenant_id,
                    user_id=context.user_id,
                    course_id=context.course_id or "",
                    operation_id=operation_id,
                    correlation_request_id=context.request_id,
                    payload_fingerprint=payload_fingerprint,
                    fingerprint_key_version=fingerprint_key_version,
                    key_hash=key_hash,
                )
                existing, created = await operation_repo.claim(operation)
                if not created:
                    existing_version = existing.get("fingerprintKeyVersion")
                    existing_key = self.idempotency_key_ring.get(existing_version)
                    existing_fingerprint = existing.get("payloadFingerprint")
                    if existing_key is None or not isinstance(
                        existing_fingerprint, str
                    ):
                        raise IdempotencyConfigurationError()
                    expected_fingerprint = hmac.new(
                        existing_key.encode("utf-8"),
                        fingerprint_input,
                        hashlib.sha256,
                    ).hexdigest()
                    if not hmac.compare_digest(
                        existing_fingerprint, expected_fingerprint
                    ):
                        raise IdempotencyConflictError()
                    existing_state = existing.get("state")
                    if existing_state == "FAILED_SAFE_TO_RETRY":
                        resumed = await operation_repo.transition(
                            context.tenant_id,
                            existing["operationId"],
                            ("FAILED_SAFE_TO_RETRY",),
                            "CLAIMED",
                        )
                        if not resumed:
                            raise IdempotencyInProgressError()
                        operation_id = existing["operationId"]
                        operation_owned = True
                    elif existing_state == "COMPLETED":
                        raise FinalAuthorityUnavailableError()
                    elif existing_state in {"CLAIMED", "INFERENCE_STARTED"}:
                        raise IdempotencyInProgressError()
                    else:
                        raise IdempotencyOutcomeUnresolvedError()
                else:
                    operation_owned = True

            # 1. Resolve or create conversation
            conv = None
            if active_conv_id and conv_repo:
                conv = await conv_repo.get_by_id(
                    conversation_id=active_conv_id,
                    tenant_id=context.tenant_id,
                    user_id=context.user_id,
                )
                if not conv:
                    raise NotFoundException(f"Conversation {active_conv_id} not found")
                if conv.course_id != context.course_id:
                    raise ConflictException(
                        f"Conversation {active_conv_id} course ({conv.course_id}) does not match requested course ({context.course_id})"
                    )
                conv_scope = getattr(conv, "source_scope", None) or "course_only"
                if conv_scope and scope and conv_scope != scope:
                    raise ConflictException(
                        f"Conversation {active_conv_id} source scope ({conv_scope}) does not match requested source scope ({scope})"
                    )
            elif not active_conv_id:
                active_conv_id = f"conv-{uuid.uuid4().hex[:12]}"
                if conv_repo:
                    now = datetime.now(UTC)
                    conv = Conversation(
                        id=active_conv_id,
                        tenant_id=context.tenant_id,
                        user_id=context.user_id,
                        course_id=context.course_id,
                        source_scope=scope,
                        title=_generate_title(question),
                        created_at=now,
                        updated_at=now,
                    )

            # 2. Persist incoming user question
            await self._enforce_tenant_quota(context, operation_id)
            user_msg_id = f"msg-{uuid.uuid4().hex[:12]}"
            # MongoDB stores BSON Date at millisecond precision. Capture the
            # persisted precision before the pipeline so fast responses and
            # equal-millisecond clocks cannot sort the assistant first.
            user_now = datetime.now(UTC)
            user_created_at = user_now.replace(
                microsecond=(user_now.microsecond // 1000) * 1000
            )
            # 3. Execute AIPipeline.run()
            pipeline_options = {}
            if usage_repo is not None:

                async def persist_inference_start() -> None:
                    nonlocal inference_has_started
                    moved = await operation_repo.transition(
                        context.tenant_id,
                        operation_id,
                        ("CLAIMED",),
                        "INFERENCE_STARTED",
                        inferenceAttemptId=inference_attempt_id,
                    )
                    if not moved:
                        raise IdempotencyInProgressError()
                    inference_has_started = True
                    await usage_repo.save(
                        InferenceUsage(
                            tenant_id=context.tenant_id,
                            operation_id=operation_id,
                            inference_attempt_id=inference_attempt_id,
                            correlation_request_id=context.request_id,
                            provider=self.provider_name,
                            model=None,
                            prompt_version="v1",
                            usage_status="unknown",
                            input_tokens=None,
                            output_tokens=None,
                            total_tokens=None,
                            provider_outcome="unknown",
                        )
                    )

                async def persist_usage(facts: dict[str, Any]) -> None:
                    nonlocal usage_has_been_recorded
                    # Tokens summed over two models have no single price.
                    priced = not facts["mixed_models"]
                    cost = estimate_cost(
                        facts["model"],
                        facts["input_tokens"] if priced else None,
                        facts["output_tokens"] if priced else None,
                        billing_tier=self.billing_tier,
                    )
                    await usage_repo.save(
                        InferenceUsage(
                            tenant_id=context.tenant_id,
                            operation_id=operation_id,
                            inference_attempt_id=inference_attempt_id,
                            correlation_request_id=context.request_id,
                            provider=self.provider_name,
                            model=facts["model"],
                            prompt_version="v1",
                            usage_status=facts["usage_status"],
                            input_tokens=facts["input_tokens"],
                            output_tokens=facts["output_tokens"],
                            total_tokens=facts["total_tokens"],
                            provider_outcome=facts["provider_outcome"],
                            cost_status=cost.cost_status,
                            cost_estimate=cost.cost_estimate,
                            currency=cost.currency,
                            pricing_version=cost.pricing_version,
                        )
                    )
                    moved = await operation_repo.transition(
                        context.tenant_id,
                        operation_id,
                        ("INFERENCE_STARTED",),
                        "USAGE_RECORDED",
                        inferenceAttemptId=inference_attempt_id,
                    )
                    if not moved:
                        raise IdempotencyInProgressError()
                    usage_has_been_recorded = True

                pipeline_options = {
                    "inference_started": persist_inference_start,
                    "usage_recorded": persist_usage,
                }
            if is_existing_conversation:
                history = list(
                    await msg_repo.list_recent(
                        active_conv_id,
                        context.tenant_id,
                        context.user_id,
                        limit=HISTORY_MESSAGES,
                    )
                )
                if history:
                    pipeline_options["history"] = history
            if self.delegation_context is None:
                pipeline_res = await self.pipeline.run(
                    user_query=question, tenant_context=context, **pipeline_options
                )
            else:
                pipeline_res = await self.pipeline.run(
                    user_query=question,
                    tenant_context=context,
                    delegation_context=self.delegation_context,
                    **pipeline_options,
                )

            # 4. Persist assistant response and citations
            asst_msg_id = f"msg-{uuid.uuid4().hex[:12]}"
            status = pipeline_res.result_state
            is_refused = status == "insufficient_evidence"
            refusal_reason = "insufficient_evidence" if is_refused else None
            now = datetime.now(UTC)
            assistant_created_at = now.replace(
                microsecond=(now.microsecond // 1000) * 1000
            )
            assistant_created_at = max(
                assistant_created_at, user_created_at + timedelta(milliseconds=1)
            )

            asst_msg = Message(
                id=asst_msg_id,
                conversation_id=active_conv_id,
                role="assistant",
                content=pipeline_res.answer,
                refused=is_refused,
                refusal_reason=refusal_reason,
                citations=pipeline_res.citations,
                status=status,
                created_at=assistant_created_at,
                request_id=getattr(context, "request_id", None),
                retrieval_provenance=pipeline_res.retrieval_provenance,
                reply_to_message_id=user_msg_id,
            )

            # Update conversation timestamp
            if conv and conv_repo:
                conv.last_message_at = assistant_created_at
                conv.updated_at = assistant_created_at

            # Begin the transaction only after retrieval/LLM has completed.
            await active_uow.begin()
            # Recheck existing conversation ownership inside the transaction.
            if is_existing_conversation:
                owned = await conv_repo.get_by_id(
                    conversation_id=active_conv_id,
                    tenant_id=context.tenant_id,
                    user_id=context.user_id,
                )
                if owned is None:
                    raise NotFoundException(f"Conversation {active_conv_id} not found")
            if conv is not None:
                await conv_repo.save(conv)
            user_msg = Message(
                id=user_msg_id,
                conversation_id=active_conv_id,
                role="user",
                content=question,
                created_at=user_created_at,
            )
            await msg_repo.save(user_msg)
            await msg_repo.save(asst_msg)
            if operation_owned and operation_repo is not None:
                expected_states = (
                    ("USAGE_RECORDED",) if usage_has_been_recorded else ("CLAIMED",)
                )
                moved = await operation_repo.transition(
                    context.tenant_id,
                    operation_id,
                    expected_states,
                    "COMPLETED",
                    conversationId=active_conv_id,
                    messageId=asst_msg_id,
                )
                if not moved:
                    raise IdempotencyInProgressError()
            if self.usage_repo is not None:
                # Same transaction as the answer: usage exists iff the answer does.
                await self.usage_repo.record(
                    tenant_id=context.tenant_id,
                    owner_user_id=context.user_id,
                    course_id=getattr(context, "course_id", None),
                    conversation_id=active_conv_id,
                    message_id=asst_msg_id,
                    request_id=getattr(context, "request_id", None),
                    status=status,
                    metadata=pipeline_res.metadata,
                    created_at=assistant_created_at,
                )
            await active_uow.commit()

            # 5. Build OpenAPI response envelope
            formatted_citations = []
            for c in pipeline_res.citations:
                ev_id = _get_attr_or_key(
                    c, "evidence_id", "chunk_id", "evidenceId", default=""
                )
                doc_name = _get_attr_or_key(
                    c, "document_name", "title", "documentName", default=""
                )
                p_from = _get_attr_or_key(
                    c, "page_from", "page_number", "pageFrom", default=1
                )
                p_to = _get_attr_or_key(
                    c, "page_to", "page_number", "pageTo", default=p_from
                )
                cit_id = _get_attr_or_key(
                    c, "citation_id", "citationId", default=f"cit-{ev_id}"
                )
                src_type = _get_attr_or_key(
                    c, "source_type", "sourceType", default="official"
                )
                doc_id = _get_attr_or_key(c, "document_id", "documentId", default="")
                snippet = _get_attr_or_key(c, "snippet", default="")
                formatted_citations.append(
                    {
                        "citation_id": cit_id,
                        "evidence_id": ev_id,
                        "source_type": src_type,
                        "document_id": doc_id,
                        "document_name": doc_name,
                        "page_from": p_from,
                        "page_to": p_to,
                        "snippet": snippet,
                        # For backward compatibility
                        "chunk_id": ev_id,
                        "title": doc_name,
                        "page_number": p_from,
                    }
                )

            req_id = (
                getattr(context, "request_id", None) or f"req-{uuid.uuid4().hex[:12]}"
            )
            data_envelope = {
                "request_id": req_id,
                "conversation_id": active_conv_id,
                "message_id": asst_msg_id,
                "status": status,
                "source_scope": scope,
                "answer": pipeline_res.answer,
                "citations": formatted_citations,
                "pipeline": pipeline_res.metadata,
            }

            return ChatServiceResult(
                result_state=pipeline_res.result_state,
                answer=pipeline_res.answer,
                citations=pipeline_res.citations,
                metadata=pipeline_res.metadata,
                request_id=req_id,
                conversation_id=active_conv_id,
                message_id=asst_msg_id,
                source_scope=scope,
                status=status,
                successful=True,
                data=data_envelope,
                error=None,
                refused=is_refused,
                refusal_reason=refusal_reason,
            )
        except Exception as primary_error:
            if active_uow:
                try:
                    await active_uow.rollback()
                except Exception as rollback_error:  # noqa: BLE001 - preserve the primary failure.
                    primary_error.add_note(
                        f"Chat transaction rollback also failed: {type(rollback_error).__name__}"
                    )
            if operation_owned and operation_repo is not None:
                if usage_has_been_recorded:
                    next_state = "RELEASE_UNVERIFIED"
                    expected_states = ("USAGE_RECORDED",)
                elif inference_has_started:
                    next_state = "OUTCOME_UNKNOWN"
                    expected_states = ("INFERENCE_STARTED",)
                else:
                    next_state = "FAILED_SAFE_TO_RETRY"
                    expected_states = ("CLAIMED",)
                try:
                    await operation_repo.transition(
                        context.tenant_id,
                        operation_id,
                        expected_states,
                        next_state,
                    )
                except Exception as transition_error:  # noqa: BLE001 - preserve the primary failure.
                    primary_error.add_note(
                        "Chat operation reconciliation also failed: "
                        f"{type(transition_error).__name__}"
                    )
            raise

    async def _enforce_tenant_quota(
        self, context: TenantContext, operation_id: str
    ) -> None:
        """Reject before retrieval/LLM when the daily chat quota is spent.

        With a Tenant quota consumer the durable operation UUID is consumed once;
        a resumed operation reuses it, so Tenant replays instead of charging again.
        """
        if self.quota_consumer is not None:
            await self.quota_consumer(context, operation_id)
            return
        if self.usage_repo is None or self.tenant_daily_request_limit <= 0:
            return
        used = await self.usage_repo.count_since(context.tenant_id, utc_day_start())
        if used >= self.tenant_daily_request_limit:
            exc = QuotaExceededException("Tenant chat quota exceeded.")
            exc.retry_after_seconds = seconds_until_reset()
            raise exc

    async def close(self) -> None:
        """Close underlying pipeline resources."""
        if (
            self._owns_pipeline
            and not self._pipeline_closed
            and hasattr(self.pipeline, "close")
        ):
            self._pipeline_closed = True
            await self.pipeline.close()

    async def aclose(self) -> None:
        """Alias for close()."""
        await self.close()

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(
        self, exc_type: object, exc_val: object, exc_tb: object
    ) -> None:
        await self.close()
