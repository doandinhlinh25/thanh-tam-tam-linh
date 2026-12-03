import asyncio
from datetime import UTC, datetime, timedelta

import pytest

from app.clients.tenant_authorization import (
    FailureKind,
    TenantAuthorizationError,
    TenantAuthorizationResult,
    TenantAuthorizationScope,
)
from app.core.actor_delegation import OpaqueActorDelegation
from app.core.delegated_actor_context import (
    ActorContextValueError,
    ActorContextVerificationError,
    ActorVerificationPolicy,
    DelegatedVerifiedActorContext,
    DelegationTransportContext,
    RequestedActorContext,
    VerificationFailure,
)
from app.core.tenant_actor_verifier import TenantActorContextVerifier

TENANT = "507f1f77bcf86cd799439011"
COURSE = "507f1f77bcf86cd799439012"
ACTOR_A = "507f1f77bcf86cd799439013"
ACTOR_B = "507f1f77bcf86cd799439099"
REFERENCE_A = "ad1_" + "A" * 43
NOW = datetime(2026, 1, 1, 0, 0, 10, tzinfo=UTC)


def requested(actor=ACTOR_A, tenant=TENANT, course=COURSE, request_id="req-001"):
    return RequestedActorContext(request_id, actor, tenant, course, "course_only", "chat:ask")


def result(**overrides):
    fields = dict(
        actor_id=ACTOR_A,
        tenant_id=TENANT,
        course_id=COURSE,
        action="chat:ask",
        audience="retrieval",
        expires_at=NOW + timedelta(seconds=30),
        checked_at=NOW - timedelta(seconds=1),
    )
    fields.update(overrides)
    return TenantAuthorizationResult(**fields)


_DEFAULT_ANSWER = object()


class FakeGateway:
    def __init__(self, answer=_DEFAULT_ANSWER, error=None):
        self.answer = result() if answer is _DEFAULT_ANSWER and error is None else answer
        self.error = error
        self.calls = []
        self.callback = None

    async def authorize(self, scope, reference, *, deadline=None):
        self.calls.append((scope, reference, deadline))
        if self.callback is not None:
            return await self.callback(scope, reference, deadline)
        if self.error is not None:
            raise self.error
        return self.answer


def verifier(gateway, *, now=NOW, monotonic=lambda: 100.0, policy=None):
    return TenantActorContextVerifier(
        gateway,
        policy=policy or ActorVerificationPolicy(10.0, 1.0),
        utc_now=lambda: now,
        monotonic=monotonic,
    )


def verify(v, request=None, ref=REFERENCE_A, deadline=None):
    return asyncio.run(
        v.verify(
            request or requested(),
            DelegationTransportContext(OpaqueActorDelegation(ref)),
            deadline=deadline,
        )
    )


def test_success_binds_canonical_authority_and_builds_frozen_secret_free_result():
    gateway = FakeGateway(answer=result(actor_id=ACTOR_A.upper(), tenant_id=TENANT.upper()))
    request = requested(actor=ACTOR_A.upper(), tenant=TENANT.upper(), request_id=" req-007 ")
    context = verify(verifier(gateway), request=request)
    assert context == DelegatedVerifiedActorContext(
        request_id=" req-007 ",
        actor_user_id=ACTOR_A,
        tenant_id=TENANT,
        course_id=COURSE,
        scope="course_only",
        action="chat:ask",
        audience="retrieval",
        checked_at=NOW - timedelta(seconds=1),
        expires_at=NOW + timedelta(seconds=30),
    )
    assert len(gateway.calls) == 1
    assert gateway.calls[0][0] == TenantAuthorizationScope(TENANT, COURSE, "chat:ask")
    assert gateway.calls[0][1].reveal_for_header() == REFERENCE_A
    assert gateway.calls[0][2] is None
    assert REFERENCE_A not in repr(context)
    with pytest.raises(AttributeError):
        context.actor_user_id = ACTOR_B


@pytest.mark.parametrize(
    "args",
    [
        (None, ACTOR_A, TENANT, COURSE, "course_only", "chat:ask"),
        ("   ", ACTOR_A, TENANT, COURSE, "course_only", "chat:ask"),
        ("req", True, TENANT, COURSE, "course_only", "chat:ask"),
        ("req", ACTOR_A, 12, COURSE, "course_only", "chat:ask"),
        ("req", ACTOR_A, TENANT, b"course", "course_only", "chat:ask"),
        ("req", ACTOR_A, TENANT, COURSE, "combined", "chat:ask"),
        ("req", ACTOR_A, TENANT, COURSE, "course_only", "document:read"),
        ("req", "５０７f1f77bcf86cd799439013", TENANT, COURSE, "course_only", "chat:ask"),
    ],
)
def test_requested_context_rejects_bad_values_without_coercion(args):
    with pytest.raises(ActorContextValueError):
        RequestedActorContext(*args)


def test_invalid_forged_context_object_fails_before_gateway():
    gateway = FakeGateway()
    forged = object.__new__(RequestedActorContext)
    object.__setattr__(forged, "request_id", "req")
    object.__setattr__(forged, "actor_user_id", "bad")
    object.__setattr__(forged, "tenant_id", TENANT)
    object.__setattr__(forged, "course_id", COURSE)
    object.__setattr__(forged, "scope", "course_only")
    object.__setattr__(forged, "action", "chat:ask")
    with pytest.raises(ActorContextVerificationError) as caught:
        verify(verifier(gateway), request=forged)
    assert caught.value.kind is VerificationFailure.INVALID_REQUESTED_CONTEXT
    assert gateway.calls == []


@pytest.mark.parametrize("bad", [None, object(), "not-transport"])
def test_invalid_transport_context_fails_before_gateway(bad):
    gateway = FakeGateway()
    v = verifier(gateway)
    with pytest.raises(ActorContextVerificationError) as caught:
        asyncio.run(v.verify(requested(), bad))
    assert caught.value.kind is VerificationFailure.INVALID_PROOF
    assert gateway.calls == []


def test_actor_mismatch_is_distinct_from_authority_integrity_failure():
    gateway = FakeGateway(answer=result(actor_id=ACTOR_B))
    with pytest.raises(ActorContextVerificationError) as caught:
        verify(verifier(gateway))
    assert caught.value.kind is VerificationFailure.ACTOR_BINDING_MISMATCH
    assert len(gateway.calls) == 1


@pytest.mark.parametrize(
    "changes",
    [
        {"tenant_id": "507f1f77bcf86cd799439099"},
        {"course_id": "507f1f77bcf86cd799439099"},
        {"action": "document:read"},
        {"audience": "document"},
        {"actor_id": "not-an-object-id"},
    ],
)
def test_authority_scope_and_domain_mismatch_fails_closed(changes):
    gateway = FakeGateway(answer=result(**changes))
    with pytest.raises(ActorContextVerificationError) as caught:
        verify(verifier(gateway))
    assert caught.value.kind is VerificationFailure.AUTHORITY_INVALID_RESPONSE


@pytest.mark.parametrize("answer", [None, {}, object()])
def test_wrong_authority_result_type_fails_closed(answer):
    gateway = FakeGateway(answer=answer)
    with pytest.raises(ActorContextVerificationError) as caught:
        verify(verifier(gateway))
    assert caught.value.kind is VerificationFailure.AUTHORITY_INVALID_RESPONSE


def test_authority_checked_exactly_at_expiry_is_rejected():
    expiry = NOW + timedelta(seconds=30)
    gateway = FakeGateway(answer=result(expires_at=expiry, checked_at=expiry))
    with pytest.raises(ActorContextVerificationError) as caught:
        verify(verifier(gateway))
    assert caught.value.kind is VerificationFailure.AUTHORITY_INVALID_RESPONSE


@pytest.mark.parametrize(
    "changes,expected",
    [
        ({"expires_at": NOW}, VerificationFailure.AUTHORITY_EXPIRED),
        ({"expires_at": NOW - timedelta(microseconds=1)}, VerificationFailure.AUTHORITY_EXPIRED),
        (
            {"checked_at": NOW + timedelta(seconds=2)},
            VerificationFailure.AUTHORITY_INVALID_RESPONSE,
        ),
        ({"checked_at": NOW - timedelta(seconds=11)}, VerificationFailure.AUTHORITY_STALE),
        (
            {"checked_at": datetime(2026, 1, 1, 0, 0, 9)},
            VerificationFailure.AUTHORITY_INVALID_RESPONSE,
        ),
        (
            {"checked_at": NOW + timedelta(seconds=30)},
            VerificationFailure.AUTHORITY_INVALID_RESPONSE,
        ),
        (
            {"checked_at": NOW + timedelta(seconds=31)},
            VerificationFailure.AUTHORITY_INVALID_RESPONSE,
        ),
    ],
)
def test_expiry_order_freshness_and_clock_boundaries(changes, expected):
    gateway = FakeGateway(answer=result(**changes))
    with pytest.raises(ActorContextVerificationError) as caught:
        verify(verifier(gateway), deadline=None)
    assert caught.value.kind is expected


def test_freshness_boundaries_are_inclusive_but_expiry_is_strict():
    exact_age = NOW - timedelta(seconds=10)
    exact_future_skew = NOW + timedelta(seconds=1)
    assert (
        verify(verifier(FakeGateway(answer=result(checked_at=exact_age)))).checked_at == exact_age
    )
    assert (
        verify(verifier(FakeGateway(answer=result(checked_at=exact_future_skew)))).checked_at
        == exact_future_skew
    )


@pytest.mark.parametrize(
    "policy",
    [
        {"max_checked_at_age": True, "max_future_clock_skew": 0.0},
        {"max_checked_at_age": float("nan"), "max_future_clock_skew": 0.0},
        {"max_checked_at_age": -1.0, "max_future_clock_skew": 0.0},
        {"max_checked_at_age": 1.0, "max_future_clock_skew": float("inf")},
    ],
)
def test_freshness_policy_requires_explicit_finite_nonnegative_values(policy):
    with pytest.raises(ActorContextValueError):
        ActorVerificationPolicy(**policy)


@pytest.mark.parametrize("deadline", [True, float("nan"), float("inf"), "100"])
def test_invalid_deadline_fails_before_gateway(deadline):
    gateway = FakeGateway()
    with pytest.raises(ActorContextVerificationError) as caught:
        verify(verifier(gateway), deadline=deadline)
    assert caught.value.kind is VerificationFailure.INVALID_DEADLINE
    assert gateway.calls == []


@pytest.mark.parametrize("deadline", [100.0, 99.0])
def test_exhausted_deadline_has_no_gateway_call(deadline):
    gateway = FakeGateway()
    with pytest.raises(ActorContextVerificationError) as caught:
        verify(verifier(gateway), deadline=deadline)
    assert caught.value.kind is VerificationFailure.DEADLINE_EXCEEDED
    assert gateway.calls == []


def test_absolute_deadline_is_forwarded_and_remaining_budget_rechecked():
    ticks = iter([100.0, 101.0, 102.0, 103.0])
    gateway = FakeGateway()
    context = verify(verifier(gateway, monotonic=lambda: next(ticks)), deadline=105.0)
    assert context.actor_user_id == ACTOR_A
    assert gateway.calls[0][2] == 105.0


def test_parent_deadline_expiring_during_gateway_wait_cancels_operation():
    gateway = FakeGateway()

    async def wait_forever(_scope, _reference, _deadline):
        await asyncio.Event().wait()

    gateway.callback = wait_forever
    now = __import__("time").monotonic()
    v = verifier(gateway, monotonic=__import__("time").monotonic)
    with pytest.raises(ActorContextVerificationError) as caught:
        asyncio.run(
            v.verify(
                requested(),
                DelegationTransportContext(OpaqueActorDelegation(REFERENCE_A)),
                deadline=now + 0.03,
            )
        )
    assert caught.value.kind is VerificationFailure.DEADLINE_EXCEEDED


def test_gateway_owned_timeout_without_parent_deadline_is_sanitized():
    gateway = FakeGateway(error=TimeoutError("SENSITIVE_TIMEOUT_SENTINEL"))
    with pytest.raises(ActorContextVerificationError) as caught:
        verify(verifier(gateway))
    assert caught.value.kind is VerificationFailure.GATEWAY_TIMEOUT
    assert "SENSITIVE_TIMEOUT_SENTINEL" not in str(caught.value)


def test_invalid_clocks_fail_closed_without_exposing_clock_error():
    gateway = FakeGateway()
    verifier_with_bad_clock = TenantActorContextVerifier(
        gateway,
        policy=ActorVerificationPolicy(10.0, 1.0),
        utc_now=lambda: (_ for _ in ()).throw(RuntimeError("SENSITIVE_CLOCK_SENTINEL")),
    )
    with pytest.raises(ActorContextVerificationError) as caught:
        verify(verifier_with_bad_clock)
    assert caught.value.kind is VerificationFailure.AUTHORITY_INVALID_RESPONSE
    assert "SENSITIVE_CLOCK_SENTINEL" not in str(caught.value)


@pytest.mark.parametrize("bad_monotonic", [lambda: float("nan"), lambda: True])
def test_invalid_monotonic_clock_fails_deadline_closed(bad_monotonic):
    gateway = FakeGateway()
    with pytest.raises(ActorContextVerificationError) as caught:
        verify(verifier(gateway, monotonic=bad_monotonic), deadline=101.0)
    assert caught.value.kind is VerificationFailure.INVALID_DEADLINE
    assert gateway.calls == []


def test_gateway_return_after_parent_deadline_is_rejected_before_success():
    ticks = iter([1.0, 1.0, 5.0])
    gateway = FakeGateway()
    with pytest.raises(ActorContextVerificationError) as caught:
        verify(verifier(gateway, monotonic=lambda: next(ticks)), deadline=5.0)
    assert caught.value.kind is VerificationFailure.DEADLINE_EXCEEDED


@pytest.mark.parametrize(
    "failure,expected",
    [
        (FailureKind.LOCAL_INVALID_INPUT, VerificationFailure.INVALID_REQUESTED_CONTEXT),
        (FailureKind.SERVICE_AUTH_REJECTED, VerificationFailure.AUTHORITY_CREDENTIAL_FAILURE),
        (FailureKind.ACTOR_DENIED, VerificationFailure.AUTHORITY_DENIED),
        (FailureKind.DEPENDENCY_UNAVAILABLE, VerificationFailure.AUTHORITY_UNAVAILABLE),
        (FailureKind.UPSTREAM_TIMEOUT, VerificationFailure.AUTHORITY_TIMEOUT),
        (FailureKind.UPSTREAM_INVALID_RESPONSE, VerificationFailure.AUTHORITY_INVALID_RESPONSE),
        (FailureKind.AUTHORITY_EXPIRED, VerificationFailure.AUTHORITY_EXPIRED),
    ],
)
def test_gateway_component_failures_preserve_typed_semantics(failure, expected):
    gateway = FakeGateway(error=TenantAuthorizationError(failure))
    with pytest.raises(ActorContextVerificationError) as caught:
        verify(verifier(gateway))
    assert caught.value.kind is expected


def test_unexpected_gateway_exception_is_sanitized_and_not_chained_for_display():
    gateway = FakeGateway(error=RuntimeError("SENSITIVE_GATEWAY_SENTINEL"))
    with pytest.raises(ActorContextVerificationError) as caught:
        verify(verifier(gateway))
    assert caught.value.kind is VerificationFailure.INTERNAL_VERIFICATION_FAILURE
    assert "SENSITIVE_GATEWAY_SENTINEL" not in str(caught.value)
    assert "SENSITIVE_GATEWAY_SENTINEL" not in repr(caught.value)
    assert caught.value.__suppress_context__ is True


def test_gateway_owned_timeout_is_distinct_from_verifier_parent_timeout():
    gateway = FakeGateway(error=TimeoutError("SENSITIVE_GATEWAY_SENTINEL"))
    with pytest.raises(ActorContextVerificationError) as caught:
        verify(verifier(gateway))
    assert caught.value.kind is VerificationFailure.GATEWAY_TIMEOUT
    assert "SENSITIVE_GATEWAY_SENTINEL" not in str(caught.value)


def test_cancellation_propagates_and_borrowed_gateway_is_not_closed():
    gateway = FakeGateway()
    entered = asyncio.Event()
    never = asyncio.Event()

    async def blocked(_scope, _reference, _deadline):
        entered.set()
        await never.wait()

    gateway.callback = blocked

    async def scenario():
        task = asyncio.create_task(
            verifier(gateway).verify(
                requested(), DelegationTransportContext(OpaqueActorDelegation(REFERENCE_A))
            )
        )
        await entered.wait()
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task

    asyncio.run(scenario())
    assert len(gateway.calls) == 1


def test_cancelling_one_request_does_not_cancel_an_interleaved_request():
    entered_a, entered_b, release_b = asyncio.Event(), asyncio.Event(), asyncio.Event()
    gateway = FakeGateway()
    reference_b = "ad1_" + "B" * 43

    async def controlled(scope, reference, _deadline):
        if reference.reveal_for_header() == REFERENCE_A:
            entered_a.set()
            await asyncio.Event().wait()
        entered_b.set()
        await release_b.wait()
        return result()

    gateway.callback = controlled

    async def scenario():
        v = verifier(gateway)
        task_a = asyncio.create_task(
            v.verify(requested(), DelegationTransportContext(OpaqueActorDelegation(REFERENCE_A)))
        )
        task_b = asyncio.create_task(
            v.verify(
                requested(request_id="req-b"),
                DelegationTransportContext(OpaqueActorDelegation(reference_b)),
            )
        )
        await asyncio.gather(entered_a.wait(), entered_b.wait())
        task_a.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task_a
        release_b.set()
        return await task_b

    result_b = asyncio.run(scenario())
    assert result_b.request_id == "req-b"
    assert result_b.actor_user_id == ACTOR_A
    assert len(gateway.calls) == 2


def test_invalid_verifier_dependencies_are_rejected_at_construction():
    with pytest.raises(ValueError):
        TenantActorContextVerifier(None, policy=ActorVerificationPolicy(1, 0))
    with pytest.raises(ValueError):
        TenantActorContextVerifier(object(), policy=ActorVerificationPolicy(1, 0))
    with pytest.raises(ValueError):
        TenantActorContextVerifier(FakeGateway(), policy=object())


def test_non_context_request_is_rejected_before_gateway():
    gateway = FakeGateway()
    v = verifier(gateway)
    with pytest.raises(ActorContextVerificationError) as caught:
        asyncio.run(
            v.verify(object(), DelegationTransportContext(OpaqueActorDelegation(REFERENCE_A)))
        )
    assert caught.value.kind is VerificationFailure.INVALID_REQUESTED_CONTEXT
    assert gateway.calls == []


def test_same_reference_is_authorized_again_without_positive_cache():
    gateway = FakeGateway()
    v = verifier(gateway)
    assert verify(v).actor_user_id == ACTOR_A
    assert verify(v).actor_user_id == ACTOR_A
    assert len(gateway.calls) == 2


def test_two_requests_interleave_without_cross_actor_or_scope_state():
    tenant_b = "507f1f77bcf86cd799439021"
    course_b = "507f1f77bcf86cd799439022"
    actor_b = "507f1f77bcf86cd799439023"
    ref_b = "ad1_" + "B" * 43
    entered_a, entered_b = asyncio.Event(), asyncio.Event()
    release_a, release_b = asyncio.Event(), asyncio.Event()
    gateway = FakeGateway()

    async def controlled(scope, reference, _deadline):
        if reference.reveal_for_header() == REFERENCE_A:
            entered_a.set()
            await release_a.wait()
            return result()
        entered_b.set()
        await release_b.wait()
        return result(actor_id=actor_b, tenant_id=tenant_b, course_id=course_b)

    gateway.callback = controlled

    async def scenario():
        v = verifier(gateway)
        task_a = asyncio.create_task(
            v.verify(requested(), DelegationTransportContext(OpaqueActorDelegation(REFERENCE_A)))
        )
        task_b = asyncio.create_task(
            v.verify(
                requested(actor=actor_b, tenant=tenant_b, course=course_b, request_id="req-b"),
                DelegationTransportContext(OpaqueActorDelegation(ref_b)),
            )
        )
        await asyncio.gather(entered_a.wait(), entered_b.wait())
        release_b.set()
        context_b = await task_b
        release_a.set()
        context_a = await task_a
        return context_a, context_b

    context_a, context_b = asyncio.run(scenario())
    assert (context_a.actor_user_id, context_a.tenant_id, context_a.course_id) == (
        ACTOR_A,
        TENANT,
        COURSE,
    )
    assert (context_b.actor_user_id, context_b.tenant_id, context_b.course_id) == (
        actor_b,
        tenant_b,
        course_b,
    )
    assert {call[1].reveal_for_header() for call in gateway.calls} == {REFERENCE_A, ref_b}
