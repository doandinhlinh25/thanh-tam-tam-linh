from dataclasses import dataclass
from typing import Protocol

from .delegated_actor_context import (
    ActorContextVerificationError,
    DelegatedVerifiedActorContext,
    DelegationTransportContext,
    RequestedActorContext,
    VerificationFailure,
)
from .errors import ActorVerificationUnavailableError


@dataclass(frozen=True, slots=True)
class ActorContextClaims:
    tenant_id: str
    course_id: str
    actor_user_id: str
    action: str


@dataclass(frozen=True, slots=True)
class VerifiedActorContext:
    tenant_id: str
    course_id: str
    actor_user_id: str
    action: str


class ActorContextVerifier(Protocol):
    @property
    def is_available(self) -> bool: ...

    async def verify(
        self,
        requested: RequestedActorContext,
        transport: DelegationTransportContext,
        *,
        deadline: float,
    ) -> DelegatedVerifiedActorContext: ...


class UnavailableActorContextVerifier:
    @property
    def is_available(self) -> bool:
        return False

    async def verify(
        self,
        requested: RequestedActorContext,
        transport: DelegationTransportContext | None = None,
        *,
        deadline: float | None = None,
    ) -> DelegatedVerifiedActorContext:
        raise ActorVerificationUnavailableError()


class MissingProofActorContextVerifier:
    """Fail closed when the proof-aware verifier is not configured."""

    @property
    def is_available(self) -> bool:
        return False

    async def verify(
        self,
        requested: RequestedActorContext,
        transport: DelegationTransportContext | None = None,
        *,
        deadline: float | None = None,
    ) -> DelegatedVerifiedActorContext:
        raise ActorContextVerificationError(VerificationFailure.MISSING_PROOF)
