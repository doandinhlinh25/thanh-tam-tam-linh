import asyncio
import time
from datetime import UTC, datetime

import httpx
from pydantic import BaseModel, ConfigDict, ValidationError

from app.clients.document_httpx_factory import create_document_httpx_client
from app.core.config import Settings, get_settings
from app.core.delegated_actor_context import (
    DelegatedVerifiedActorContext,
    DelegationTransportContext,
)
from app.core.errors import (
    AccessDeniedError,
    IndexVersionMismatchError,
    RetrievalUnavailableError,
    ServiceError,
    UpstreamInvalidResponseError,
    UpstreamTimeoutError,
)
from app.observability.metrics import RetrievalMetrics

from .document_provider import DocumentIndex
from .document_schemas import (
    DocumentCandidateResult,
    DocumentProviderFailureEnvelope,
    DocumentSearchData,
    DocumentSearchInput,
    DocumentSearchRequest,
    DocumentSearchResult,
    DocumentSearchSuccessEnvelope,
)


class _IndexStatus(BaseModel):
    """Strict wire profile returned by Document."""

    model_config = ConfigDict(strict=True, extra="forbid")
    indexVersion: str
    embeddingModelVersion: str
    dimension: int
    aclBeforeTopK: bool
    ready: bool


_INDEX_STATUS_PATH = "/internal/v1/documents/index-status"
_DOCUMENT_SEARCH_PATH = "/internal/v1/documents/vector-search"


class DocumentHttpClient:
    """HTTPX adapter for the Document vector-search provider API."""

    def __init__(
        self,
        settings: Settings | None = None,
        *,
        client: httpx.AsyncClient | None = None,
        transport: httpx.AsyncBaseTransport | None = None,
        metrics: RetrievalMetrics | None = None,
        expected_index: DocumentIndex | None = None,
    ) -> None:
        resolved_settings = settings or get_settings()
        if (
            not resolved_settings.document_base_url
            or not resolved_settings.retrieval_to_document_token
        ):
            raise RetrievalUnavailableError()
        if client is not None and transport is not None:
            raise ValueError("provide either an HTTPX client or transport, not both")

        self._expected_index = expected_index
        self._metrics = metrics
        self._settings = resolved_settings
        self._token = resolved_settings.retrieval_to_document_token
        self._timeout = httpx.Timeout(
            connect=resolved_settings.document_connect_timeout_seconds,
            read=resolved_settings.document_read_timeout_seconds,
            write=resolved_settings.document_write_timeout_seconds,
            pool=resolved_settings.document_pool_timeout_seconds,
        )
        self._owns_client = client is None
        if client is not None:
            self._client = client
        else:
            self._client = create_document_httpx_client(resolved_settings, transport=transport)

    async def index_status(self) -> DocumentIndex:
        """Fetch a fresh bounded snapshot without forwarding any actor context."""
        headers = {
            "Authorization": f"Bearer {self._token.get_secret_value()}",
            "Accept-Encoding": "identity",
        }
        async with asyncio.timeout(self._settings.document_total_timeout_seconds):
            async with self._client.stream(
                "GET",
                _INDEX_STATUS_PATH,
                headers=headers,
                timeout=self._timeout,
                follow_redirects=False,
            ) as response:
                if response.status_code != httpx.codes.OK or (
                    response.headers.get("content-type", "").partition(";")[0].strip().lower()
                    != "application/json"
                ):
                    raise RetrievalUnavailableError()
                self._validate_identity_encoding(response)
                profile = _IndexStatus.model_validate_json(
                    await self._read_bounded_response(response)
                )
                return DocumentIndex(
                    profile.indexVersion,
                    profile.embeddingModelVersion,
                    profile.dimension,
                    profile.aclBeforeTopK,
                    profile.ready,
                )

    async def search(
        self,
        request: DocumentSearchInput,
        actor_context: DelegatedVerifiedActorContext,
        transport: DelegationTransportContext,
        *,
        deadline: float,
    ) -> DocumentSearchResult:
        started = time.perf_counter()
        outcome = "success"
        error_code: str | None = None
        try:
            return await self._search(request, actor_context, transport, deadline)
        except ServiceError as exc:
            error_code = exc.error_code
            if exc.status_code == 504:
                outcome = "timeout"
            elif exc.status_code == 403:
                outcome = "denied"
            elif exc.status_code == 503:
                outcome = "unavailable"
            else:
                outcome = "failure"
            raise
        except asyncio.CancelledError:
            outcome = "failure"
            error_code = "INTERNAL_ERROR"
            raise
        except Exception:
            outcome = "failure"
            error_code = "INTERNAL_ERROR"
            raise
        finally:
            if self._metrics is not None:
                self._metrics.observe_upstream(
                    "document", outcome, time.perf_counter() - started, error_code
                )

    async def _search(
        self,
        request: DocumentSearchInput,
        actor_context: DelegatedVerifiedActorContext,
        transport: DelegationTransportContext,
        deadline: float,
    ) -> DocumentSearchResult:
        if self._expected_index is not None:
            version = self._expected_index.index_version
            if request.expected_index_version not in (None, version):
                raise IndexVersionMismatchError()
            request = request.model_copy(update={"expected_index_version": version})
        provider_request = self._build_request(request, actor_context)
        payload = provider_request.model_dump(mode="json", by_alias=True, exclude_none=True)
        headers = {
            "Authorization": f"Bearer {self._token.get_secret_value()}",
            "Content-Type": "application/json",
            "Accept": "application/json",
            "Accept-Encoding": "identity",
            "X-Actor-Delegation": transport.reference.reveal_for_header(),
        }

        try:
            remaining = deadline - time.monotonic()
            budget = min(
                remaining,
                self._settings.document_total_timeout_seconds,
                self._settings.retrieval_document_phase_timeout_seconds,
            )
            if budget <= 0:
                raise UpstreamTimeoutError()
            async with asyncio.timeout(budget):
                async with self._client.stream(
                    "POST",
                    _DOCUMENT_SEARCH_PATH,
                    json=payload,
                    headers=headers,
                    timeout=self._timeout,
                    follow_redirects=False,
                ) as response:
                    if response.status_code in {408, 504}:
                        raise UpstreamTimeoutError()
                    if response.status_code in {429, 503}:
                        raise RetrievalUnavailableError()
                    if response.status_code not in {200, 403, 409}:
                        raise UpstreamInvalidResponseError()
                    self._validate_identity_encoding(response)
                    response_body = await self._read_bounded_response(response)
                    return self._parse_response(
                        response.status_code,
                        response.headers.get("content-type"),
                        response_body,
                        request,
                        actor_context,
                    )
        except RetrievalUnavailableError:
            raise
        except (httpx.PoolTimeout,):
            raise RetrievalUnavailableError() from None
        except (httpx.TimeoutException, TimeoutError):
            raise UpstreamTimeoutError() from None
        except httpx.DecodingError:
            raise UpstreamInvalidResponseError() from None
        except httpx.TransportError:
            raise RetrievalUnavailableError() from None

    def _build_request(
        self,
        request: DocumentSearchInput,
        actor_context: DelegatedVerifiedActorContext,
    ) -> DocumentSearchRequest:
        if not isinstance(actor_context, DelegatedVerifiedActorContext):
            raise AccessDeniedError()
        actor_values = (
            actor_context.tenant_id,
            actor_context.course_id,
            actor_context.actor_user_id,
            actor_context.action,
        )
        expires_at = actor_context.expires_at
        if (
            actor_context.request_id != request.request_id
            or actor_context.action != "chat:ask"
            or actor_context.audience != "retrieval"
            or actor_context.scope != "course_only"
            or not isinstance(expires_at, datetime)
            or expires_at.tzinfo is None
            or expires_at.utcoffset() is None
            or expires_at <= datetime.now(UTC)
            or any(not isinstance(value, str) or not value.strip() for value in actor_values)
        ):
            raise AccessDeniedError()

        try:
            return DocumentSearchRequest.model_validate(
                {
                    "requestId": request.request_id,
                    "scope": "course_only",
                    "tenantId": actor_context.tenant_id,
                    "courseId": actor_context.course_id,
                    "actorUserId": actor_context.actor_user_id,
                    "action": actor_context.action,
                    "query": request.query,
                    "candidateK": request.candidate_k,
                    "expectedIndexVersion": request.expected_index_version,
                }
            )
        except ValidationError:
            raise AccessDeniedError() from None

    @staticmethod
    def _validate_identity_encoding(response: httpx.Response) -> None:
        encodings = response.headers.get_list("content-encoding")
        if not encodings:
            return
        if len(encodings) != 1 or encodings[0].strip().lower() != "identity":
            raise UpstreamInvalidResponseError()

    async def _read_bounded_response(self, response: httpx.Response) -> bytes:
        limit = self._settings.document_max_response_bytes
        content_lengths = response.headers.get_list("content-length")
        if content_lengths:
            if len(content_lengths) != 1:
                raise UpstreamInvalidResponseError()
            raw_length = content_lengths[0].strip(" \t")
            if not raw_length or not raw_length.isascii() or not raw_length.isdecimal():
                raise UpstreamInvalidResponseError()
            try:
                declared_length = int(raw_length)
            except ValueError:
                raise UpstreamInvalidResponseError() from None
            if declared_length > limit:
                raise UpstreamInvalidResponseError()

        body = bytearray()
        async for chunk in response.aiter_raw():
            if len(body) + len(chunk) > limit:
                raise UpstreamInvalidResponseError()
            body.extend(chunk)
        return bytes(body)

    def _parse_response(
        self,
        status_code: int,
        content_type: str | None,
        response_body: bytes,
        request: DocumentSearchInput,
        actor_context: DelegatedVerifiedActorContext,
    ) -> DocumentSearchResult:
        if not self._is_json_content_type(content_type):
            raise UpstreamInvalidResponseError()
        if status_code != 200:
            self._raise_for_provider_status(status_code, response_body)

        try:
            envelope = DocumentSearchSuccessEnvelope.model_validate_json(response_body)
        except (ValidationError, ValueError):
            raise UpstreamInvalidResponseError() from None

        data = envelope.data
        if data.request_id != request.request_id:
            raise UpstreamInvalidResponseError()
        if (
            request.expected_index_version is not None
            and data.index_version != request.expected_index_version
        ):
            raise UpstreamInvalidResponseError()
        if (
            self._expected_index is not None
            and data.embedding_model_version != self._expected_index.model_version
        ):
            raise UpstreamInvalidResponseError()
        if len(data.candidates) > request.candidate_k:
            raise UpstreamInvalidResponseError()

        for candidate in data.candidates:
            if (
                candidate.tenant_id != actor_context.tenant_id
                or candidate.course_id != actor_context.course_id
            ):
                raise UpstreamInvalidResponseError()

        return self._normalize_result(data)

    @staticmethod
    def _is_json_content_type(content_type: str | None) -> bool:
        if content_type is None:
            return False
        media_type = content_type.partition(";")[0].strip().lower()
        return media_type == "application/json" or (
            media_type.startswith("application/") and media_type.endswith("+json")
        )

    def _raise_for_provider_status(self, status_code: int, response_body: bytes) -> None:
        if status_code in {403, 409}:
            try:
                failure = DocumentProviderFailureEnvelope.model_validate_json(response_body)
            except (ValidationError, ValueError):
                raise UpstreamInvalidResponseError() from None
            if status_code == 403 and failure.error.error_code == "ACCESS_DENIED":
                raise AccessDeniedError()
            if status_code == 409 and failure.error.error_code == "INDEX_VERSION_MISMATCH":
                raise IndexVersionMismatchError()
            raise UpstreamInvalidResponseError()
        if status_code in {408, 504}:
            raise UpstreamTimeoutError()
        if status_code in {429, 503}:
            raise RetrievalUnavailableError()
        raise UpstreamInvalidResponseError()

    @staticmethod
    def _normalize_result(data: DocumentSearchData) -> DocumentSearchResult:
        candidates = tuple(
            DocumentCandidateResult(
                tenant_id=candidate.tenant_id,
                course_id=candidate.course_id,
                chunk_id=candidate.chunk_id,
                document_id=candidate.document_id,
                document_version=candidate.document_version,
                document_name=candidate.document_name,
                page_from=candidate.page_from,
                page_to=candidate.page_to,
                text=candidate.text,
                retrieval_score=candidate.retrieval_score,
                rank=candidate.rank,
            )
            for candidate in data.candidates
        )
        return DocumentSearchResult(
            request_id=data.request_id,
            index_version=data.index_version,
            embedding_model_version=data.embedding_model_version,
            candidates=candidates,
        )

    async def aclose(self) -> None:
        if self._owns_client and not self._client.is_closed:
            await self._client.aclose()

    async def __aenter__(self) -> "DocumentHttpClient":
        return self

    async def __aexit__(self, exc_type: object, exc_value: object, traceback: object) -> None:
        await self.aclose()
