"""Strict opaque delegation and ObjectId values."""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from pydantic import SecretStr

_OBJECT_ID = re.compile(r"[A-Fa-f0-9]{24}", re.ASCII)
_TOKEN68 = re.compile(r"[A-Za-z0-9._~+/-]+=*", re.ASCII)
_REFERENCE = re.compile(r"ad1_[A-Za-z0-9_-]{43}", re.ASCII)


class ActorDelegationValueError(ValueError):
    """Invalid value at the actor-delegation boundary."""


def normalize_object_id(value: object) -> str:
    if type(value) is not str or not value.isascii() or _OBJECT_ID.fullmatch(value) is None:
        raise ActorDelegationValueError("ObjectId must be 24 ASCII hexadecimal characters.")
    return value.lower()


@dataclass(frozen=True, slots=True, repr=False)
class OpaqueActorDelegation:
    _secret: SecretStr = field(repr=False)

    def __init__(self, value: object) -> None:
        if type(value) is not str or not value.isascii() or _REFERENCE.fullmatch(value) is None:
            raise ActorDelegationValueError("Actor delegation reference has invalid syntax.")
        object.__setattr__(self, "_secret", SecretStr(value))

    def reveal_for_header(self) -> str:
        return self._secret.get_secret_value()

    def __str__(self) -> str:
        return "<redacted>"

    def __repr__(self) -> str:
        return "OpaqueActorDelegation(<redacted>)"


@dataclass(frozen=True, slots=True, repr=False)
class ServiceBearerCredential:
    _secret: SecretStr = field(repr=False)

    def __init__(self, value: object) -> None:
        if (
            type(value) is not str
            or len(value) < 32
            or not value.isascii()
            or _TOKEN68.fullmatch(value) is None
        ):
            raise ActorDelegationValueError(
                "Service credential must be a token68 value of at least 32 ASCII characters."
            )
        object.__setattr__(self, "_secret", SecretStr(value))

    def reveal_for_header(self) -> str:
        return self._secret.get_secret_value()

    def __str__(self) -> str:
        return "<redacted>"

    def __repr__(self) -> str:
        return "ServiceBearerCredential(<redacted>)"
