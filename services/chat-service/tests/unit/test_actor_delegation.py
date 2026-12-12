import asyncio
from datetime import UTC, datetime, timedelta

import pytest

from app.integrations.auth_actor_delegation.context import (
    DelegationIssueContext,
    OpaqueActorDelegation,
)
from app.integrations.auth_actor_delegation.errors import (
    ActorDelegationException,
    DelegationCleanupException,
    mapped_auth_error,
)
from app.integrations.auth_actor_delegation.lifecycle import (
    bounded_revoke,
    delegation_scope,
    run_with_delegation,
)
from app.integrations.auth_actor_delegation.schemas import IssueRequest, IssueSuccess

REF = "ad1_" + "a" * 43


def context():
    return DelegationIssueContext(
        "b" * 24, "c" * 24, "a" * 24, "request", "tokenAdmin=private", "csrf-private"
    )


def test_context_repr_redacts_browser_credentials():
    assert "private" not in repr(context())
    assert "redacted=True" in repr(context())
    assert "private" not in repr(OpaqueActorDelegation(REF))


def test_issue_response_validates_exact_binding_and_audiences():
    request = IssueRequest(tenantId="b" * 24, courseId="c" * 24, action="chat:ask")
    body = {
        "successful": True,
        "error": None,
        "data": {
            "tenantId": "b" * 24,
            "courseId": "c" * 24,
            "action": "chat:ask",
            "actorDelegation": REF,
            "actorId": "a" * 24,
            "audiences": ["retrieval", "document"],
            "expiresAt": (datetime.now(UTC) + timedelta(seconds=60)).isoformat(),
        },
    }
    result = IssueSuccess.model_validate_json(__import__("json").dumps(body))
    assert result.validate_binding(request, "a" * 24).value == REF
    body["data"]["tenantId"] = "other"
    with pytest.raises(ValueError):
        IssueSuccess.model_validate_json(
            __import__("json").dumps(body)
        ).validate_binding(request, "a" * 24)


@pytest.mark.parametrize(
    "status,code,expected_status,expected_code",
    [
        (401, "SESSION_INVALID", 401, "SESSION_INVALID"),
        (403, "CSRF_INVALID", 403, "CSRF_INVALID"),
        (403, "COURSE_ACCESS_DENIED", 403, "COURSE_ACCESS_DENIED"),
        (503, "AUTH_DEPENDENCY_UNAVAILABLE", 503, "AUTH_DEPENDENCY_FAILURE"),
        (504, "UNKNOWN", 504, "AUTH_DEPENDENCY_TIMEOUT"),
        (500, "UNKNOWN", 503, "AUTH_DEPENDENCY_FAILURE"),
        (400, "UNKNOWN", 502, "AUTH_DEPENDENCY_INVALID_RESPONSE"),
    ],
)
def test_auth_error_mapping_is_typed_and_sanitized(
    status, code, expected_status, expected_code
):
    error = mapped_auth_error(status, code)
    assert isinstance(error, ActorDelegationException)
    assert error.status_code == expected_status
    assert error.error_code == expected_code
    assert "upstream" not in str(error).lower()


def test_delegation_contract_rejects_invalid_ids_reference_expiry_audiences():
    import json

    body = {
        "successful": True,
        "error": None,
        "data": {
            "tenantId": "b" * 24,
            "courseId": "c" * 24,
            "action": "chat:ask",
            "actorDelegation": REF,
            "actorId": "a" * 24,
            "audiences": ["retrieval", "document"],
            "expiresAt": (datetime.now(UTC) + timedelta(seconds=60)).isoformat(),
        },
    }
    request = IssueRequest(tenantId="b" * 24, courseId="c" * 24, action="chat:ask")
    invalid_cases = [
        ("tenantId", "not-an-object-id"),
        ("actorId", "not-an-object-id"),
        ("actorDelegation", "raw-token"),
        ("expiresAt", "2026-01-01T00:00:00"),
        ("audiences", ["retrieval", "retrieval"]),
    ]
    for key, value in invalid_cases:
        invalid = json.loads(json.dumps(body))
        invalid["data"][key] = value
        with pytest.raises(ValueError):
            IssueSuccess.model_validate_json(json.dumps(invalid)).validate_binding(
                request, "a" * 24
            )

    valid = IssueSuccess.model_validate_json(json.dumps(body))
    with pytest.raises(ValueError):
        valid.validate_binding(request, "d" * 24)


@pytest.mark.asyncio
async def test_lifecycle_revokes_after_success():
    events = []

    class Auth:
        async def issue(self, _):
            events.append("issue")
            return OpaqueActorDelegation(REF), datetime.now(UTC) + timedelta(seconds=60)

        async def revoke(self, ref):
            assert ref.value == REF
            events.append("revoke")

    async def use(ref):
        events.append("use")
        assert ref.value == REF
        return "batch"

    assert await run_with_delegation(context(), Auth(), use) == "batch"
    assert events == ["issue", "use", "revoke"]


@pytest.mark.asyncio
async def test_lifecycle_revoke_failure_discards_success():
    class Auth:
        async def issue(self, _):
            return OpaqueActorDelegation(REF), datetime.now(UTC) + timedelta(seconds=60)

        async def revoke(self, _):
            raise RuntimeError("secret-bearing transport error")

    with pytest.raises(DelegationCleanupException) as raised:
        await run_with_delegation(context(), Auth(), lambda _: _return("candidate"))
    assert "secret-bearing" not in str(raised.value)


def test_delegation_scope_is_server_controlled():
    scope = delegation_scope(context())
    assert scope["scope"] == "course_only"
    assert scope["action"] == "chat:ask"
    assert scope["candidate_k"] == 20 and scope["final_k"] == 8
    assert scope["pipeline_variant"] == "A"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "lifetime", [10, 20], ids=["ten-seconds", "boundary-twenty-seconds"]
)
async def test_lifecycle_rejects_near_expiry_and_still_revokes(lifetime):
    revoked = []

    class Auth:
        async def issue(self, _):
            return OpaqueActorDelegation(REF), datetime.now(UTC) + timedelta(
                seconds=lifetime
            )

        async def revoke(self, reference):
            revoked.append(reference.value)

    async def use(_reference):
        pytest.fail("expired proof must not be used")

    with pytest.raises(ActorDelegationException, match="expires too soon"):
        await run_with_delegation(context(), Auth(), use)
    assert revoked == [REF]


@pytest.mark.asyncio
async def test_lifecycle_preserves_operation_failure_and_cleans_up():
    revoked = []

    class Auth:
        async def issue(self, _):
            return OpaqueActorDelegation(REF), datetime.now(UTC) + timedelta(seconds=60)

        async def revoke(self, reference):
            revoked.append(reference.value)

    async def use(_reference):
        raise RuntimeError("retrieval failed")

    with pytest.raises(RuntimeError, match="retrieval failed"):
        await run_with_delegation(context(), Auth(), use)
    assert revoked == [REF]


@pytest.mark.asyncio
async def test_lifecycle_keeps_primary_failure_when_cleanup_also_fails():
    class Auth:
        async def issue(self, _):
            return OpaqueActorDelegation(REF), datetime.now(UTC) + timedelta(seconds=60)

        async def revoke(self, _reference):
            raise RuntimeError("secret cleanup error")

    async def use(_reference):
        raise RuntimeError("primary retrieval error")

    with pytest.raises(RuntimeError, match="primary retrieval error") as raised:
        await run_with_delegation(context(), Auth(), use)
    assert any("cleanup failed" in note for note in raised.value.__notes__)


@pytest.mark.asyncio
async def test_bounded_revoke_propagates_cancellation():
    class Auth:
        async def revoke(self, _reference):
            raise asyncio.CancelledError

    with pytest.raises(asyncio.CancelledError):
        await bounded_revoke(Auth(), OpaqueActorDelegation(REF))


@pytest.mark.asyncio
async def test_cancellation_during_retrieval_revokes_once_then_propagates():
    retrieval_started = asyncio.Event()
    revoke_started = asyncio.Event()
    revoked = []

    class Auth:
        async def issue(self, _):
            return OpaqueActorDelegation(REF), datetime.now(UTC) + timedelta(seconds=60)

        async def revoke(self, reference):
            revoked.append(reference.value)
            revoke_started.set()

    async def retrieve(_reference):
        retrieval_started.set()
        await asyncio.Event().wait()

    task = asyncio.create_task(run_with_delegation(context(), Auth(), retrieve))
    await asyncio.wait_for(retrieval_started.wait(), timeout=2)
    task.cancel()
    await asyncio.wait_for(revoke_started.wait(), timeout=2)

    with pytest.raises(asyncio.CancelledError):
        await asyncio.wait_for(asyncio.shield(task), timeout=2)

    assert revoked == [REF]
    assert not any(
        pending.get_name() == "chat-actor-delegation-revoke"
        for pending in asyncio.all_tasks()
    )


@pytest.mark.asyncio
async def test_cancellation_after_issue_before_retrieval_has_no_retrieval_side_effect():
    issue_returning = asyncio.Event()
    revoke_calls = []
    retrieval_calls = []

    class Auth:
        async def issue(self, _):
            await asyncio.sleep(0)
            issue_returning.set()
            return OpaqueActorDelegation(REF), datetime.now(UTC) + timedelta(seconds=60)

        async def revoke(self, reference):
            revoke_calls.append(reference.value)

    async def retrieve(_reference):
        retrieval_calls.append("called")

    task = asyncio.create_task(run_with_delegation(context(), Auth(), retrieve))

    async def cancel_after_issue():
        async with asyncio.timeout(2):
            await issue_returning.wait()
        task.cancel()

    cancel_task = asyncio.create_task(cancel_after_issue())

    with pytest.raises(asyncio.CancelledError):
        await asyncio.wait_for(asyncio.shield(task), timeout=2)
    await asyncio.wait_for(cancel_task, timeout=2)

    assert retrieval_calls == []
    assert revoke_calls == [REF]


@pytest.mark.asyncio
async def test_repeated_cancellation_does_not_cancel_or_duplicate_owned_revoke():
    revoke_started = asyncio.Event()
    allow_revoke = asyncio.Event()
    revoke_cancelled = []
    revoked = []

    class Auth:
        async def issue(self, _):
            return OpaqueActorDelegation(REF), datetime.now(UTC) + timedelta(seconds=60)

        async def revoke(self, reference):
            revoke_started.set()
            try:
                await allow_revoke.wait()
            except asyncio.CancelledError:
                revoke_cancelled.append(reference.value)
                raise
            revoked.append(reference.value)

    task = asyncio.create_task(
        run_with_delegation(context(), Auth(), lambda _: _return("candidate"))
    )
    await asyncio.wait_for(revoke_started.wait(), timeout=2)
    task.cancel()
    task.cancel()
    allow_revoke.set()

    with pytest.raises(asyncio.CancelledError):
        await asyncio.wait_for(asyncio.shield(task), timeout=2)

    assert revoked == [REF]
    assert revoke_cancelled == []
    assert not any(
        pending.get_name() == "chat-actor-delegation-revoke"
        for pending in asyncio.all_tasks()
    )


@pytest.mark.asyncio
async def test_owned_revoke_deadline_cancels_and_joins_cleanup_task(monkeypatch):
    from app.integrations.auth_actor_delegation import lifecycle

    monkeypatch.setattr(lifecycle, "DELEGATION_REVOKE_TIMEOUT_SECONDS", 0.02)
    revoke_started = asyncio.Event()
    revoke_cancelled = []

    class Auth:
        async def issue(self, _):
            return OpaqueActorDelegation(REF), datetime.now(UTC) + timedelta(seconds=60)

        async def revoke(self, reference):
            revoke_started.set()
            try:
                await asyncio.Event().wait()
            except asyncio.CancelledError:
                revoke_cancelled.append(reference.value)
                raise

    task = asyncio.create_task(
        run_with_delegation(context(), Auth(), lambda _: _return("candidate"))
    )
    await asyncio.wait_for(revoke_started.wait(), timeout=2)

    with pytest.raises(DelegationCleanupException):
        await asyncio.wait_for(asyncio.shield(task), timeout=2)

    assert revoke_cancelled == [REF]
    assert not any(
        pending.get_name() == "chat-actor-delegation-revoke"
        for pending in asyncio.all_tasks()
    )


async def _return(value):
    return value
