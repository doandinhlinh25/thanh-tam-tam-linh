"""Focused timeout-ownership evidence for the existing 07B verifier."""

import time

import pytest

from app.core.actor_delegation import OpaqueActorDelegation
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
ACTOR = "507f1f77bcf86cd799439013"
REFERENCE = "ad1_" + "A" * 43


class TimeoutGateway:
    def __init__(self):
        self.deadlines = []

    async def authorize(self, _scope, _reference, *, deadline=None):
        self.deadlines.append(deadline)
        raise TimeoutError("SENSITIVE_GATEWAY_TIMEOUT_SENTINEL")


@pytest.mark.asyncio
async def test_gateway_timeout_before_live_parent_deadline_keeps_gateway_classification():
    gateway = TimeoutGateway()
    verifier = TenantActorContextVerifier(
        gateway,
        policy=ActorVerificationPolicy(30.0, 1.0),
    )
    requested = RequestedActorContext(
        "req-timeout", ACTOR, TENANT, COURSE, "course_only", "chat:ask"
    )
    deadline = time.monotonic() + 5.0

    with pytest.raises(ActorContextVerificationError) as caught:
        await verifier.verify(
            requested,
            DelegationTransportContext(OpaqueActorDelegation(REFERENCE)),
            deadline=deadline,
        )

    assert caught.value.kind is VerificationFailure.GATEWAY_TIMEOUT
    assert caught.value.__suppress_context__ is True
    assert "SENSITIVE_GATEWAY_TIMEOUT_SENTINEL" not in str(caught.value)
    assert gateway.deadlines == [deadline]
