"""Chat controller handling RAG QA endpoints."""

import re
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from typing import Any

from fastapi import APIRouter, Depends, Header, Request

from app.ai.conversational import CONVERSATIONAL
from app.ai.pipeline import AIPipeline
from app.core.config import get_settings
from app.core.exceptions import ForbiddenException
from app.dependencies import (
    _session_cookie,
    get_course_chat_context,
    get_delegation_issue_context,
    get_mutating_verified_tenant_context,
    get_tenant_authorization_client,
    get_uow,
)
from app.domain.value_objects.tenant_context import TenantContext
from app.integrations.auth_actor_delegation.context import DelegationIssueContext
from app.integrations.database.unit_of_work import UnitOfWork
from app.schemas.chat.request import CourseChatRequest, PersonalChatRequest
from app.schemas.chat.response import ChatResponse, CitationSchema
from app.services.chat_service import ChatService

router = APIRouter()
_UOW_DEPENDENCY = Depends(get_uow)
_COURSE_CONTEXT_DEPENDENCY = Depends(get_course_chat_context)
_MUTATING_CONTEXT_DEPENDENCY = Depends(get_mutating_verified_tenant_context)
_SAFE_REQUEST_ID = re.compile(r"^[A-Za-z0-9._-]{1,128}$")


def _resolve_request_id(header_value: str | None, context_id: str | None) -> str:
    """Accept a bounded, safe correlation id or fall back to the middleware UUID."""
    if header_value and _SAFE_REQUEST_ID.fullmatch(header_value):
        return header_value
    if context_id and _SAFE_REQUEST_ID.fullmatch(context_id):
        return context_id
    return f"req-{uuid.uuid4().hex[:12]}"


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


def _extract_citation_schema(
    c: Any, default_source: str = "official"
) -> CitationSchema:
    ev_id = _get_attr_or_key(c, "evidence_id", "chunk_id", "evidenceId", default="")
    doc_id = _get_attr_or_key(c, "document_id", "documentId", default="")
    doc_name = _get_attr_or_key(c, "document_name", "title", "documentName", default="")
    p_from = _get_attr_or_key(c, "page_from", "page_number", "pageFrom", default=1)
    p_to = _get_attr_or_key(c, "page_to", "page_number", "pageTo", default=p_from)
    snippet = _get_attr_or_key(c, "snippet", default="")
    cit_id = _get_attr_or_key(c, "citation_id", "citationId", default=None)
    src_type = _get_attr_or_key(c, "source_type", "sourceType", default=default_source)
    return CitationSchema(
        document_id=doc_id,
        chunk_id=ev_id,
        title=doc_name,
        page_number=p_from,
        snippet=snippet,
        citation_id=cit_id,
        evidence_id=ev_id,
        source_type=src_type,
        document_name=doc_name,
        page_from=p_from,
        page_to=p_to,
    )


def _tenant_quota_consumer(
    request: Request,
) -> Callable[[TenantContext, str], Awaitable[Any]]:
    """Build a consumer that charges Tenant's quota v1 for one chat operation.

    The client and session cookie are resolved when quota is consumed, after the
    course context is verified, so a missing Tenant client fails closed (503).
    """

    async def consume(context: TenantContext, operation_id: str) -> Any:
        client = get_tenant_authorization_client(request)
        return await client.consume_chat_quota(
            tenant_id=context.tenant_id,
            course_id=context.course_id or "",
            request_id=operation_id,
            session_cookie=_session_cookie(request),
        )

    return consume


async def get_chat_service(
    request: Request,
    delegation_context: DelegationIssueContext = Depends(get_delegation_issue_context),  # noqa: B008
    uow: UnitOfWork = _UOW_DEPENDENCY,
) -> AsyncIterator[ChatService]:
    app_settings = getattr(request.app.state, "settings", get_settings())
    pipeline = AIPipeline(
        retrieval_client=getattr(request.app.state, "retrieval_client", None),
        llm_provider=getattr(request.app.state, "llm_provider", None),
        auth_delegation_client=getattr(
            request.app.state, "auth_actor_delegation_client", None
        ),
        final_authority_verifier=getattr(
            request.app.state, "final_authority_verifier", None
        ),
        require_final_authority=app_settings.CHAT_REQUIRE_FINAL_AUTHORITY,
        conversation_enabled=True,
    )
    settings = getattr(request.app.state, "settings", None)
    chat_service = ChatService(
        uow=uow,
        conversation_repo=uow.conversations,
        message_repo=uow.messages,
        pipeline=pipeline,
        delegation_context=delegation_context,
        idempotency_key_ring=app_settings.idempotency_key_ring(),
        idempotency_key_version=app_settings.CHAT_IDEMPOTENCY_CURRENT_KEY_VERSION,
        provider_name=app_settings.LLM_PROVIDER,
        usage_repo=getattr(uow, "usage", None),
        tenant_daily_request_limit=getattr(
            settings, "CHAT_TENANT_DAILY_REQUEST_LIMIT", 0
        ),
        quota_consumer=(
            _tenant_quota_consumer(request)
            if getattr(app_settings, "CHAT_QUOTA_SOURCE", "local") == "tenant"
            else None
        ),
    )
    try:
        yield chat_service
    finally:
        await chat_service.close()


_CHAT_SERVICE_DEPENDENCY = Depends(get_chat_service)


@router.post("/courses/{course_id}/chat", response_model=ChatResponse)
async def ask_course_chat(
    course_id: str,
    payload: CourseChatRequest,
    request: Request,
    x_request_id: str | None = Header(None),
    idempotency_key: str | None = Header(None, alias="Idempotency-Key"),
    context: TenantContext = _COURSE_CONTEXT_DEPENDENCY,
    delegation_context: DelegationIssueContext = Depends(get_delegation_issue_context),  # noqa: B008
    chat_service: ChatService = _CHAT_SERVICE_DEPENDENCY,
):
    """Ask a question using authorized course and personal documents."""
    key_headers = request.headers.getlist("Idempotency-Key")
    if len(key_headers) > 1:
        from app.core.exceptions import ValidationException

        raise ValidationException("Only one Idempotency-Key is allowed.")
    if key_headers:
        idempotency_key = key_headers[0]
        try:
            parsed_key = uuid.UUID(idempotency_key)
        except (ValueError, TypeError, AttributeError):
            from app.core.exceptions import ValidationException

            raise ValidationException("Idempotency-Key must be UUIDv4.") from None
        if parsed_key.version != 4:
            from app.core.exceptions import ValidationException

            raise ValidationException("Idempotency-Key must be UUIDv4.")
    req_id = _resolve_request_id(x_request_id, context.request_id)
    context = TenantContext(
        tenant_id=context.tenant_id,
        user_id=context.user_id,
        course_id=course_id,
        request_id=req_id,
    )

    if payload.include_personal_docs is True or payload.source_scope not in (
        None,
        "course_only",
    ):
        from app.core.exceptions import ValidationException

        raise ValidationException("Unsupported source scope.")
    scope = "course_only"

    # Pass question, and if conversation_id is present or service accepts it
    chat_options = {}
    if idempotency_key is not None:
        chat_options["idempotency_key"] = idempotency_key
    result = await chat_service.answer_question(
        context=context,
        question=payload.question,
        conversation_id=payload.conversation_id,
        source_scope=scope,
        **chat_options,
    )

    citations = [
        _extract_citation_schema(c, default_source="official") for c in result.citations
    ]

    is_refused = (
        getattr(result, "status", "") == "insufficient_evidence"
        or getattr(result, "result_state", "") == "insufficient_evidence"
        or getattr(result, "refused", False)
    )

    status = "answered"
    if is_refused:
        status = "insufficient_evidence"
    elif getattr(result, "status", "") == CONVERSATIONAL:
        status = CONVERSATIONAL

    conv_id = (
        getattr(result, "conversation_id", None)
        or payload.conversation_id
        or f"conv-{uuid.uuid4().hex[:12]}"
    )
    msg_id = getattr(result, "message_id", None) or f"msg-{uuid.uuid4().hex[:12]}"

    return ChatResponse(
        conversation_id=conv_id,
        message_id=msg_id,
        answer=result.answer,
        refused=is_refused,
        refusal_reason="insufficient_evidence" if is_refused else None,
        citations=citations,
        status=status,
        source_scope=scope,
        pipeline=getattr(result, "metadata", None),
        request_id=req_id,
        successful=True,
        data=getattr(result, "data", None),
    )


@router.post("/personal-documents/chat", response_model=ChatResponse)
async def ask_personal_chat(
    payload: PersonalChatRequest,
    x_request_id: str | None = Header(None),
    _context: TenantContext = _MUTATING_CONTEXT_DEPENDENCY,
):
    """Fail closed after verifying the browser boundary for unsupported personal chat."""
    del payload, x_request_id, _context
    raise ForbiddenException("Personal-document chat is not available.")
