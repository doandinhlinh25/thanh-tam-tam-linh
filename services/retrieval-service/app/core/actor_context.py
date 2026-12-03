from dataclasses import dataclass
from typing import Protocol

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

    async def verify(self, claims: ActorContextClaims) -> VerifiedActorContext: ...


class UnavailableActorContextVerifier:
    @property
    def is_available(self) -> bool:
        return False

    async def verify(self, claims: ActorContextClaims) -> VerifiedActorContext:
        raise ActorVerificationUnavailableError()
