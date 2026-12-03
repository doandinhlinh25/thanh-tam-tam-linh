"""Pure extraction of one opaque delegation reference from raw ASGI header pairs."""

from __future__ import annotations

from app.core.actor_delegation import ActorDelegationValueError, OpaqueActorDelegation
from app.core.delegated_actor_context import ActorContextVerificationError, VerificationFailure

_ACTOR_DELEGATION_HEADER = b"x-actor-delegation"


def extract_actor_delegation(raw_headers: object) -> OpaqueActorDelegation:
    """Require exactly one ASCII proof header from a finite ASGI list/tuple of byte pairs."""
    if type(raw_headers) not in (list, tuple):
        raise ActorContextVerificationError(VerificationFailure.INVALID_PROOF)

    values: list[bytes] = []
    for pair in raw_headers:
        if type(pair) is not tuple or len(pair) != 2:
            raise ActorContextVerificationError(VerificationFailure.INVALID_PROOF)
        name, value = pair
        if type(name) is not bytes or type(value) is not bytes or not name:
            raise ActorContextVerificationError(VerificationFailure.INVALID_PROOF)
        try:
            name.decode("ascii", "strict")
        except UnicodeDecodeError:
            raise ActorContextVerificationError(VerificationFailure.INVALID_PROOF) from None
        if name.lower() == _ACTOR_DELEGATION_HEADER:
            values.append(value)

    if not values:
        raise ActorContextVerificationError(VerificationFailure.MISSING_PROOF)
    if len(values) != 1:
        raise ActorContextVerificationError(VerificationFailure.AMBIGUOUS_PROOF)
    try:
        reference = values[0].decode("ascii", "strict")
        return OpaqueActorDelegation(reference)
    except (UnicodeDecodeError, ActorDelegationValueError):
        raise ActorContextVerificationError(VerificationFailure.INVALID_PROOF) from None
