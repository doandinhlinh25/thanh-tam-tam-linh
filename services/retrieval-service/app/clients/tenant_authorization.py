"""Isolated Tenant actor-authorization HTTP component."""

from __future__ import annotations

import asyncio
import json
import math
import re
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from enum import Enum
from typing import Protocol
from urllib.parse import urlsplit

import httpx

from app.core.actor_delegation import (
    OpaqueActorDelegation,
    ServiceBearerCredential,
    normalize_object_id,
)

PATH = "/internal/authorization/actor-delegation"
AUDIENCE = "retrieval"
DENIALS = frozenset(
    {
        "ACTOR_DELEGATION_INVALID",
        "ACTOR_SESSION_INVALID",
        "ACTOR_DELEGATION_SCOPE_MISMATCH",
        "COURSE_ACCESS_DENIED",
    }
)
SERVICE_AUTH = frozenset({"SERVICE_CREDENTIAL_INVALID"})
UNAVAILABLE = frozenset(
    {
        "ACTOR_DELEGATION_UNAVAILABLE",
        "AUTH_SERVICE_CREDENTIAL_INVALID",
        "AUTH_DEPENDENCY_UNAVAILABLE",
        "AUTH_RESPONSE_INVALID",
    }
)
ENVELOPE_KEYS = {"successful", "data", "error"}
DATA_KEYS = {
    "allowed",
    "actorId",
    "tenantId",
    "courseId",
    "action",
    "audience",
    "expiresAt",
    "checkedAt",
}
ERROR_KEYS = {"errorCode", "errorMessage", "fieldErrors"}


class FailureKind(str, Enum):  # noqa: UP042 - preserve str-subclass compatibility.
    LOCAL_INVALID_INPUT = "local_invalid_input"
    SERVICE_AUTH_REJECTED = "service_auth_rejected"
    ACTOR_DENIED = "actor_denied"
    DEPENDENCY_UNAVAILABLE = "dependency_unavailable"
    UPSTREAM_TIMEOUT = "upstream_timeout"
    UPSTREAM_INVALID_RESPONSE = "upstream_invalid_response"
    AUTHORITY_EXPIRED = "authority_expired"


_MESSAGES = {
    FailureKind.LOCAL_INVALID_INPUT: "Tenant authorization input is invalid.",
    FailureKind.SERVICE_AUTH_REJECTED: "Tenant rejected the Retrieval service credential.",
    FailureKind.ACTOR_DENIED: "Tenant denied the requested actor scope.",
    FailureKind.DEPENDENCY_UNAVAILABLE: "Tenant authorization is unavailable.",
    FailureKind.UPSTREAM_TIMEOUT: "Tenant authorization timed out.",
    FailureKind.UPSTREAM_INVALID_RESPONSE: "Tenant returned an invalid authorization response.",
    FailureKind.AUTHORITY_EXPIRED: "Tenant returned an expired authorization result.",
}


class TenantAuthorizationError(Exception):
    """Sanitized component failure; never includes upstream data."""

    def __init__(self, kind: FailureKind) -> None:
        self.kind = kind
        super().__init__(_MESSAGES[kind])


def _finite_number(name: str, value: object, allow_zero: bool = False) -> None:
    if (
        type(value) not in (int, float)
        or not math.isfinite(value)
        or value < 0
        or (not allow_zero and value == 0)
    ):
        raise ValueError(
            f"{name} must be a finite {'non-negative' if allow_zero else 'positive'} number."
        )


def _origin(value: object) -> str:
    if (
        type(value) is not str
        or not value
        or value != value.strip()
        or not value.isascii()
        or any(c.isspace() for c in value)
        or "\\" in value
        or "\r" in value
        or "\n" in value
    ):
        raise ValueError("Tenant base URL must be a fixed HTTP(S) origin.")
    try:
        u = urlsplit(value)
        _ = u.port
    except ValueError:
        raise ValueError("Tenant base URL must be a fixed HTTP(S) origin.") from None
    try:
        parsed_url = httpx.URL(value)
    except httpx.InvalidURL:
        raise ValueError("Tenant base URL must be a fixed HTTP(S) origin.") from None
    if (
        not parsed_url.is_absolute_url
        or not parsed_url.host
        or u.scheme.lower() not in {"http", "https"}
        or not u.hostname
        or u.username is not None
        or u.password is not None
        or u.path not in {"", "/"}
        or u.query
        or u.fragment
    ):
        raise ValueError("Tenant base URL must be a fixed HTTP(S) origin.")
    return value.rstrip("/")


@dataclass(frozen=True, slots=True)
class TenantAuthorizationScope:
    tenant_id: str
    course_id: str
    action: str = "chat:ask"

    def __post_init__(self) -> None:
        try:
            tenant = normalize_object_id(self.tenant_id)
            course = normalize_object_id(self.course_id)
        except ValueError:
            raise TenantAuthorizationError(FailureKind.LOCAL_INVALID_INPUT) from None
        if type(self.action) is not str or self.action != "chat:ask":
            raise TenantAuthorizationError(FailureKind.LOCAL_INVALID_INPUT)
        object.__setattr__(self, "tenant_id", tenant)
        object.__setattr__(self, "course_id", course)


@dataclass(frozen=True, slots=True)
class TenantAuthorizationConfig:
    """Explicit values only; these component limits are not production SLAs."""

    base_url: str
    service_credential: ServiceBearerCredential
    connect_timeout: float
    read_timeout: float
    write_timeout: float
    pool_timeout: float
    total_timeout: float
    max_response_bytes: int
    max_connections: int
    max_keepalive_connections: int
    max_checked_at_age: float
    max_future_clock_skew: float

    def __post_init__(self) -> None:
        object.__setattr__(self, "base_url", _origin(self.base_url))
        if not isinstance(self.service_credential, ServiceBearerCredential):
            raise ValueError("A dedicated Tenant service credential is required.")
        for name in (
            "connect_timeout",
            "read_timeout",
            "write_timeout",
            "pool_timeout",
            "total_timeout",
        ):
            _finite_number(name, getattr(self, name))
        _finite_number("max_checked_at_age", self.max_checked_at_age, True)
        _finite_number("max_future_clock_skew", self.max_future_clock_skew, True)
        if type(self.max_response_bytes) is not int or not 1 <= self.max_response_bytes <= 16384:
            raise ValueError(
                "max_response_bytes must be between 1 and the 16384-byte component cap."
            )
        if type(self.max_connections) is not int or self.max_connections <= 0:
            raise ValueError("max_connections must be a positive integer.")
        if (
            type(self.max_keepalive_connections) is not int
            or not 0 <= self.max_keepalive_connections <= self.max_connections
        ):
            raise ValueError(
                "max_keepalive_connections is outside the configured connection limit."
            )

    @property
    def endpoint_url(self) -> str:
        return self.base_url + PATH


@dataclass(frozen=True, slots=True)
class TenantAuthorizationResult:
    """Authority result, not yet bound to a requested actor id."""

    actor_id: str
    tenant_id: str
    course_id: str
    action: str
    audience: str
    expires_at: datetime
    checked_at: datetime


class TenantAuthorizationGateway(Protocol):
    async def authorize(
        self,
        scope: TenantAuthorizationScope,
        delegation_reference: OpaqueActorDelegation,
        *,
        deadline: float | None = None,
    ) -> TenantAuthorizationResult: ...


def _timestamp(value: object) -> datetime:
    pattern = re.compile(
        r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})", re.ASCII
    )
    if type(value) is not str or not value.isascii() or pattern.fullmatch(value) is None:
        raise ValueError("Invalid RFC3339 timestamp.")
    try:
        dt = datetime.fromisoformat(value[:-1] + "+00:00" if value.endswith("Z") else value)
    except ValueError:
        raise ValueError("Invalid RFC3339 timestamp.") from None
    if dt.tzinfo is None or dt.utcoffset() is None:
        raise ValueError("Timestamp must include timezone.")
    return dt.astimezone(UTC)


class _DuplicateKey(ValueError):
    pass


class TenantAuthorizationHttpClient:
    """Bounded adapter. It neither owns nor closes the injected AsyncClient."""

    def __init__(
        self,
        config: TenantAuthorizationConfig,
        *,
        client: httpx.AsyncClient,
        utc_now: Callable[[], datetime] | None = None,
        monotonic: Callable[[], float] = time.monotonic,
    ) -> None:
        if not isinstance(client, httpx.AsyncClient) or client.is_closed:
            raise ValueError("An open HTTPX AsyncClient is required.")
        if getattr(client, "trust_env", None) is not False:
            raise ValueError("Injected clients must disable environment proxy settings.")
        if any(client.event_hooks.values()):
            raise ValueError("Injected clients must not have event hooks.")
        self.config = config
        self._client = client
        self._now = utc_now or (lambda: datetime.now(UTC))
        self._monotonic = monotonic

    async def authorize(
        self,
        scope: TenantAuthorizationScope,
        delegation_reference: OpaqueActorDelegation,
        *,
        deadline: float | None = None,
    ) -> TenantAuthorizationResult:
        if not isinstance(scope, TenantAuthorizationScope) or not isinstance(
            delegation_reference, OpaqueActorDelegation
        ):
            raise TenantAuthorizationError(FailureKind.LOCAL_INVALID_INPUT)
        budget = self._budget(deadline)
        body = json.dumps(
            {"tenantId": scope.tenant_id, "courseId": scope.course_id, "action": scope.action},
            ensure_ascii=True,
            separators=(",", ":"),
        ).encode("ascii")
        req = httpx.Request(
            "POST",
            self.config.endpoint_url,
            content=body,
            headers=[
                ("Authorization", "Bearer " + self.config.service_credential.reveal_for_header()),
                ("X-Actor-Delegation", delegation_reference.reveal_for_header()),
                ("Content-Type", "application/json"),
                ("Accept", "application/json"),
                ("Accept-Encoding", "identity"),
            ],
            extensions={
                "timeout": httpx.Timeout(
                    connect=self.config.connect_timeout,
                    read=self.config.read_timeout,
                    write=self.config.write_timeout,
                    pool=self.config.pool_timeout,
                ).as_dict()
            },
        )
        response = None
        try:
            async with asyncio.timeout(budget):
                response = await self._client.send(
                    req, stream=True, auth=None, follow_redirects=False
                )
                return await self._response(response, scope)
        except asyncio.CancelledError:
            raise
        except TimeoutError:
            raise TenantAuthorizationError(FailureKind.UPSTREAM_TIMEOUT) from None
        except httpx.PoolTimeout:
            raise TenantAuthorizationError(FailureKind.DEPENDENCY_UNAVAILABLE) from None
        except httpx.TimeoutException:
            raise TenantAuthorizationError(FailureKind.UPSTREAM_TIMEOUT) from None
        except httpx.TransportError:
            raise TenantAuthorizationError(FailureKind.DEPENDENCY_UNAVAILABLE) from None
        finally:
            if response is not None:
                try:
                    await response.aclose()
                except asyncio.CancelledError:
                    raise
                except Exception:
                    pass

    def _budget(self, deadline: float | None) -> float:
        if deadline is None:
            return self.config.total_timeout
        if type(deadline) not in (int, float) or not math.isfinite(deadline):
            raise TenantAuthorizationError(FailureKind.LOCAL_INVALID_INPUT)
        remaining = deadline - self._monotonic()
        if remaining <= 0:
            raise TenantAuthorizationError(FailureKind.UPSTREAM_TIMEOUT)
        return min(remaining, self.config.total_timeout)

    async def _response(
        self, response: httpx.Response, scope: TenantAuthorizationScope
    ) -> TenantAuthorizationResult:
        status = response.status_code
        if status in {200, 401, 403, 503}:
            self._validate_headers(response)
            payload = self._json(await self._read(response))
            if status == 200:
                return self._success(payload, scope)
            self._failure(status, payload)
        if status in {408, 504}:
            raise TenantAuthorizationError(FailureKind.UPSTREAM_TIMEOUT)
        if status == 429 or status >= 500:
            raise TenantAuthorizationError(FailureKind.DEPENDENCY_UNAVAILABLE)
        raise TenantAuthorizationError(FailureKind.UPSTREAM_INVALID_RESPONSE)

    def _validate_headers(self, response: httpx.Response) -> None:
        types = response.headers.get_list("content-type")
        if len(types) != 1:
            raise TenantAuthorizationError(FailureKind.UPSTREAM_INVALID_RESPONSE)
        parts = [p.strip() for p in types[0].split(";")]
        valid = parts[0].lower() == "application/json"
        if len(parts) == 2:
            k, sep, v = parts[1].partition("=")
            valid = valid and bool(
                sep and k.strip().lower() == "charset" and v.strip().strip('"').lower() == "utf-8"
            )
        if len(parts) > 2 or not valid:
            raise TenantAuthorizationError(FailureKind.UPSTREAM_INVALID_RESPONSE)
        enc = response.headers.get_list("content-encoding")
        if len(enc) > 1 or (enc and enc[0].strip().lower() != "identity"):
            raise TenantAuthorizationError(FailureKind.UPSTREAM_INVALID_RESPONSE)

    async def _read(self, response: httpx.Response) -> bytes:
        cap = self.config.max_response_bytes
        lens = response.headers.get_list("content-length")
        declared = None
        if lens:
            if len(lens) != 1:
                raise TenantAuthorizationError(FailureKind.UPSTREAM_INVALID_RESPONSE)
            raw = lens[0].strip(" \t")
            if not raw or len(raw) > 20 or not raw.isascii() or not raw.isdecimal():
                raise TenantAuthorizationError(FailureKind.UPSTREAM_INVALID_RESPONSE)
            declared = int(raw)
            if declared > cap:
                raise TenantAuthorizationError(FailureKind.UPSTREAM_INVALID_RESPONSE)
        body = bytearray()
        try:
            async for part in response.aiter_raw():
                if len(body) + len(part) > cap:
                    raise TenantAuthorizationError(FailureKind.UPSTREAM_INVALID_RESPONSE)
                body.extend(part)
        except TenantAuthorizationError:
            raise
        except (httpx.DecodingError, httpx.StreamError):
            raise TenantAuthorizationError(FailureKind.UPSTREAM_INVALID_RESPONSE) from None
        if declared is not None and len(body) != declared:
            raise TenantAuthorizationError(FailureKind.UPSTREAM_INVALID_RESPONSE)
        return bytes(body)

    @staticmethod
    def _json(raw: bytes) -> object:
        def pairs(items):
            result = {}
            for key, val in items:
                if key in result:
                    raise _DuplicateKey()
                result[key] = val
            return result

        def constant(_value):
            raise ValueError()

        try:
            return json.loads(
                raw.decode("utf-8", "strict"), object_pairs_hook=pairs, parse_constant=constant
            )
        except (
            UnicodeDecodeError,
            json.JSONDecodeError,
            _DuplicateKey,
            ValueError,
            RecursionError,
        ):
            raise TenantAuthorizationError(FailureKind.UPSTREAM_INVALID_RESPONSE) from None

    def _success(self, value: object, scope: TenantAuthorizationScope) -> TenantAuthorizationResult:
        if not isinstance(value, dict) or set(value) != ENVELOPE_KEYS:
            raise TenantAuthorizationError(FailureKind.UPSTREAM_INVALID_RESPONSE)
        if value["successful"] is not True or value["error"] is not None:
            raise TenantAuthorizationError(FailureKind.UPSTREAM_INVALID_RESPONSE)
        data = value["data"]
        if not isinstance(data, dict) or set(data) != DATA_KEYS or data["allowed"] is not True:
            raise TenantAuthorizationError(FailureKind.UPSTREAM_INVALID_RESPONSE)
        try:
            actor, tenant, course = (
                normalize_object_id(data[k]) for k in ("actorId", "tenantId", "courseId")
            )
            if (
                tenant != scope.tenant_id
                or course != scope.course_id
                or type(data["action"]) is not str
                or data["action"] != "chat:ask"
                or type(data["audience"]) is not str
                or data["audience"] != AUDIENCE
            ):
                raise ValueError()
            expires, checked = _timestamp(data["expiresAt"]), _timestamp(data["checkedAt"])
            now = self._now()
            if not isinstance(now, datetime) or now.tzinfo is None or now.utcoffset() is None:
                raise ValueError()
            now = now.astimezone(UTC)
        except (TypeError, ValueError, OverflowError):
            raise TenantAuthorizationError(FailureKind.UPSTREAM_INVALID_RESPONSE) from None
        if checked >= expires:
            raise TenantAuthorizationError(FailureKind.UPSTREAM_INVALID_RESPONSE)
        if expires <= now:
            raise TenantAuthorizationError(FailureKind.AUTHORITY_EXPIRED)
        age = (now - checked).total_seconds()
        if age > self.config.max_checked_at_age or age < -self.config.max_future_clock_skew:
            raise TenantAuthorizationError(FailureKind.UPSTREAM_INVALID_RESPONSE)
        return TenantAuthorizationResult(
            actor, tenant, course, "chat:ask", AUDIENCE, expires, checked
        )

    def _failure(self, status: int, value: object) -> None:
        code = self._error_code(value)
        kind = (
            FailureKind.SERVICE_AUTH_REJECTED
            if status == 401 and code in SERVICE_AUTH
            else FailureKind.ACTOR_DENIED
            if status == 403 and code in DENIALS
            else FailureKind.DEPENDENCY_UNAVAILABLE
            if status == 503 and code in UNAVAILABLE
            else FailureKind.UPSTREAM_INVALID_RESPONSE
        )
        raise TenantAuthorizationError(kind)

    @staticmethod
    def _error_code(value: object) -> str:
        if not isinstance(value, dict) or set(value) != ENVELOPE_KEYS:
            raise TenantAuthorizationError(FailureKind.UPSTREAM_INVALID_RESPONSE)
        if value["successful"] is not False or value["data"] is not None:
            raise TenantAuthorizationError(FailureKind.UPSTREAM_INVALID_RESPONSE)
        err = value["error"]
        if not isinstance(err, dict) or set(err) != ERROR_KEYS:
            raise TenantAuthorizationError(FailureKind.UPSTREAM_INVALID_RESPONSE)
        if (
            type(err["errorCode"]) is not str
            or not err["errorCode"]
            or type(err["errorMessage"]) is not str
            or not err["errorMessage"]
            or not isinstance(err["fieldErrors"], dict)
            or any(type(k) is not str or type(v) is not str for k, v in err["fieldErrors"].items())
        ):
            raise TenantAuthorizationError(FailureKind.UPSTREAM_INVALID_RESPONSE)
        return err["errorCode"]
