import asyncio
import json
from datetime import UTC, datetime, timedelta

import httpx
import pytest

from app.integrations.auth_actor_delegation.client import AuthActorDelegationClient
from app.integrations.auth_actor_delegation.context import (
    DelegationIssueContext,
    OpaqueActorDelegation,
)
from app.integrations.auth_actor_delegation.errors import (
    ActorDelegationException,
    ActorDelegationInvalidResponseException,
)
from app.integrations.auth_actor_delegation.lifecycle import run_with_delegation

REF = "ad1_" + "z" * 43


@pytest.mark.asyncio
async def test_auth_issue_and_revoke_isolate_credentials_and_redact_reference():
    captured = []

    async def handler(request):
        assert request.headers["authorization"] == "Bearer chat-service-secret"
        captured.append((request.url.path, request.headers, request.content))
        if request.url.path.endswith("/revoke"):
            return httpx.Response(
                200, json={"successful": True, "data": {"revoked": True}, "error": None}
            )
        return httpx.Response(
            201,
            json={
                "successful": True,
                "error": None,
                "data": {
                    "tenantId": "b" * 24,
                    "courseId": "c" * 24,
                    "action": "chat:ask",
                    "actorDelegation": REF,
                    "actorId": "a" * 24,
                    "audiences": ["retrieval", "document"],
                    "expiresAt": (
                        datetime.now(UTC) + timedelta(seconds=60)
                    ).isoformat(),
                },
            },
        )

    http = httpx.AsyncClient(
        base_url="http://auth", transport=httpx.MockTransport(handler)
    )
    client = AuthActorDelegationClient("http://auth", "chat-service-secret", http)
    context = DelegationIssueContext(
        "b" * 24,
        "c" * 24,
        "a" * 24,
        "request",
        "tokenAdmin=session-private",
        "csrf-private",
    )
    reference, _ = await client.issue(context)
    await client.revoke(reference)
    issue = captured[0]
    revoke = captured[1]
    assert json.loads(issue[2]) == {
        "tenantId": "b" * 24,
        "courseId": "c" * 24,
        "action": "chat:ask",
    }
    assert issue[1]["cookie"] == "tokenAdmin=session-private"
    assert issue[1]["x-csrf-token"] == "csrf-private"
    assert revoke[1]["x-actor-delegation"] == REF
    assert "cookie" not in revoke[1] and "x-csrf-token" not in revoke[1]
    assert "private" not in repr(reference)
    await client.close()


@pytest.mark.asyncio
async def test_invalid_issue_binding_revokes_only_well_formed_reference():
    revoked = []

    async def handler(request):
        if request.url.path.endswith("/revoke"):
            revoked.append(request.headers.get("x-actor-delegation"))
            return httpx.Response(
                200, json={"successful": True, "data": {"revoked": True}, "error": None}
            )
        return httpx.Response(
            201,
            json={
                "successful": True,
                "error": None,
                "data": {
                    "tenantId": "d" * 24,
                    "courseId": "c" * 24,
                    "action": "chat:ask",
                    "actorDelegation": REF,
                    "actorId": "a" * 24,
                    "audiences": ["retrieval", "document"],
                    "expiresAt": (
                        datetime.now(UTC) + timedelta(seconds=60)
                    ).isoformat(),
                },
            },
        )

    http = httpx.AsyncClient(
        base_url="http://auth", transport=httpx.MockTransport(handler)
    )
    client = AuthActorDelegationClient("http://auth", "chat-service-secret", http)
    context = DelegationIssueContext(
        "b" * 24, "c" * 24, "a" * 24, "request", "tokenAdmin=session", "csrf"
    )
    with pytest.raises(ActorDelegationInvalidResponseException) as raised:
        await client.issue(context)
    assert "invalid response" in str(raised.value).lower()
    assert revoked == [REF]
    await client.close()


@pytest.mark.asyncio
async def test_cancelled_malformed_issue_waits_for_owned_bounded_revoke():
    revoke_started = asyncio.Event()
    allow_revoke = asyncio.Event()
    revoke_calls = []
    completed_revokes = []

    async def handler(request):
        if request.url.path.endswith("/revoke"):
            revoke_calls.append(request.headers.get("x-actor-delegation"))
            revoke_started.set()
            await allow_revoke.wait()
            completed_revokes.append(request.headers.get("x-actor-delegation"))
            return httpx.Response(
                200, json={"successful": True, "data": {"revoked": True}, "error": None}
            )
        return httpx.Response(
            201,
            json={
                "successful": True,
                "error": None,
                "data": {
                    "tenantId": "d" * 24,
                    "courseId": "c" * 24,
                    "action": "chat:ask",
                    "actorDelegation": REF,
                    "actorId": "a" * 24,
                    "audiences": ["retrieval", "document"],
                    "expiresAt": (
                        datetime.now(UTC) + timedelta(seconds=60)
                    ).isoformat(),
                },
            },
        )

    http = httpx.AsyncClient(
        base_url="http://auth", transport=httpx.MockTransport(handler)
    )
    client = AuthActorDelegationClient("http://auth", "chat-service-secret", http)
    context = DelegationIssueContext(
        "b" * 24, "c" * 24, "a" * 24, "request", "tokenAdmin=session", "csrf"
    )
    task = asyncio.create_task(client.issue(context))
    await asyncio.wait_for(revoke_started.wait(), timeout=2)
    task.cancel()
    allow_revoke.set()

    with pytest.raises(asyncio.CancelledError):
        await asyncio.wait_for(asyncio.shield(task), timeout=2)

    assert revoke_calls == [REF]
    assert completed_revokes == [REF]
    assert not any(
        pending.get_name() == "chat-actor-delegation-revoke"
        for pending in asyncio.all_tasks()
    )
    await client.close()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "status,payload,error_code",
    [
        (403, {"error": {"errorCode": "COURSE_ACCESS_DENIED"}}, "COURSE_ACCESS_DENIED"),
        (504, {"error": {"errorCode": "UNKNOWN"}}, "AUTH_DEPENDENCY_TIMEOUT"),
        (503, {"error": {"errorCode": "UNKNOWN"}}, "AUTH_DEPENDENCY_FAILURE"),
        (400, {"error": {"errorCode": "UNKNOWN"}}, "AUTH_DEPENDENCY_INVALID_RESPONSE"),
    ],
)
async def test_auth_status_mapping_never_exposes_response_body(
    status, payload, error_code
):
    async def handler(_request):
        return httpx.Response(status, json=payload)

    http = httpx.AsyncClient(
        base_url="http://auth",
        transport=httpx.MockTransport(handler),
    )
    client = AuthActorDelegationClient("http://auth", "secret", http)
    with pytest.raises(ActorDelegationException) as raised:
        await client._request("POST", "/internal/test", headers={}, body={})
    assert raised.value.error_code == error_code
    assert "secret" not in str(raised.value)
    await client.close()


@pytest.mark.asyncio
async def test_auth_malformed_oversized_and_transport_failures_are_sanitized():
    async def malformed(_request):
        return httpx.Response(200, content=b"not-json")

    client_http = httpx.AsyncClient(
        base_url="http://auth", transport=httpx.MockTransport(malformed)
    )
    client = AuthActorDelegationClient("http://auth", "secret", client_http)
    with pytest.raises(ActorDelegationInvalidResponseException):
        await client._request("POST", "/internal/test", headers={}, body={})
    await client.close()

    async def oversized(_request):
        return httpx.Response(
            200, content=b" " * (AuthActorDelegationClient.MAX_BODY + 1)
        )

    oversized_http = httpx.AsyncClient(
        base_url="http://auth", transport=httpx.MockTransport(oversized)
    )
    oversized_client = AuthActorDelegationClient(
        "http://auth", "secret", oversized_http
    )
    with pytest.raises(ActorDelegationInvalidResponseException):
        await oversized_client._request("POST", "/internal/test", headers={}, body={})
    await oversized_client.close()

    async def unavailable(_request):
        raise httpx.ConnectError("secret upstream details")

    unavailable_http = httpx.AsyncClient(
        base_url="http://auth", transport=httpx.MockTransport(unavailable)
    )
    unavailable_client = AuthActorDelegationClient(
        "http://auth", "secret", unavailable_http
    )
    with pytest.raises(ActorDelegationException) as raised:
        await unavailable_client._request("POST", "/internal/test", headers={}, body={})
    assert "secret" not in str(raised.value)
    await unavailable_client.close()


@pytest.mark.asyncio
async def test_auth_client_owns_and_reopens_only_its_internal_client():
    client = AuthActorDelegationClient("http://auth", "secret")
    first = await client._get_client()
    assert first.follow_redirects is False
    assert first._trust_env is False
    await client.close()
    second = await client._get_client()
    assert second is not first
    await client.close()
    await client.close()


@pytest.mark.asyncio
async def test_issue_timeout_is_ambiguous_without_revoke_or_retrieval():
    request_paths = []
    handler_cancelled = asyncio.Event()
    retrieval_calls = []

    async def handler(request):
        request_paths.append(request.url.path)
        try:
            await asyncio.Event().wait()
        except asyncio.CancelledError:
            handler_cancelled.set()
            raise

    http = httpx.AsyncClient(
        base_url="http://auth", transport=httpx.MockTransport(handler)
    )
    client = AuthActorDelegationClient("http://auth", "chat-service-secret", http)
    context = DelegationIssueContext(
        "b" * 24, "c" * 24, "a" * 24, "request", "tokenAdmin=session", "csrf"
    )

    async def retrieve(_reference: OpaqueActorDelegation):
        retrieval_calls.append("retrieval")

    with pytest.raises(ActorDelegationException) as raised:
        await run_with_delegation(context, client, retrieve)

    assert raised.value.status_code == 504
    assert raised.value.error_code == "AUTH_DEPENDENCY_TIMEOUT"
    assert request_paths == ["/internal/actor-delegations"]
    assert handler_cancelled.is_set()
    assert retrieval_calls == []
    await client.close()
