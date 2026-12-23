"""Bounded, cookie-free Document exact-source verifier with fresh actor proof."""

import asyncio
import hashlib
import json
import re
import time
from collections.abc import Sequence

import httpx

from app.domain.value_objects.tenant_context import TenantContext
from app.integrations.auth_actor_delegation.context import DelegationIssueContext
from app.integrations.auth_actor_delegation.errors import ActorDelegationException
from app.integrations.auth_actor_delegation.lifecycle import run_with_delegation
from app.integrations.final_authority import ExposedSourceRef
from app.services.errors import FinalAuthorityUnavailableError


def _unique_fields(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate verification response field")
        result[key] = value
    return result


class DocumentFinalAuthorityVerifier:
    """Own one HTTP client; never cache allow decisions or forward browser proof."""

    PATH = "/internal/v1/documents/verify-sources"
    MAX_RESPONSE_BYTES = 32 * 1024

    def __init__(
        self, *, base_url, service_token, auth_client, timeout=5.0, client=None
    ):
        self._base_url = base_url.rstrip("/")
        self._token = service_token
        self._auth = auth_client
        self._timeout = timeout
        self._client = client or httpx.AsyncClient(
            timeout=timeout,
            follow_redirects=False,
            trust_env=False,
            limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
        )

    async def close(self):
        await self._client.aclose()

    async def verify_current_sources(
        self,
        *,
        context: TenantContext,
        delegation_context: DelegationIssueContext,
        sources: Sequence[ExposedSourceRef],
        deadline: float,
    ) -> bool:
        """Fresh issue/use/revoke is bounded by the caller's remaining deadline."""
        try:
            return await self._verify(context, delegation_context, sources, deadline)
        except asyncio.CancelledError:
            raise
        except ActorDelegationException as exc:
            if exc.error_code in {
                "SESSION_INVALID",
                "COURSE_ACCESS_DENIED",
                "CSRF_INVALID",
            }:
                return False
            raise FinalAuthorityUnavailableError() from None
        except Exception:  # noqa: BLE001 - sanitize every dependency/protocol failure at this boundary.
            raise FinalAuthorityUnavailableError() from None

    async def _verify(self, context, delegation_context, sources, deadline):
        if (
            context.tenant_id != delegation_context.tenant_id
            or context.course_id != delegation_context.course_id
            or context.user_id != delegation_context.actor_user_id
            or (
                context.request_id is not None
                and context.request_id != delegation_context.request_id
            )
            or not 1 <= len(sources) <= 8
        ):
            raise ValueError("Invalid final source context")
        wire_sources = []
        ids = set()
        for source in sources:
            if (
                not source.document_id
                or len(source.document_id) > 128
                or not source.chunk_id
                or len(source.chunk_id) > 256
                or not source.index_version
                or len(source.index_version) > 256
                or type(source.document_version) is not int
                or not 1 <= source.document_version <= 2**31 - 1
                or type(source.page_from) is not int
                or type(source.page_to) is not int
                or not 1 <= source.page_from <= source.page_to <= 2**31 - 1
                or not re.fullmatch(r"[a-f0-9]{64}", source.text_sha256)
            ):
                raise ValueError("Incomplete source identity")
            identity = {
                "schema_version": "evidence-id-v1",
                "request_id": delegation_context.request_id,
                "tenant_id": context.tenant_id,
                "course_id": context.course_id,
                "document_id": source.document_id,
                "document_version": source.document_version,
                "chunk_id": source.chunk_id,
                "page_from": source.page_from,
                "page_to": source.page_to,
                "index_version": source.index_version,
            }
            canonical = json.dumps(
                identity, sort_keys=True, separators=(",", ":"), ensure_ascii=False
            )
            expected_id = "ev1_" + hashlib.sha256(canonical.encode("utf-8")).hexdigest()
            if source.evidence_id != expected_id or source.evidence_id in ids:
                raise ValueError("Unbound evidence identity")
            ids.add(source.evidence_id)
            wire_sources.append(
                {
                    "documentId": source.document_id,
                    "documentVersion": source.document_version,
                    "evidenceId": source.evidence_id,
                    "chunkId": source.chunk_id,
                    "pageFrom": source.page_from,
                    "pageTo": source.page_to,
                    "indexVersion": source.index_version,
                    "textSha256": source.text_sha256,
                }
            )
        body = {
            "requestId": delegation_context.request_id,
            "tenantId": context.tenant_id,
            "courseId": context.course_id,
            "actorUserId": context.user_id,
            "action": "chat:ask",
            "sources": wire_sources,
        }

        async def check(reference):
            async with self._client.stream(
                "POST",
                self._base_url + self.PATH,
                headers={
                    "Authorization": "Bearer " + self._token,
                    "X-Actor-Delegation": reference.value,
                },
                json=body,
            ) as response:
                raw = bytearray()
                async for chunk in response.aiter_bytes():
                    raw.extend(chunk)
                    if len(raw) > self.MAX_RESPONSE_BYTES:
                        raise ValueError("Oversized verification response")
                payload = json.loads(raw, object_pairs_hook=_unique_fields)
                if response.status_code == 403:
                    if (
                        not isinstance(payload, dict)
                        or payload.get("successful") is not False
                        or payload.get("data") is not None
                        or not isinstance(payload.get("error"), dict)
                        or payload["error"].get("errorCode") != "SOURCE_ACCESS_DENIED"
                    ):
                        raise ValueError("Invalid denial")
                    return False
                if response.status_code != 200 or not isinstance(payload, dict):
                    raise ValueError("Verification dependency failure")
                expected = {**body, "allowed": True}
                if (
                    set(payload) != {"successful", "data", "error"}
                    or payload["successful"] is not True
                    or payload["error"] is not None
                    or json.dumps(payload["data"], sort_keys=True)
                    != json.dumps(expected, sort_keys=True)
                    or type(payload["data"].get("allowed")) is not bool
                ):
                    raise ValueError("Verification response binding mismatch")
                return True

        # A fresh proof rechecks the session after inference; the retrieval proof
        # was already revoked. Bound the whole exchange, not merely socket reads.
        remaining = min(self._timeout, deadline - time.monotonic())
        if remaining <= 0:
            raise TimeoutError()
        verification_deadline = asyncio.get_running_loop().time() + remaining
        # Reserve part of the same hard budget for revoking a known proof even
        # when Document stalls. Failed issue with no returned reference is left
        # to Auth's existing short TTL; it is never used downstream.
        operation_deadline = verification_deadline - min(1.0, remaining * 0.25)
        async with asyncio.timeout_at(verification_deadline):
            return await run_with_delegation(
                delegation_context,
                self._auth,
                check,
                deadline=verification_deadline,
                operation_deadline=operation_deadline,
            )
