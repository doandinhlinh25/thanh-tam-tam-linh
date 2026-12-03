"""Proof-aware Tenant actor verification, intentionally not wired into application runtime."""

from __future__ import annotations

import asyncio
import math
import time
from collections.abc import Callable
from datetime import UTC, datetime

from app.clients.tenant_authorization import (
    FailureKind,
    TenantAuthorizationError,
    TenantAuthorizationGateway,
    TenantAuthorizationResult,
    TenantAuthorizationScope,
)
from app.core.actor_delegation import OpaqueActorDelegation, normalize_object_id
from app.core.delegated_actor_context import (
    ActorContextVerificationError,
    ActorVerificationPolicy,
    DelegatedVerifiedActorContext,
    DelegationTransportContext,
    RequestedActorContext,
    VerificationFailure,
)


class TenantActorContextVerifier:
    """Validate explicit claims and proof against an injected Tenant gateway."""

    def __init__(
        self,
        gateway: TenantAuthorizationGateway,
        *,
        policy: ActorVerificationPolicy,
        utc_now: Callable[[], datetime] | None = None,
        monotonic: Callable[[], float] = time.monotonic,
    ) -> None:
        if gateway is None or not callable(getattr(gateway, "authorize", None)):
            raise ValueError("A TenantAuthorizationGateway is required.")
        if not isinstance(policy, ActorVerificationPolicy):
            raise ValueError("An explicit ActorVerificationPolicy is required.")
        self._gateway = gateway
        self._policy = policy
        self._utc_now = utc_now or (lambda: datetime.now(UTC))
        self._monotonic = monotonic

    @property
    def is_available(self) -> bool:
        return True

    async def verify(
        self,
        requested: RequestedActorContext,
        transport: DelegationTransportContext,
        *,
        deadline: float | None = None,
    ) -> DelegatedVerifiedActorContext:
        request = self._snapshot_requested(requested)
        if not isinstance(transport, DelegationTransportContext):
            raise ActorContextVerificationError(VerificationFailure.INVALID_PROOF)
        reference = transport.reference
        if not isinstance(reference, OpaqueActorDelegation):
            raise ActorContextVerificationError(VerificationFailure.INVALID_PROOF)

        self._ensure_deadline(deadline)
        scope = TenantAuthorizationScope(
            tenant_id=request.tenant_id,
            course_id=request.course_id,
            action=request.action,
        )
        try:
            authority = await self._authorize(scope, reference, deadline)
        except asyncio.CancelledError:
            raise
        except ActorContextVerificationError:
            raise
        except TenantAuthorizationError as exc:
            raise ActorContextVerificationError(self._map_gateway_failure(exc.kind)) from None
        except TimeoutError:
            raise ActorContextVerificationError(VerificationFailure.GATEWAY_TIMEOUT) from None
        except Exception:
            raise ActorContextVerificationError(
                VerificationFailure.INTERNAL_VERIFICATION_FAILURE
            ) from None

        self._ensure_deadline(deadline)
        canonical = self._validate_authority(authority, request)
        now = self._current_utc()
        if canonical.expires_at <= now:
            raise ActorContextVerificationError(VerificationFailure.AUTHORITY_EXPIRED)
        if canonical.checked_at >= canonical.expires_at:
            raise ActorContextVerificationError(VerificationFailure.AUTHORITY_INVALID_RESPONSE)
        age = (now - canonical.checked_at).total_seconds()
        if age > self._policy.max_checked_at_age:
            raise ActorContextVerificationError(VerificationFailure.AUTHORITY_STALE)
        if age < -self._policy.max_future_clock_skew:
            raise ActorContextVerificationError(VerificationFailure.AUTHORITY_INVALID_RESPONSE)

        if canonical.actor_id != request.actor_user_id:
            raise ActorContextVerificationError(VerificationFailure.ACTOR_BINDING_MISMATCH)
        self._ensure_deadline(deadline)
        return DelegatedVerifiedActorContext(
            request_id=request.request_id,
            actor_user_id=canonical.actor_id,
            tenant_id=canonical.tenant_id,
            course_id=canonical.course_id,
            scope=request.scope,
            action=canonical.action,
            audience=canonical.audience,
            checked_at=canonical.checked_at,
            expires_at=canonical.expires_at,
        )

    async def _authorize(
        self,
        scope: TenantAuthorizationScope,
        reference: OpaqueActorDelegation,
        deadline: float | None,
    ) -> TenantAuthorizationResult:
        if deadline is None:
            return await self._gateway.authorize(scope, reference, deadline=None)
        remaining = self._remaining(deadline)
        if remaining is None:
            raise ActorContextVerificationError(VerificationFailure.INVALID_DEADLINE)
        timeout_scope = asyncio.timeout(remaining)
        try:
            async with timeout_scope:
                return await self._gateway.authorize(
                    scope,
                    reference,
                    deadline=deadline,
                )
        except TimeoutError:
            if timeout_scope.expired():
                raise ActorContextVerificationError(VerificationFailure.DEADLINE_EXCEEDED) from None
            raise

    def _snapshot_requested(self, requested: object) -> RequestedActorContext:
        if not isinstance(requested, RequestedActorContext):
            raise ActorContextVerificationError(VerificationFailure.INVALID_REQUESTED_CONTEXT)
        try:
            return RequestedActorContext(
                request_id=requested.request_id,
                actor_user_id=requested.actor_user_id,
                tenant_id=requested.tenant_id,
                course_id=requested.course_id,
                scope=requested.scope,
                action=requested.action,
            )
        except (TypeError, ValueError):
            raise ActorContextVerificationError(
                VerificationFailure.INVALID_REQUESTED_CONTEXT
            ) from None

    def _remaining(self, deadline: float | None) -> float | None:
        if deadline is None:
            return None
        if type(deadline) not in (int, float) or not math.isfinite(deadline):
            raise ActorContextVerificationError(VerificationFailure.INVALID_DEADLINE)
        try:
            now = self._monotonic()
        except Exception:
            raise ActorContextVerificationError(VerificationFailure.INVALID_DEADLINE) from None
        if type(now) not in (int, float) or not math.isfinite(now):
            raise ActorContextVerificationError(VerificationFailure.INVALID_DEADLINE)
        remaining = deadline - now
        if remaining <= 0:
            raise ActorContextVerificationError(VerificationFailure.DEADLINE_EXCEEDED)
        return remaining

    def _ensure_deadline(self, deadline: float | None) -> None:
        self._remaining(deadline)

    def _current_utc(self) -> datetime:
        try:
            now = self._utc_now()
            if not isinstance(now, datetime) or now.tzinfo is None or now.utcoffset() is None:
                raise ValueError()
            return now.astimezone(UTC)
        except Exception:
            raise ActorContextVerificationError(
                VerificationFailure.AUTHORITY_INVALID_RESPONSE
            ) from None

    @staticmethod
    def _validate_authority(
        authority: object, requested: RequestedActorContext
    ) -> TenantAuthorizationResult:
        if not isinstance(authority, TenantAuthorizationResult):
            raise ActorContextVerificationError(VerificationFailure.AUTHORITY_INVALID_RESPONSE)
        try:
            actor = normalize_object_id(authority.actor_id)
            tenant = normalize_object_id(authority.tenant_id)
            course = normalize_object_id(authority.course_id)
            if (
                type(authority.action) is not str
                or authority.action != "chat:ask"
                or type(authority.audience) is not str
                or authority.audience != "retrieval"
            ):
                raise ValueError()
            expires = TenantActorContextVerifier._aware_utc(authority.expires_at)
            checked = TenantActorContextVerifier._aware_utc(authority.checked_at)
        except (TypeError, ValueError, OverflowError):
            raise ActorContextVerificationError(
                VerificationFailure.AUTHORITY_INVALID_RESPONSE
            ) from None
        if tenant != requested.tenant_id or course != requested.course_id:
            raise ActorContextVerificationError(VerificationFailure.AUTHORITY_INVALID_RESPONSE)
        return TenantAuthorizationResult(
            actor_id=actor,
            tenant_id=tenant,
            course_id=course,
            action="chat:ask",
            audience="retrieval",
            expires_at=expires,
            checked_at=checked,
        )

    @staticmethod
    def _aware_utc(value: object) -> datetime:
        try:
            if not isinstance(value, datetime) or value.tzinfo is None or value.utcoffset() is None:
                raise ValueError()
            return value.astimezone(UTC)
        except Exception:
            raise ValueError("Authority timestamp must be timezone-aware.") from None

    @staticmethod
    def _map_gateway_failure(kind: FailureKind) -> VerificationFailure:
        return {
            FailureKind.LOCAL_INVALID_INPUT: VerificationFailure.INVALID_REQUESTED_CONTEXT,
            FailureKind.SERVICE_AUTH_REJECTED: VerificationFailure.AUTHORITY_CREDENTIAL_FAILURE,
            FailureKind.ACTOR_DENIED: VerificationFailure.AUTHORITY_DENIED,
            FailureKind.DEPENDENCY_UNAVAILABLE: VerificationFailure.AUTHORITY_UNAVAILABLE,
            FailureKind.UPSTREAM_TIMEOUT: VerificationFailure.AUTHORITY_TIMEOUT,
            FailureKind.UPSTREAM_INVALID_RESPONSE: VerificationFailure.AUTHORITY_INVALID_RESPONSE,
            FailureKind.AUTHORITY_EXPIRED: VerificationFailure.AUTHORITY_EXPIRED,
        }[kind]
