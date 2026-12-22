"""Bounded issue-use-revoke lifecycle for request-local actor proof."""

import asyncio
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from typing import TypeVar

from app.integrations.auth_actor_delegation.context import (
    DelegationIssueContext,
    OpaqueActorDelegation,
)
from app.integrations.auth_actor_delegation.errors import (
    ActorDelegationException,
    DelegationCleanupException,
)

T = TypeVar("T")
DELEGATION_REVOKE_TIMEOUT_SECONDS = 5.0


def delegation_scope(context: DelegationIssueContext) -> dict[str, str]:
    return {
        "scope": "course_only",
        "action": "chat:ask",
        "tenant_id": context.tenant_id,
        "course_id": context.course_id,
        "actor_user_id": context.actor_user_id,
        "request_id": context.request_id,
        "pipeline_variant": "A",
        "candidate_k": 20,
        "final_k": 8,
    }


async def bounded_revoke(
    client: object,
    reference: OpaqueActorDelegation,
    *,
    deadline: float | None = None,
) -> None:
    loop = asyncio.get_running_loop()
    if deadline is None:
        deadline = loop.time() + DELEGATION_REVOKE_TIMEOUT_SECONDS
    try:
        async with asyncio.timeout_at(deadline):
            await client.revoke(reference)
    except asyncio.CancelledError:
        raise
    except Exception:  # noqa: BLE001 - sanitize any cleanup transport failure.
        raise DelegationCleanupException("Auth delegation cleanup failed.") from None


async def owned_bounded_revoke(
    client: object, reference: OpaqueActorDelegation, *, deadline: float | None = None
) -> asyncio.CancelledError | None:
    """Own revoke independently from parent cancellation, but keep one deadline."""
    loop = asyncio.get_running_loop()
    deadline = (
        min(deadline, loop.time() + DELEGATION_REVOKE_TIMEOUT_SECONDS)
        if deadline is not None
        else loop.time() + DELEGATION_REVOKE_TIMEOUT_SECONDS
    )
    cleanup_task = asyncio.create_task(
        bounded_revoke(client, reference, deadline=deadline),
        name="chat-actor-delegation-revoke",
    )
    caller_cancellation: asyncio.CancelledError | None = None
    while True:
        try:
            await asyncio.shield(cleanup_task)
            return caller_cancellation
        except asyncio.CancelledError as exc:
            if cleanup_task.cancelled():
                raise DelegationCleanupException(
                    "Auth delegation cleanup was cancelled."
                ) from None
            current_task = asyncio.current_task()
            if current_task is not None and current_task.cancelling():
                current_task.uncancel()
            if cleanup_task.done():
                # Retrieve any cleanup error before returning the caller's cancel.
                cleanup_task.result()
                return caller_cancellation or exc
            if caller_cancellation is None:
                caller_cancellation = exc


async def run_with_delegation(
    context: DelegationIssueContext,
    auth_client: object,
    operation: Callable[[OpaqueActorDelegation], Awaitable[T]],
    *,
    deadline: float | None = None,
    operation_deadline: float | None = None,
) -> T:
    if operation_deadline is None:
        reference, expiry = await auth_client.issue(context)
    else:
        async with asyncio.timeout_at(operation_deadline):
            reference, expiry = await auth_client.issue(context)
    primary_error: BaseException | None = None
    result: T | None = None
    try:
        if (
            expiry <= datetime.now(UTC)
            or (expiry - datetime.now(UTC)).total_seconds() <= 20
        ):
            raise ActorDelegationException("Auth delegation expires too soon.")
        # Yield once after receiving the opaque reference so caller cancellation
        # is observed before Retrieval can produce a side effect.
        await asyncio.sleep(0)
        if operation_deadline is None:
            result = await operation(reference)
        else:
            async with asyncio.timeout_at(operation_deadline):
                result = await operation(reference)
    except asyncio.CancelledError as exc:
        primary_error = exc
        current_task = asyncio.current_task()
        if current_task is not None and current_task.cancelling():
            # Temporarily consume the request so bounded cleanup can run; re-raise
            # this same cancellation after cleanup completes.
            current_task.uncancel()
    except Exception as exc:  # noqa: BLE001 - preserve primary error while guaranteeing bounded cleanup.
        primary_error = exc
    cleanup_cancellation: asyncio.CancelledError | None = None
    cleanup_error: Exception | None = None
    try:
        if deadline is None:
            cleanup_cancellation = await owned_bounded_revoke(auth_client, reference)
        else:
            cleanup_cancellation = await owned_bounded_revoke(
                auth_client, reference, deadline=deadline
            )
    except Exception as exc:  # noqa: BLE001 - preserve primary failure, sanitize cleanup.
        cleanup_error = exc

    if primary_error is not None:
        if cleanup_error is not None:
            primary_error.add_note("Actor delegation cleanup failed.")
        if cleanup_cancellation is not None and not isinstance(
            primary_error, asyncio.CancelledError
        ):
            primary_error.add_note("Actor delegation cleanup observed cancellation.")
        raise primary_error
    if cleanup_cancellation is not None:
        if cleanup_error is not None:
            cleanup_cancellation.add_note("Actor delegation cleanup failed.")
        raise cleanup_cancellation
    if cleanup_error is not None:
        raise cleanup_error
    return result  # type: ignore[return-value]
