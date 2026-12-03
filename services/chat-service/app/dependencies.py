"""Common FastAPI dependency injection providers."""

import re
from collections.abc import AsyncIterator

from fastapi import Depends, Request

from app.domain.value_objects.tenant_context import TenantContext
from app.integrations.auth_actor_delegation.context import DelegationIssueContext
from app.integrations.auth_actor_delegation.errors import ActorDelegationException
from app.integrations.database.session import get_client, get_database
from app.integrations.database.unit_of_work import UnitOfWork
from app.integrations.tenant_authorization.client import TenantAuthorizationClient
from app.integrations.tenant_authorization.errors import (
    csrf_invalid,
    dependency_unavailable,
    invalid_dependency_response,
    invalid_session,
    origin_invalid,
    validation_error,
)

_OBJECT_ID = re.compile(r"^[a-fA-F0-9]{24}$")


async def get_uow() -> AsyncIterator[UnitOfWork]:
    database = await get_database()
    uow = UnitOfWork(get_client(), database)
    try:
        yield uow
    finally:
        await uow.close()


def get_tenant_authorization_client(request: Request) -> TenantAuthorizationClient:
    """Return the app-owned Tenant client without transferring its ownership."""
    client = getattr(request.app.state, "tenant_authorization_client", None)
    if client is None:
        raise dependency_unavailable()
    return client


_TENANT_CLIENT_DEPENDENCY = Depends(get_tenant_authorization_client)


def _session_cookie(request: Request) -> str:
    """Extract only the unique tokenAdmin cookie for forwarding to Tenant."""
    get_cookie_values = getattr(request.headers, "getlist", None)
    cookie_values = (
        get_cookie_values("cookie")
        if get_cookie_values is not None
        else [request.headers.get("cookie", "")]
    )
    raw_cookie = ";".join(cookie_values)
    matches: list[str] = []
    for item in raw_cookie.split(";"):
        name, separator, value = item.strip().partition("=")
        if name == "tokenAdmin":
            matches.append(value if separator else "")
    if len(matches) > 1:
        raise validation_error()
    if not matches or not matches[0]:
        raise invalid_session()
    if any(char in matches[0] for char in "\r\n"):
        raise validation_error()
    return f"tokenAdmin={matches[0]}"


async def resolve_verified_tenant_context(
    request: Request,
    client: TenantAuthorizationClient,
    *,
    require_mutation: bool,
) -> TenantContext:
    """Validate browser boundary and bind identity from the Tenant response only.

    :param request: Current public Chat request.
    :param client: Borrowed app-scoped Tenant authorization client.
    :param require_mutation: Whether exact Origin and verified CSRF are required.
    :returns: A TenantContext built from validated authority identity.
    :raises ChatAuthorizationError: On a local boundary or upstream authorization error.
    """
    selectors = request.headers.getlist("x-tenant-id")
    if len(selectors) != 1 or not _OBJECT_ID.fullmatch(selectors[0]):
        raise validation_error()
    selected_tenant_id = selectors[0]
    session_cookie = _session_cookie(request)

    csrf_token: str | None = None
    if require_mutation:
        origins = request.headers.getlist("origin")
        settings = request.app.state.settings
        if (
            len(origins) != 1
            or origins[0] == "null"
            or origins[0] not in settings.CORS_ORIGINS
        ):
            raise origin_invalid()
        csrf_values = request.headers.getlist("x-csrf-token")
        if len(csrf_values) != 1 or not csrf_values[0]:
            raise csrf_invalid()
        csrf_token = csrf_values[0]

    context = await client.resolve_context(
        tenant_id=selected_tenant_id,
        session_cookie=session_cookie,
        csrf_token=csrf_token,
    )
    if context.data.tenant_id != selected_tenant_id:
        raise invalid_dependency_response()
    if require_mutation and context.data.csrf_verified is not True:
        raise csrf_invalid()

    return TenantContext(
        user_id=context.data.user_id,
        tenant_id=context.data.tenant_id,
        request_id=getattr(request.state, "request_id", None),
    )


async def get_verified_tenant_context(
    request: Request,
    client: TenantAuthorizationClient = _TENANT_CLIENT_DEPENDENCY,
) -> TenantContext:
    """Resolve session and tenant membership for read-only public routes."""
    return await resolve_verified_tenant_context(
        request, client, require_mutation=False
    )


async def get_mutating_verified_tenant_context(
    request: Request,
    client: TenantAuthorizationClient = _TENANT_CLIENT_DEPENDENCY,
) -> TenantContext:
    """Resolve the browser mutation boundary, including Origin and CSRF proof."""
    return await resolve_verified_tenant_context(request, client, require_mutation=True)


async def get_course_chat_context(
    request: Request,
    course_id: str,
    client: TenantAuthorizationClient = _TENANT_CLIENT_DEPENDENCY,
) -> TenantContext:
    """Authorize course chat before constructing Chat business resources."""
    if not _OBJECT_ID.fullmatch(course_id):
        raise validation_error()
    context = await resolve_verified_tenant_context(
        request, client, require_mutation=True
    )
    result = await client.check_course(
        tenant_id=context.tenant_id,
        course_id=course_id,
        action="chat:ask",
        session_cookie=_session_cookie(request),
    )
    if (
        result.data.user_id != context.user_id
        or result.data.tenant_id != context.tenant_id
    ):
        raise invalid_dependency_response()
    return TenantContext(
        tenant_id=context.tenant_id,
        user_id=context.user_id,
        course_id=course_id,
        request_id=context.request_id,
    )


async def get_delegation_issue_context(
    request: Request,
    context: TenantContext = Depends(get_course_chat_context),  # noqa: B008
) -> DelegationIssueContext:
    """Expose browser proof only after course authorization and only to the Auth adapter."""
    if getattr(request.app.state, "auth_actor_delegation_client", None) is None:
        raise ActorDelegationException("Actor delegation is unavailable.")
    csrf_values = request.headers.getlist("x-csrf-token")
    if (
        len(csrf_values) != 1
        or not csrf_values[0]
        or any(c in csrf_values[0] for c in "\r\n")
    ):
        raise csrf_invalid()
    return DelegationIssueContext(
        tenant_id=context.tenant_id,
        course_id=context.course_id or "",
        actor_user_id=context.user_id,
        request_id=context.request_id or "",
        session_cookie=_session_cookie(request),
        csrf_token=csrf_values[0],
    )
