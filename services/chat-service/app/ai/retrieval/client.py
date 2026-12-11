"""Canonical-only Retrieval ACL with no legacy wire fallback."""

from types import TracebackType
from typing import Any, Self

from app.ai.retrieval.mapper import RetrievalMapper
from app.ai.retrieval.result import RetrievalBatch
from app.ai.retrieval.schemas import SearchRequest
from app.core.config import Settings, get_settings
from app.core.exceptions import ValidationException
from app.integrations.auth_actor_delegation.context import OpaqueActorDelegation
from app.integrations.retrieval_service.http_client import RetrievalServiceHttpClient


class RetrievalClient:
    def __init__(
        self,
        base_url: str | None = None,
        http_client: Any | None = None,
        timeout: float | None = None,
        service_token: str | None = None,
        settings: Settings | None = None,
    ):
        resolved_settings = settings or get_settings()
        configured_url = base_url or getattr(
            resolved_settings, "RETRIEVAL_SERVICE_URL", ""
        )
        self.service_http_client = (
            http_client
            if isinstance(http_client, RetrievalServiceHttpClient)
            else RetrievalServiceHttpClient(
                base_url=configured_url,
                timeout=timeout,
                client=http_client,
                service_token=service_token,
                settings=resolved_settings,
            )
        )

    async def retrieve(
        self,
        request: SearchRequest | dict[str, Any],
        reference: OpaqueActorDelegation,
    ) -> RetrievalBatch:
        payload = self._build_search_payload(request)
        response = await self.service_http_client.post_search(payload, reference)
        batch = RetrievalMapper.to_batch(
            response,
            expected_request_id=payload["request_id"],
            expected_final_k=payload["final_k"],
        )
        return batch

    async def search(
        self,
        request: SearchRequest | dict[str, Any],
        reference: OpaqueActorDelegation,
    ) -> RetrievalBatch:
        return await self.retrieve(request, reference)

    def _build_search_payload(
        self, request: SearchRequest | dict[str, Any]
    ) -> dict[str, Any]:
        if isinstance(request, SearchRequest):
            policy = request.model_copy(
                update={
                    "scope": "course_only",
                    "action": "chat:ask",
                    "candidate_k": 20,
                    "final_k": 8,
                    "pipeline_variant": "A",
                }
            )
        elif isinstance(request, dict):
            try:
                policy = SearchRequest.model_validate(request)
            except (ValueError, TypeError):
                raise ValidationException("Retrieval request is invalid.") from None
        else:
            raise ValidationException("Retrieval request is invalid.")
        return policy.to_payload()

    async def close(self) -> None:
        await self.service_http_client.close()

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
