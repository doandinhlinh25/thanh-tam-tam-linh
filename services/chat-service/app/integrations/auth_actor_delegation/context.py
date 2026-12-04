"""Ephemeral browser proof inputs and opaque actor delegation references."""

from dataclasses import dataclass, field


@dataclass(frozen=True)
class DelegationIssueContext:
    tenant_id: str
    course_id: str
    actor_user_id: str
    request_id: str
    session_cookie: str = field(repr=False)
    csrf_token: str = field(repr=False)

    def __repr__(self) -> str:
        return (
            f"DelegationIssueContext(tenant_id={self.tenant_id!r}, course_id={self.course_id!r}, "
            f"actor_user_id={self.actor_user_id!r}, request_id={self.request_id!r}, redacted=True)"
        )


@dataclass(frozen=True)
class OpaqueActorDelegation:
    value: str = field(repr=False)

    def __repr__(self) -> str:
        return "OpaqueActorDelegation(<redacted>)"
