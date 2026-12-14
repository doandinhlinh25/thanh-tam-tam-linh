"""Bounded HTTPX client for Auth issue and revoke operations."""

import asyncio
import json as jsonlib
import re
from datetime import datetime
from typing import Any

import httpx

from app.integrations.auth_actor_delegation.context import (
    DelegationIssueContext,
    OpaqueActorDelegation,
)
from app.integrations.auth_actor_delegation.errors import (
    ActorDelegationException,
    ActorDelegationInvalidResponseException,
    ActorDelegationTimeoutException,
    mapped_auth_error,
)
from app.integrations.auth_actor_delegation.lifecycle import owned_bounded_revoke
from app.integrations.auth_actor_delegation.schemas import (
    IssueRequest,
    IssueSuccess,
    RevokeSuccess,
)


class AuthActorDelegationClient:
    MAX_BODY = 16 * 1024
    REFERENCE_PATTERN = re.compile(r"^ad1_[A-Za-z0-9_-]{43}$")

    def __init__(
        self, base_url: str, service_token: str, client: httpx.AsyncClient | None = None
    ):
        self.base_url = base_url.rstrip("/")
        self._token = service_token
        self._client = client

    async def _get_client(self) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            self._client = httpx.AsyncClient(
                base_url=self.base_url,
                timeout=httpx.Timeout(3.0, connect=2.0, write=2.0, pool=1.0),
                limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
                follow_redirects=False,
                trust_env=False,
            )
        return self._client

    async def _request(
        self, method: str, path: str, *, headers: dict[str, str], body: dict[str, Any]
    ) -> Any:
        try:
            client = await self._get_client()
            async with (
                asyncio.timeout(5.0),
                client.stream(method, path, headers=headers, json=body) as response,
            ):
                body = bytearray()
                async for chunk in response.aiter_bytes():
                    body.extend(chunk)
                    if len(body) > self.MAX_BODY:
                        raise ActorDelegationInvalidResponseException(
                            "Auth returned an invalid response."
                        )
                try:
                    payload = jsonlib.loads(body)
                except (ValueError, TypeError):
                    raise ActorDelegationInvalidResponseException(
                        "Auth returned an invalid response."
                    ) from None
                if response.status_code not in (200, 201):
                    error = payload.get("error") if isinstance(payload, dict) else None
                    code = error.get("errorCode") if isinstance(error, dict) else ""
                    raise mapped_auth_error(response.status_code, code)
                return payload
        except asyncio.CancelledError:
            raise
        except ActorDelegationException:
            raise
        except TimeoutError:
            raise ActorDelegationTimeoutException(
                "Auth delegation timed out."
            ) from None
        except httpx.TimeoutException:
            raise ActorDelegationTimeoutException(
                "Auth delegation timed out."
            ) from None
        except httpx.HTTPError:
            raise ActorDelegationException("Auth delegation is unavailable.") from None

    async def issue(
        self, context: DelegationIssueContext
    ) -> tuple[OpaqueActorDelegation, datetime]:
        request = IssueRequest(
            tenantId=context.tenant_id, courseId=context.course_id, action="chat:ask"
        )
        payload = await self._request(
            "POST",
            "/internal/actor-delegations",
            headers={
                "Authorization": f"Bearer {self._token}",
                "Cookie": context.session_cookie,
                "X-CSRF-Token": context.csrf_token,
                "Content-Type": "application/json",
            },
            body=request.model_dump(),
        )
        try:
            result = IssueSuccess.model_validate_json(jsonlib.dumps(payload))
            ref = result.validate_binding(request, context.actor_user_id)
        except (ValueError, TypeError):
            data = payload.get("data") if isinstance(payload, dict) else None
            candidate = data.get("actorDelegation") if isinstance(data, dict) else None
            if isinstance(candidate, str) and self.REFERENCE_PATTERN.fullmatch(
                candidate
            ):
                try:
                    cleanup_cancellation = await owned_bounded_revoke(
                        self, OpaqueActorDelegation(candidate)
                    )
                    if cleanup_cancellation is not None:
                        raise cleanup_cancellation
                except asyncio.CancelledError:
                    raise
                except Exception:  # noqa: BLE001 - map cleanup failure to the same sanitized primary error.
                    raise ActorDelegationInvalidResponseException(
                        "Auth returned an invalid response."
                    ) from None
            raise ActorDelegationInvalidResponseException(
                "Auth returned an invalid response."
            ) from None
        return ref, result.data.expiresAt

    async def revoke(self, reference: OpaqueActorDelegation) -> None:
        payload = await self._request(
            "POST",
            "/internal/actor-delegations/revoke",
            headers={
                "Authorization": f"Bearer {self._token}",
                "X-Actor-Delegation": reference.value,
                "Content-Type": "application/json",
            },
            body={},
        )
        try:
            RevokeSuccess.model_validate_json(jsonlib.dumps(payload))
        except (ValueError, TypeError):
            raise ActorDelegationInvalidResponseException(
                "Auth returned an invalid response."
            ) from None

    async def close(self) -> None:
        if self._client is not None and not self._client.is_closed:
            await self._client.aclose()
