"""Immutable request, transport, and verified-result values for delegated actor checks."""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime
from enum import Enum

from app.core.actor_delegation import OpaqueActorDelegation, normalize_object_id


class ActorContextValueError(ValueError):
    """A sanitized invalid local actor-context value."""


class VerificationFailure(str, Enum):  # noqa: UP042 - keep string-enum compatibility.
    INVALID_REQUESTED_CONTEXT = "invalid_requested_context"
    MISSING_PROOF = "missing_actor_proof"
    INVALID_PROOF = "invalid_actor_proof"
    AMBIGUOUS_PROOF = "ambiguous_actor_proof"
    ACTOR_BINDING_MISMATCH = "actor_binding_mismatch"
    AUTHORITY_DENIED = "authority_denied"
    AUTHORITY_CREDENTIAL_FAILURE = "authority_credential_failure"
    AUTHORITY_UNAVAILABLE = "authority_unavailable"
    AUTHORITY_TIMEOUT = "authority_timeout"
    AUTHORITY_INVALID_RESPONSE = "authority_invalid_response"
    AUTHORITY_EXPIRED = "authority_expired"
    AUTHORITY_STALE = "authority_stale"
    INVALID_DEADLINE = "invalid_deadline"
    DEADLINE_EXCEEDED = "deadline_exceeded"
    GATEWAY_TIMEOUT = "gateway_timeout"
    INTERNAL_VERIFICATION_FAILURE = "internal_verification_failure"


_FAILURE_MESSAGES = {
    VerificationFailure.INVALID_REQUESTED_CONTEXT: "Requested actor context is invalid.",
    VerificationFailure.MISSING_PROOF: "Actor delegation proof is missing.",
    VerificationFailure.INVALID_PROOF: "Actor delegation proof is invalid.",
    VerificationFailure.AMBIGUOUS_PROOF: "Actor delegation proof is ambiguous.",
    VerificationFailure.ACTOR_BINDING_MISMATCH: (
        "Authorized actor does not match the requested actor."
    ),
    VerificationFailure.AUTHORITY_DENIED: "Tenant denied the requested actor scope.",
    VerificationFailure.AUTHORITY_CREDENTIAL_FAILURE: "Tenant rejected the service credential.",
    VerificationFailure.AUTHORITY_UNAVAILABLE: "Tenant authorization is unavailable.",
    VerificationFailure.AUTHORITY_TIMEOUT: "Tenant authorization timed out.",
    VerificationFailure.AUTHORITY_INVALID_RESPONSE: "Tenant authorization response is invalid.",
    VerificationFailure.AUTHORITY_EXPIRED: "Tenant authorization has expired.",
    VerificationFailure.AUTHORITY_STALE: "Tenant authorization result is stale.",
    VerificationFailure.INVALID_DEADLINE: "Local verification deadline is invalid.",
    VerificationFailure.DEADLINE_EXCEEDED: "Local verification deadline was exceeded.",
    VerificationFailure.GATEWAY_TIMEOUT: "Tenant authorization operation timed out.",
    VerificationFailure.INTERNAL_VERIFICATION_FAILURE: "Actor verification could not be completed.",
}


class ActorContextVerificationError(Exception):
    """Typed, secret-safe component failure without upstream details."""

    def __init__(self, kind: VerificationFailure) -> None:
        self.kind = kind
        super().__init__(_FAILURE_MESSAGES[kind])

    def __repr__(self) -> str:
        return f"ActorContextVerificationError({self.kind.value})"


@dataclass(frozen=True, slots=True)
class RequestedActorContext:
    """Canonical snapshot of untrusted request claims; it is not authorization."""

    request_id: str
    actor_user_id: str
    tenant_id: str
    course_id: str
    scope: str
    action: str

    def __post_init__(self) -> None:
        if type(self.request_id) is not str or not self.request_id.strip():
            raise ActorContextValueError("request_id must be a non-empty string.")
        try:
            actor_id = normalize_object_id(self.actor_user_id)
            tenant_id = normalize_object_id(self.tenant_id)
            course_id = normalize_object_id(self.course_id)
        except ValueError:
            raise ActorContextValueError(
                "Actor, tenant, or course identifier is invalid."
            ) from None
        if type(self.scope) is not str or self.scope != "course_only":
            raise ActorContextValueError("scope must be course_only.")
        if type(self.action) is not str or self.action != "chat:ask":
            raise ActorContextValueError("action must be chat:ask.")
        object.__setattr__(self, "actor_user_id", actor_id)
        object.__setattr__(self, "tenant_id", tenant_id)
        object.__setattr__(self, "course_id", course_id)


@dataclass(frozen=True, slots=True, repr=False)
class DelegationTransportContext:
    """Explicit per-request proof transport, separate from requested claims."""

    reference: OpaqueActorDelegation

    def __post_init__(self) -> None:
        if not isinstance(self.reference, OpaqueActorDelegation):
            raise ActorContextValueError("A valid actor delegation reference is required.")

    def __repr__(self) -> str:
        return "DelegationTransportContext(reference=<redacted>)"


@dataclass(frozen=True, slots=True)
class ActorVerificationPolicy:
    """Explicit local freshness limits; these are not production authorization SLAs."""

    max_checked_at_age: float
    max_future_clock_skew: float

    def __post_init__(self) -> None:
        for name in ("max_checked_at_age", "max_future_clock_skew"):
            value = getattr(self, name)
            if type(value) not in (int, float) or not math.isfinite(value) or value < 0:
                raise ActorContextValueError(f"{name} must be finite and non-negative.")


@dataclass(frozen=True, slots=True)
class DelegatedVerifiedActorContext:
    """Immutable, request-local component result; not a cryptographic capability."""

    request_id: str
    actor_user_id: str
    tenant_id: str
    course_id: str
    scope: str
    action: str
    audience: str
    checked_at: datetime
    expires_at: datetime
