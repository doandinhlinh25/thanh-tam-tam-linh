import asyncio
import json
import time
from datetime import UTC, datetime

import httpx
import pytest

from app.clients.tenant_authorization import (
    TenantAuthorizationConfig,
    TenantAuthorizationHttpClient,
)
from app.clients.tenant_httpx_factory import create_tenant_httpx_client
from app.core.actor_delegation import ServiceBearerCredential
from app.core.actor_delegation_headers import extract_actor_delegation
from app.core.delegated_actor_context import (
    ActorContextVerificationError,
    ActorVerificationPolicy,
    DelegationTransportContext,
    RequestedActorContext,
    VerificationFailure,
)
from app.core.tenant_actor_verifier import TenantActorContextVerifier

TENANT = "507f1f77bcf86cd799439011"
COURSE = "507f1f77bcf86cd799439012"
ACTOR_A = "507f1f77bcf86cd799439013"
ACTOR_B = "507f1f77bcf86cd799439099"
TOKEN = "R" * 40
REF_A = "ad1_" + "A" * 43
REF_B = "ad1_" + "B" * 43
NOW = datetime(2026, 1, 1, 0, 0, 10, tzinfo=UTC)


class BytesStream(httpx.AsyncByteStream):
    def __init__(self, value):
        self.value = value
        self.closed = False

    async def __aiter__(self):
        yield self.value

    async def aclose(self):
        self.closed = True


def json_response(status, value):
    payload = json.dumps(value, separators=(",", ":")).encode("utf-8")
    return httpx.Response(
        status,
        headers={"content-type": "application/json"},
        stream=BytesStream(payload),
    )


def config(**overrides):
    fields = dict(
        base_url="https://tenant.internal",
        service_credential=ServiceBearerCredential(TOKEN),
        connect_timeout=0.2,
        read_timeout=0.5,
        write_timeout=0.2,
        pool_timeout=0.1,
        total_timeout=1.0,
        max_response_bytes=16384,
        max_connections=10,
        max_keepalive_connections=5,
        max_checked_at_age=10.0,
        max_future_clock_skew=1.0,
    )
    fields.update(overrides)
    return TenantAuthorizationConfig(**fields)


def success_body(actor=ACTOR_A, tenant=TENANT, course=COURSE, audience="retrieval"):
    return {
        "successful": True,
        "data": {
            "allowed": True,
            "actorId": actor,
            "tenantId": tenant,
            "courseId": course,
            "action": "chat:ask",
            "audience": audience,
            "expiresAt": "2026-01-01T00:00:40Z",
            "checkedAt": "2026-01-01T00:00:09Z",
        },
        "error": None,
    }


def failure_body(code):
    return {
        "successful": False,
        "data": None,
        "error": {"errorCode": code, "errorMessage": "SYNTHETIC_UPSTREAM", "fieldErrors": {}},
    }


def requested(actor=ACTOR_A, tenant=TENANT, course=COURSE, request_id="req-integration"):
    return RequestedActorContext(request_id, actor, tenant, course, "course_only", "chat:ask")


def raw_proof(reference=REF_A):
    return extract_actor_delegation([(b"x-actor-delegation", reference.encode("ascii"))])


def make_verifier(transport, *, cfg=None, monotonic=time.monotonic):
    resolved = cfg or config()
    client = create_tenant_httpx_client(resolved, transport=transport)
    gateway = TenantAuthorizationHttpClient(
        resolved, client=client, utc_now=lambda: NOW, monotonic=monotonic
    )
    verifier = TenantActorContextVerifier(
        gateway,
        policy=ActorVerificationPolicy(10.0, 1.0),
        utc_now=lambda: NOW,
        monotonic=monotonic,
    )
    return client, verifier


@pytest.mark.asyncio
async def test_actual_07a_adapter_full_success_wire_and_verified_context():
    observed = []

    async def handler(request):
        observed.append(request)
        return json_response(200, success_body())

    client, verifier = make_verifier(httpx.MockTransport(handler))
    try:
        context = await verifier.verify(requested(), DelegationTransportContext(raw_proof()))
        assert context.actor_user_id == ACTOR_A
        assert context.tenant_id == TENANT and context.course_id == COURSE
        assert context.request_id == "req-integration"
        assert context.audience == "retrieval"
        assert len(observed) == 1
        wire = observed[0]
        assert wire.method == "POST"
        assert str(wire.url) == "https://tenant.internal/internal/authorization/actor-delegation"
        assert wire.headers["authorization"] == f"Bearer {TOKEN}"
        assert wire.headers["x-actor-delegation"] == REF_A
        assert "cookie" not in wire.headers
        assert json.loads(wire.content) == {
            "tenantId": TENANT,
            "courseId": COURSE,
            "action": "chat:ask",
        }
        assert client.is_closed is False
    finally:
        await client.aclose()


@pytest.mark.asyncio
async def test_actual_adapter_success_for_forged_actor_is_rejected_by_binding():
    async def handler(_request):
        return json_response(200, success_body(actor=ACTOR_B))

    client, verifier = make_verifier(httpx.MockTransport(handler))
    try:
        with pytest.raises(ActorContextVerificationError) as caught:
            await verifier.verify(requested(), DelegationTransportContext(raw_proof()))
        assert caught.value.kind is VerificationFailure.ACTOR_BINDING_MISMATCH
    finally:
        await client.aclose()


@pytest.mark.parametrize(
    "body,expected",
    [
        (
            success_body(tenant="507f1f77bcf86cd799439099"),
            VerificationFailure.AUTHORITY_INVALID_RESPONSE,
        ),
        (
            success_body(course="507f1f77bcf86cd799439099"),
            VerificationFailure.AUTHORITY_INVALID_RESPONSE,
        ),
        (success_body(audience="document"), VerificationFailure.AUTHORITY_INVALID_RESPONSE),
    ],
)
@pytest.mark.asyncio
async def test_actual_adapter_rejects_scope_or_audience_mismatch(body, expected):
    async def handler(_request):
        return json_response(200, body)

    client, verifier = make_verifier(httpx.MockTransport(handler))
    try:
        with pytest.raises(ActorContextVerificationError) as caught:
            await verifier.verify(requested(), DelegationTransportContext(raw_proof()))
        assert caught.value.kind is expected
    finally:
        await client.aclose()


@pytest.mark.parametrize(
    "headers,expected",
    [
        ([], VerificationFailure.MISSING_PROOF),
        (
            [(b"x-actor-delegation", REF_A.encode()), (b"X-Actor-Delegation", REF_A.encode())],
            VerificationFailure.AMBIGUOUS_PROOF,
        ),
        ([(b"x-actor-delegation", b"ad1_bad")], VerificationFailure.INVALID_PROOF),
    ],
)
@pytest.mark.asyncio
async def test_proof_rejected_before_any_adapter_transport(headers, expected):
    sends = 0

    async def handler(_request):
        nonlocal sends
        sends += 1
        return json_response(200, success_body())

    client, verifier = make_verifier(httpx.MockTransport(handler))
    try:
        with pytest.raises(ActorContextVerificationError) as caught:
            proof = extract_actor_delegation(headers)
            await verifier.verify(requested(), DelegationTransportContext(proof))
        assert caught.value.kind is expected
        assert sends == 0
    finally:
        await client.aclose()


@pytest.mark.parametrize(
    "status,code,expected",
    [
        (403, "COURSE_ACCESS_DENIED", VerificationFailure.AUTHORITY_DENIED),
        (401, "SERVICE_CREDENTIAL_INVALID", VerificationFailure.AUTHORITY_CREDENTIAL_FAILURE),
        (503, "ACTOR_DELEGATION_UNAVAILABLE", VerificationFailure.AUTHORITY_UNAVAILABLE),
    ],
)
@pytest.mark.asyncio
async def test_actual_adapter_failure_categories_are_preserved(status, code, expected):
    async def handler(_request):
        return json_response(status, failure_body(code))

    client, verifier = make_verifier(httpx.MockTransport(handler))
    try:
        with pytest.raises(ActorContextVerificationError) as caught:
            await verifier.verify(requested(), DelegationTransportContext(raw_proof()))
        assert caught.value.kind is expected
    finally:
        await client.aclose()


class BlockingStream(httpx.AsyncByteStream):
    def __init__(self):
        self.started = asyncio.Event()
        self.closed = False

    async def __aiter__(self):
        self.started.set()
        await asyncio.Event().wait()
        yield b"unreachable"

    async def aclose(self):
        self.closed = True


@pytest.mark.asyncio
async def test_parent_deadline_during_actual_adapter_stream_closes_stream_and_keeps_client_open():
    stream = BlockingStream()

    async def handler(_request):
        return httpx.Response(200, headers={"content-type": "application/json"}, stream=stream)

    client, verifier = make_verifier(httpx.MockTransport(handler))
    try:
        deadline = time.monotonic() + 0.04
        with pytest.raises(ActorContextVerificationError) as caught:
            await verifier.verify(
                requested(), DelegationTransportContext(raw_proof()), deadline=deadline
            )
        assert caught.value.kind is VerificationFailure.DEADLINE_EXCEEDED
        assert stream.started.is_set() and stream.closed
        assert client.is_closed is False
    finally:
        await client.aclose()


@pytest.mark.asyncio
async def test_external_cancellation_during_actual_adapter_stream_propagates_and_cleans_up():
    stream = BlockingStream()

    async def handler(_request):
        return httpx.Response(200, headers={"content-type": "application/json"}, stream=stream)

    client, verifier = make_verifier(httpx.MockTransport(handler))
    try:
        task = asyncio.create_task(
            verifier.verify(requested(), DelegationTransportContext(raw_proof()))
        )
        await asyncio.wait_for(stream.started.wait(), timeout=1.0)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
        assert stream.closed
        assert client.is_closed is False
    finally:
        await client.aclose()


@pytest.mark.asyncio
async def test_concurrent_actual_adapter_calls_bind_each_reference_to_its_actor():
    entered_a, entered_b = asyncio.Event(), asyncio.Event()
    release_a, release_b = asyncio.Event(), asyncio.Event()
    seen = []

    async def handler(request):
        reference = request.headers["x-actor-delegation"]
        seen.append(reference)
        if reference == REF_A:
            entered_a.set()
            await release_a.wait()
            actor = ACTOR_A
        else:
            entered_b.set()
            await release_b.wait()
            actor = ACTOR_B
        return json_response(200, success_body(actor=actor))

    client, verifier = make_verifier(httpx.MockTransport(handler))
    try:
        task_a = asyncio.create_task(
            verifier.verify(
                requested(actor=ACTOR_A, request_id="req-a"),
                DelegationTransportContext(raw_proof(REF_A)),
            )
        )
        task_b = asyncio.create_task(
            verifier.verify(
                requested(actor=ACTOR_B, request_id="req-b"),
                DelegationTransportContext(raw_proof(REF_B)),
            )
        )
        await asyncio.wait_for(asyncio.gather(entered_a.wait(), entered_b.wait()), timeout=1.0)
        release_b.set()
        context_b = await task_b
        release_a.set()
        context_a = await task_a
        assert context_a.actor_user_id == ACTOR_A and context_a.request_id == "req-a"
        assert context_b.actor_user_id == ACTOR_B and context_b.request_id == "req-b"
        assert set(seen) == {REF_A, REF_B}
        assert client.is_closed is False
    finally:
        release_a.set()
        release_b.set()
        await client.aclose()
