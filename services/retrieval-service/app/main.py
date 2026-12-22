import asyncio
import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from time import perf_counter

from fastapi import FastAPI

from app.api.routes.health import router as health_router
from app.api.routes.observability import router as observability_router
from app.api.routes.retrieval import router as retrieval_router
from app.clients.document_client import DocumentHttpClient
from app.clients.document_provider import (
    DocumentCapability,
    DocumentIndexProbe,
    DocumentProvider,
    expected_document_index,
    index_capability,
)
from app.clients.tenant_authorization import (
    TenantAuthorizationConfig,
    TenantAuthorizationHttpClient,
)
from app.clients.tenant_httpx_factory import create_tenant_httpx_client
from app.core.actor_context import ActorContextVerifier, UnavailableActorContextVerifier
from app.core.actor_delegation import ServiceBearerCredential
from app.core.config import get_settings
from app.core.delegated_actor_context import ActorVerificationPolicy
from app.core.errors import register_error_handlers
from app.core.tenant_actor_verifier import TenantActorContextVerifier
from app.middleware.body_limit import RequestBodyLimitMiddleware
from app.middleware.observability import RequestObservabilityMiddleware
from app.middleware.request_logging import RequestLoggingMiddleware
from app.observability.logging import log_lifecycle_event
from app.observability.metrics import RetrievalMetrics
from app.observability.tracing import (
    CleanupStatus,
    create_tracing_runtime,
)
from app.retrieval.reranker import Reranker, build_reranker
from app.retrieval.service import RetrievalService
from app.retrieval.tuned import build_tuned

CleanupResource = tuple[str, Callable[[], Awaitable[object]]]


async def _attempt_cleanup(
    resources: list[CleanupResource], timeout_seconds: float
) -> tuple[list[tuple[str, BaseException]], asyncio.CancelledError | None, object | None]:
    """Attempt every bounded resource close and return failures without hiding them."""
    deadline = asyncio.get_running_loop().time() + timeout_seconds
    errors: list[tuple[str, BaseException]] = []
    cancellation: asyncio.CancelledError | None = None
    tracing_outcome: object | None = None
    per_resource_budget = timeout_seconds / max(1, len(resources))
    for name, operation in resources:
        remaining = deadline - asyncio.get_running_loop().time()
        if remaining <= 0:
            errors.append((name, TimeoutError("cleanup budget exhausted")))
            continue
        try:
            async with asyncio.timeout(min(remaining, per_resource_budget)):
                result = await operation()
            if name == "tracing runtime":
                tracing_outcome = result
        except asyncio.CancelledError as exc:
            cancellation = cancellation or exc
            errors.append((name, exc))
        except Exception as exc:  # noqa: BLE001 - keep attempting owned cleanup.
            errors.append((name, exc))
    return errors, cancellation, tracing_outcome


def create_app(
    actor_context_verifier: ActorContextVerifier | None = None,
    document_provider: DocumentProvider | None = None,
    *,
    document_capability: DocumentCapability | None = None,
    document_index_probe: DocumentIndexProbe | None = None,
    reranker: Reranker | None = None,
    tuned: Reranker | None = None,
) -> FastAPI:
    """Wire the configured HTTP adapter only with a trusted index capability probe.

    Without an injected ``reranker``, one is built only when the settings enable it;
    the application closes the one it built, never an injected one.
    """
    if document_index_probe is not None:
        if document_capability is not None or document_provider is not None:
            raise ValueError("the index probe requires the owned Document HTTP adapter")
    resolved_settings = get_settings()
    expected_index = expected_document_index(resolved_settings)
    if document_index_probe is not None:
        document_capability = index_capability(document_index_probe, expected_index)
    owned_tuned = build_tuned(resolved_settings, preload=True) if tuned is None else None
    active_tuned = tuned or owned_tuned
    metrics = RetrievalMetrics()
    tracing = create_tracing_runtime(resolved_settings)
    initial_verifier = actor_context_verifier or UnavailableActorContextVerifier()
    owned_reranker = build_reranker(resolved_settings) if reranker is None else None
    active_reranker = reranker or owned_reranker
    initial_service = (
        RetrievalService(document_provider, metrics, active_reranker, active_tuned)
        if document_provider is not None
        else None
    )

    @asynccontextmanager
    async def lifespan(_application: FastAPI) -> AsyncIterator[None]:
        owned: list[CleanupResource] = []
        if owned_tuned is not None:

            async def close_tuned() -> None:
                owned_tuned.close()

            owned.append(("tuned reranker", close_tuned))
        if owned_reranker is not None:

            async def close_reranker() -> None:
                owned_reranker.close()

            owned.append(("reranker", close_reranker))

        def release_resources() -> list[CleanupResource]:
            _application.state.document_client = None
            _application.state.runtime_configured = False
            _application.state.retrieval_service = initial_service
            _application.state.actor_context_verifier = initial_verifier
            return [*reversed(owned), ("tracing runtime", tracing.shutdown)]

        startup_started_at = perf_counter()
        log_lifecycle_event(
            "application_startup_started",
            outcome="started",
            telemetry_mode="otlp" if tracing.enabled else "disabled",
        )
        try:
            tenant_configuration_available = all(
                (
                    resolved_settings.tenant_base_url,
                    resolved_settings.retrieval_to_tenant_token,
                )
            )
            if actor_context_verifier is None and tenant_configuration_available:
                tenant_config = TenantAuthorizationConfig(
                    base_url=resolved_settings.tenant_base_url or "",
                    service_credential=ServiceBearerCredential(
                        resolved_settings.retrieval_to_tenant_token.get_secret_value()
                    ),
                    connect_timeout=resolved_settings.tenant_connect_timeout_seconds,
                    read_timeout=resolved_settings.tenant_read_timeout_seconds,
                    write_timeout=resolved_settings.tenant_write_timeout_seconds,
                    pool_timeout=resolved_settings.tenant_pool_timeout_seconds,
                    total_timeout=resolved_settings.retrieval_tenant_phase_timeout_seconds,
                    max_response_bytes=resolved_settings.tenant_max_response_bytes,
                    max_connections=resolved_settings.tenant_max_connections,
                    max_keepalive_connections=resolved_settings.tenant_max_keepalive_connections,
                    max_checked_at_age=resolved_settings.tenant_max_checked_at_age_seconds,
                    max_future_clock_skew=resolved_settings.tenant_max_future_clock_skew_seconds,
                )
                tenant_client = create_tenant_httpx_client(tenant_config)
                owned.append(("Tenant client", tenant_client.aclose))
                tenant_gateway = TenantAuthorizationHttpClient(tenant_config, client=tenant_client)
                _application.state.actor_context_verifier = TenantActorContextVerifier(
                    tenant_gateway,
                    policy=ActorVerificationPolicy(
                        max_checked_at_age=resolved_settings.tenant_max_checked_at_age_seconds,
                        max_future_clock_skew=resolved_settings.tenant_max_future_clock_skew_seconds,
                    ),
                )
            # Upload readiness cannot prove ACL filtering or index availability.
            # Neither credentials nor a deployment flag can replace the owner probe.
            if (
                document_provider is None
                and document_capability is not None
                and resolved_settings.service_auth_configured
                and resolved_settings.document_base_url
                and resolved_settings.retrieval_to_document_token
                and _application.state.actor_context_verifier.is_available
            ):
                document = DocumentHttpClient(
                    resolved_settings,
                    metrics=metrics,
                    expected_index=expected_index if document_index_probe is not None else None,
                )
                owned.append(("Document client", document.aclose))
                _application.state.document_client = document
                _application.state.retrieval_service = RetrievalService(
                    document, metrics, active_reranker, active_tuned
                )
            _application.state.runtime_configured = (
                _application.state.retrieval_service is not None
                and _application.state.actor_context_verifier.is_available
            )
            startup_duration_ms = max(0.0, (perf_counter() - startup_started_at) * 1_000)
            log_lifecycle_event(
                "application_startup_completed",
                duration_ms=startup_duration_ms,
                outcome="completed",
                telemetry_mode="otlp" if tracing.enabled else "disabled",
            )
        except asyncio.CancelledError as primary:
            log_lifecycle_event(
                "application_startup_failed",
                level=logging.WARNING,
                duration_ms=max(0.0, (perf_counter() - startup_started_at) * 1_000),
                outcome="cancelled",
                telemetry_mode="otlp" if tracing.enabled else "disabled",
                reason_code="lifespan_startup_cancelled",
                cleanup_status=CleanupStatus.UNKNOWN.value,
            )
            errors, _cleanup_cancellation, _outcome = await _attempt_cleanup(
                release_resources(),
                resolved_settings.retrieval_http_graceful_shutdown_seconds
                + resolved_settings.telemetry_cleanup_budget_seconds,
            )
            for resource, error in errors:
                primary.add_note(f"{resource} startup cleanup failed: {type(error).__name__}")
            raise
        except Exception as primary:
            log_lifecycle_event(
                "application_startup_failed",
                level=logging.ERROR,
                duration_ms=max(0.0, (perf_counter() - startup_started_at) * 1_000),
                outcome="failed",
                telemetry_mode="otlp" if tracing.enabled else "disabled",
                reason_code="lifespan_startup_failed",
                cleanup_status=CleanupStatus.INCOMPLETE.value,
            )
            errors, cleanup_cancellation, _outcome = await _attempt_cleanup(
                release_resources(),
                resolved_settings.retrieval_http_graceful_shutdown_seconds
                + resolved_settings.telemetry_cleanup_budget_seconds,
            )
            for resource, error in errors:
                primary.add_note(f"{resource} startup cleanup failed: {type(error).__name__}")
            if cleanup_cancellation is not None:
                primary.add_note("Startup cleanup observed cancellation.")
            raise

        shutdown_cancelled = False
        lifespan_exit_failed = False
        shutdown_primary: BaseException | None = None
        try:
            yield
        except asyncio.CancelledError as exc:
            shutdown_cancelled = True
            shutdown_primary = exc
            raise
        except BaseException as exc:
            lifespan_exit_failed = True
            shutdown_primary = exc
            raise
        finally:
            shutdown_started_at = perf_counter()
            log_lifecycle_event(
                "application_shutdown_started",
                outcome="started",
                telemetry_mode="otlp" if tracing.enabled else "disabled",
            )
            errors, cleanup_cancellation, raw_telemetry_outcome = await _attempt_cleanup(
                release_resources(),
                resolved_settings.retrieval_http_graceful_shutdown_seconds
                + resolved_settings.telemetry_cleanup_budget_seconds,
            )
            if cleanup_cancellation is not None and shutdown_primary is None:
                log_lifecycle_event(
                    "application_shutdown_cancelled",
                    level=logging.WARNING,
                    duration_ms=max(0.0, (perf_counter() - shutdown_started_at) * 1_000),
                    outcome="cancelled",
                    telemetry_mode="otlp" if tracing.enabled else "disabled",
                    reason_code="cleanup_cancelled",
                    cleanup_status=CleanupStatus.UNKNOWN.value,
                )
                cleanup_cancellation.add_note("Cancellation occurred during bounded cleanup.")
                for resource, error in errors:
                    if error is not cleanup_cancellation:
                        cleanup_cancellation.add_note(
                            f"{resource} cleanup also failed: {type(error).__name__}"
                        )
                raise cleanup_cancellation
            if errors:
                log_lifecycle_event(
                    "application_shutdown_failed",
                    level=logging.ERROR,
                    duration_ms=max(0.0, (perf_counter() - shutdown_started_at) * 1_000),
                    outcome="failed",
                    telemetry_mode="otlp" if tracing.enabled else "disabled",
                    reason_code="lifespan_cleanup_failed",
                    cleanup_status=CleanupStatus.INCOMPLETE.value,
                )
                if shutdown_primary is not None:
                    for resource, error in errors:
                        shutdown_primary.add_note(
                            f"{resource} cleanup also failed: {type(error).__name__}"
                        )
                else:
                    first_error = errors[0][1]
                    for resource, error in errors[1:]:
                        first_error.add_note(
                            f"{resource} cleanup also failed: {type(error).__name__}"
                        )
                    raise first_error
            if raw_telemetry_outcome is None:
                telemetry_outcome = None
            else:
                telemetry_outcome = raw_telemetry_outcome

            if shutdown_primary is None and telemetry_outcome is None:
                log_lifecycle_event(
                    "application_shutdown_failed",
                    level=logging.ERROR,
                    duration_ms=max(0.0, (perf_counter() - shutdown_started_at) * 1_000),
                    outcome="failed",
                    telemetry_mode="otlp" if tracing.enabled else "disabled",
                    reason_code="lifespan_cleanup_failed",
                    cleanup_status=CleanupStatus.INCOMPLETE.value,
                )
                raise RuntimeError("Retrieval cleanup completed without tracing outcome")

            cleanup_status = (
                telemetry_outcome.cleanup_status
                if telemetry_outcome is not None
                else CleanupStatus.UNKNOWN
            )
            telemetry_mode = (
                telemetry_outcome.mode
                if telemetry_outcome is not None
                else "otlp"
                if tracing.enabled
                else "disabled"
            )
            if shutdown_cancelled:
                log_lifecycle_event(
                    "application_shutdown_cancelled",
                    level=logging.WARNING,
                    duration_ms=max(0.0, (perf_counter() - shutdown_started_at) * 1_000),
                    outcome="cancelled",
                    telemetry_mode=telemetry_mode,
                    cleanup_status=cleanup_status.value,
                )
            elif lifespan_exit_failed:
                log_lifecycle_event(
                    "application_shutdown_failed",
                    level=logging.ERROR,
                    duration_ms=max(0.0, (perf_counter() - shutdown_started_at) * 1_000),
                    outcome="failed",
                    telemetry_mode=telemetry_mode,
                    reason_code="lifespan_exit_failed",
                    cleanup_status=cleanup_status.value,
                )
            else:
                log_lifecycle_event(
                    "application_shutdown_completed",
                    duration_ms=max(0.0, (perf_counter() - shutdown_started_at) * 1_000),
                    outcome="completed",
                    telemetry_mode=telemetry_outcome.mode,
                    cleanup_status=cleanup_status.value,
                )

    application = FastAPI(
        title=resolved_settings.app_name,
        version="0.1.0",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        lifespan=lifespan,
    )
    application.state.settings = resolved_settings
    application.state.metrics = metrics
    application.state.tracing = tracing
    application.state.actor_context_verifier = initial_verifier
    application.state.retrieval_service = initial_service
    application.state.document_capability = document_capability
    application.state.runtime_configured = (
        actor_context_verifier is not None and document_provider is not None
    )

    application.add_middleware(
        RequestBodyLimitMiddleware,
        max_body_bytes=resolved_settings.retrieval_max_request_body_bytes,
    )
    application.add_middleware(RequestObservabilityMiddleware)
    # Added last so this wrapper observes body-limit and metrics-route responses.
    application.add_middleware(RequestLoggingMiddleware)
    register_error_handlers(application)
    application.include_router(health_router)
    application.include_router(retrieval_router)
    application.include_router(observability_router)
    return application


def create_runtime_app() -> FastAPI:
    """Bind the live probe to the same lifespan and HTTP pool as vector search."""

    async def probe():
        return await application.state.document_client.index_status()

    application = create_app(document_index_probe=probe)
    return application


app = create_runtime_app()
