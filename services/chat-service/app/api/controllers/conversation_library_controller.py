"""Opt-in history tools; preserve the existing conversation read/delete contract."""

import asyncio
from contextlib import asynccontextmanager
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request, Response
from pymongo.errors import PyMongoError

from app.api.controllers.feedback_review_controller import OperationsRoute
from app.core.exceptions import (
    ConflictException,
    ForbiddenException,
    ValidationException,
)
from app.dependencies import (
    _session_cookie,
    get_tenant_authorization_client,
    get_uow,
    resolve_verified_tenant_context,
)
from app.integrations.tenant_authorization.errors import (
    ChatAuthorizationError,
    authorization_timeout,
    csrf_invalid,
    invalid_dependency_response,
)
from app.schemas.conversation_library import ConversationLibraryPatch, LibraryId
from app.services.conversation_library import (
    ConversationLibrary,
    LibraryUnavailable,
    revision,
    summary,
)

router = APIRouter(
    prefix="/api/v1/conversation-library",
    route_class=OperationsRoute,
    tags=["Conversation library"],
)
UOW = Depends(get_uow)


async def context(request, write=False):
    if not getattr(request.app.state.settings, "CONVERSATION_LIBRARY_ENABLED", False):
        error = ForbiddenException("Conversation library is disabled")
        error.error_code = "FEATURE_DISABLED"
        raise error
    # A legal conversation ID can itself be "export". Match the registered
    # route template rather than a suffix of the caller-controlled URL.
    route_path = request.scope["route"].path
    allowed_keys = {
        "/api/v1/conversation-library": {
            "q",
            "courseId",
            "archived",
            "pinned",
            "limit",
            "cursor",
        },
        "/api/v1/conversation-library/{conversationId}/export": {"format"},
    }.get(route_path, set())
    for key in request.query_params:
        if key not in allowed_keys or len(request.query_params.getlist(key)) != 1:
            raise ValidationException("Unknown or duplicate conversation library query")
    if request.headers.get("transfer-encoding") or (
        request.method == "GET"
        and request.headers.get("content-length") not in (None, "0")
    ):
        raise ValidationException("Read requests cannot contain a body")
    if write:
        csrf = request.headers.getlist("x-csrf-token")
        if (
            len(csrf) != 1
            or not csrf[0]
            or len(csrf[0]) > 256
            or any(c in csrf[0] for c in "\r\n")
        ):
            raise csrf_invalid()
    try:
        async with asyncio.timeout(4):
            return await resolve_verified_tenant_context(
                request,
                get_tenant_authorization_client(request),
                require_mutation=write,
            )
    except TimeoutError:
        raise authorization_timeout() from None


async def read_context(request: Request):
    return await context(request)


async def write_context(request: Request):
    return await context(request, True)


READ = Depends(read_context)
WRITE = Depends(write_context)


@asynccontextmanager
async def bounded():
    try:
        async with asyncio.timeout(10):
            yield
    except TimeoutError:
        error = LibraryUnavailable("Conversation operation timed out")
        error.status_code, error.error_code = 504, "DEPENDENCY_TIMEOUT"
        raise error from None
    except PyMongoError:
        raise LibraryUnavailable("Conversation storage is unavailable") from None


def envelope(data):
    return {"successful": True, "data": data, "error": None}


async def allowed(request, actor, course, *, filtering=False):
    if course is None:
        return True  # owner-private historical no-course data still requires active tenant context
    client = get_tenant_authorization_client(request)
    try:
        result = await client.check_course(
            tenant_id=actor.tenant_id,
            course_id=course,
            action="course:read",
            session_cookie=_session_cookie(request),
        )
    except ChatAuthorizationError as error:
        if filtering and error.status_code in (403, 404):
            return False
        raise
    if result.data.user_id != actor.user_id or result.data.tenant_id != actor.tenant_id:
        raise invalid_dependency_response()
    return True


async def recheck(request, original, courses, *, write=False):
    current = await context(request, write)
    if current.user_id != original.user_id or current.tenant_id != original.tenant_id:
        raise invalid_dependency_response()
    semaphore = asyncio.Semaphore(5)

    async def check(course):
        async with semaphore:
            await allowed(request, current, course)

    await asyncio.gather(*(check(course) for course in set(courses)))


@router.get("")
async def search(
    request: Request,
    q: str = Query("", max_length=100),
    courseId: Annotated[str | None, Query(pattern=r"^[a-fA-F0-9]{24}$")] = None,
    archived: Literal["active", "archived", "all"] = "active",
    pinned: Literal["true", "false"] | None = None,
    limit: int = Query(20, ge=1, le=100),
    cursor: str | None = Query(None, max_length=2048),
    actor=READ,
    uow=UOW,
):
    async with bounded():
        if courseId is not None:
            await allowed(request, actor, courseId)
        repo = ConversationLibrary(uow, actor.tenant_id, actor.user_id)
        rows, next_cursor = await repo.search(
            q.strip(),
            courseId,
            archived,
            None if pinned is None else pinned == "true",
            limit,
            cursor,
        )
        semaphore = asyncio.Semaphore(5)

        async def check(course):
            async with semaphore:
                return course, await allowed(request, actor, course, filtering=True)

        permissions = dict(
            await asyncio.gather(
                *(check(course) for course in {row.get("courseId") for row in rows})
            )
        )
        items = [row for row in rows if permissions[row.get("courseId")]]
        await recheck(
            request,
            actor,
            [row.get("courseId") for row in items] + ([courseId] if courseId else []),
        )
        return envelope(
            {
                "items": [summary(row) for row in items],
                "nextCursor": next_cursor,
                "order": "pinned_then_created_desc",
            }
        )


@router.get("/{conversationId}")
async def detail(request: Request, conversationId: LibraryId, actor=READ, uow=UOW):
    async with bounded():
        row = await ConversationLibrary(uow, actor.tenant_id, actor.user_id).get(
            conversationId
        )
        await recheck(request, actor, [row.get("courseId")])
        return envelope(summary(row))


@router.patch("/{conversationId}")
async def update(
    request: Request,
    conversationId: LibraryId,
    payload: ConversationLibraryPatch,
    actor=WRITE,
    uow=UOW,
):
    async with bounded():
        repo = ConversationLibrary(uow, actor.tenant_id, actor.user_id)
        row = await repo.get(conversationId)
        await allowed(request, actor, row.get("courseId"))
        updated = await repo.patch(conversationId, payload)
        await recheck(request, actor, [row.get("courseId")], write=True)
        return envelope(summary(updated))


@router.get("/{conversationId}/export")
async def export(
    request: Request,
    conversationId: LibraryId,
    format: Literal["json", "txt"] = "json",
    actor=READ,
    uow=UOW,
):
    async with bounded():
        repo = ConversationLibrary(uow, actor.tenant_id, actor.user_id)
        initial = await repo.get(conversationId)
        await allowed(request, actor, initial.get("courseId"))
        body, snapshot = await repo.export(conversationId, format)
        current = await repo.get(
            conversationId
        )  # do not publish a deleted conversation's snapshot
        if revision(current) != revision(snapshot) or current.get(
            "updatedAt"
        ) != snapshot.get("updatedAt"):
            raise ConflictException("Conversation changed during export; retry")
        await recheck(request, actor, [snapshot.get("courseId")])
        return Response(
            body,
            media_type="application/json"
            if format == "json"
            else "text/plain; charset=utf-8",
            headers={
                "Content-Disposition": f'attachment; filename="conversation-{conversationId}.{format}"',
                "X-Content-Type-Options": "nosniff",
            },
        )
