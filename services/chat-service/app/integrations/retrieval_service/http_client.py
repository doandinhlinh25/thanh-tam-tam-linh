"""Bounded, credential-separated transport for canonical Retrieval."""

import asyncio
import json
from types import TracebackType
from typing import Any, Self
from urllib.parse import urlsplit

import httpx
from pydantic import SecretStr

from app.core.config import Settings, get_settings, is_token68
from app.integrations.auth_actor_delegation.context import OpaqueActorDelegation
from app.integrations.retrieval_service.exceptions import (
    RetrievalAccessDeniedException,
    RetrievalClientException,
    RetrievalInvalidResponseException,
    RetrievalRateLimitException,
    RetrievalServiceException,
    RetrievalServiceUnavailableException,
    RetrievalTimeoutException,
)


def _reject_duplicate_json_keys(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    result: dict[str, Any] = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate JSON object key")
        result[key] = value
    return result


class RetrievalServiceHttpClient:
    MAX_BODY = 2 * 1024 * 1024

    def __init__(
        self,
        base_url: str | None = None,
        timeout: float | None = None,
        client: httpx.AsyncClient | None = None,
        service_token: str | None = None,
        settings: Settings | None = None,
    ):
        resolved_settings = settings or get_settings()
        configured = base_url or getattr(resolved_settings, "RETRIEVAL_SERVICE_URL", "")
        parsed = urlsplit(str(configured))
        if (
            parsed.scheme not in {"http", "https"}
            or not parsed.hostname
            or parsed.username
            or parsed.password
            or parsed.query
            or parsed.fragment
        ):
            raise ValueError("RETRIEVAL_SERVICE_URL must be an absolute service URL")
        self.base_url = str(configured).rstrip("/")
        self.timeout = float(
            timeout or getattr(resolved_settings, "RETRIEVAL_TIMEOUT_SECONDS", 15.0)
        )
        configured_token = (
            service_token
            if service_token is not None
            else getattr(resolved_settings, "CHAT_TO_RETRIEVAL_SERVICE_TOKEN", "")
        )
        if isinstance(configured_token, SecretStr):
            configured_token = configured_token.get_secret_value()
        # Only a syntactically valid, adequately sized token reaches the wire.
        # In particular, never format Pydantic's masked SecretStr representation.
        self._token = (
            configured_token
            if isinstance(configured_token, str)
            and len(configured_token) >= 32
            and is_token68(configured_token)
            else ""
        )
        self._client = client

    async def get_client(self) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            self._client = httpx.AsyncClient(
                base_url=self.base_url,
                timeout=httpx.Timeout(self.timeout, connect=2.0, write=2.0, pool=1.0),
                limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
                follow_redirects=False,
                trust_env=False,
            )
        return self._client

    async def post_search(
        self, payload: dict[str, Any], reference: OpaqueActorDelegation
    ) -> dict[str, Any]:
        if not self._token or not reference.value:
            raise RetrievalServiceUnavailableException(
                "Retrieval dependency is unavailable."
            )
        client = await self.get_client()
        headers = {
            "Authorization": f"Bearer {self._token}",
            "X-Actor-Delegation": reference.value,
            "Content-Type": "application/json",
        }
        try:
            async with asyncio.timeout(self.timeout):
                async with client.stream(
                    "POST",
                    "/internal/v1/retrieval/search",
                    headers=headers,
                    json=payload,
                ) as response:
                    body = bytearray()
                    async for chunk in response.aiter_bytes():
                        body.extend(chunk)
                        if len(body) > self.MAX_BODY:
                            raise RetrievalInvalidResponseException(
                                "Retrieval returned an invalid response."
                            )
                    if response.status_code == 200:
                        try:
                            return json.loads(
                                body, object_pairs_hook=_reject_duplicate_json_keys
                            )
                        except (ValueError, TypeError):
                            raise RetrievalInvalidResponseException(
                                "Retrieval returned an invalid response."
                            ) from None
                    if response.status_code == 403:
                        raise RetrievalAccessDeniedException(
                            "Course access was denied."
                        )
                    if response.status_code == 429:
                        raise RetrievalRateLimitException(
                            "Retrieval rate limit exceeded."
                        )
                    if response.status_code in (408, 504):
                        raise RetrievalTimeoutException("Retrieval request timed out.")
                    if response.status_code in (401, 429, 503):
                        raise RetrievalServiceUnavailableException(
                            "Retrieval dependency is unavailable."
                        )
                    if 400 <= response.status_code < 500:
                        raise RetrievalClientException("Retrieval request rejected.")
                    if response.status_code >= 500:
                        raise RetrievalServiceException("Retrieval service error.")
                    raise RetrievalInvalidResponseException(
                        "Retrieval returned an invalid response."
                    )
        except asyncio.CancelledError:
            raise
        except (
            RetrievalInvalidResponseException,
            RetrievalServiceException,
            RetrievalServiceUnavailableException,
            RetrievalTimeoutException,
        ):
            raise
        except (TimeoutError, httpx.TimeoutException):
            raise RetrievalTimeoutException("Retrieval request timed out.") from None
        except httpx.HTTPError:
            raise RetrievalServiceUnavailableException(
                "Retrieval dependency is unavailable."
            ) from None

    async def close(self) -> None:
        if self._client is not None and not self._client.is_closed:
            await self._client.aclose()

    async def aclose(self) -> None:
        await self.close()

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc_val: BaseException | None,
        exc_tb: TracebackType | None,
    ) -> None:
        await self.close()
