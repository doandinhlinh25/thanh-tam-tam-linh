import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from time import perf_counter

import httpx
from fastapi import FastAPI

from app.api.routes.health import router as health_router
from app.api.routes.observability import router as observability_router
from app.api.routes.retrieval import router as retrieval_router
from app.clients.document_client import DocumentHttpClient
from app.clients.document_provider import DocumentProvider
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
from app.retrieval.service import RetrievalService


def create_app(
    actor_context_verifier: ActorContextVerifier | None = None,
    document_provider: DocumentProvider | None = None,
) -> FastAPI:
    resolved_settings = get_settings()
    metrics = RetrievalMetrics()
    tracing = create_tracing_runtime(resolved_settings)
    initial_verifier = actor_context_verifier or UnavailableActorContextVerifier()
    initial_service = (
        RetrievalService(document_provider, metrics) if document_provider is not None else None
    )

    @asynccontextmanager
    async def lifespan(_application: FastAPI) -> AsyncIterator[None]:
        tenant_client: httpx.AsyncClient | None = None
        document_client: DocumentHttpClient | None = None
        configured_here = actor_context_verifier is None and document_provider is None
        startup_started_at = perf_counter()
        log_lifecycle_event(
            "application_startup_started",
            outcome="started",
            telemetry_mode="otlp" if tracing.enabled else "disabled",
        )
        try:
            complete_configuration = all(
                (
                    resolved_settings.chat_to_retrieval_service_token,
                    resolved_settings.tenant_base_url,
                    resolved_settings.retrieval_to_tenant_token,
                    resolved_settings.document_base_url,
                    resolved_settings.retrieval_to_document_token,
                )
            )
            if configured_here and complete_configuration:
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
                tenant_gateway = TenantAuthorizationHttpClient(tenant_config, client=tenant_client)
                verifier = TenantActorContextVerifier(
                    tenant_gateway,
                    policy=ActorVerificationPolicy(
                        max_checked_at_age=resolved_settings.tenant_max_checked_at_age_seconds,
                        max_future_clock_skew=resolved_settings.tenant_max_future_clock_skew_seconds,
                    ),
                )
                document_client = DocumentHttpClient(resolved_settings, metrics=metrics)
                _application.state.actor_context_verifier = verifier
                _application.state.retrieval_service = RetrievalService(document_client, metrics)
                _application.state.runtime_configured = True
            else:
                _application.state.runtime_configured = (
                    actor_context_verifier is not None and document_provider is not None
                )
            startup_duration_ms = max(0.0, (perf_counter() - startup_started_at) * 1_000)
            log_lifecycle_event(
                "application_startup_completed",
                duration_ms=startup_duration_ms,
                outcome="completed",
                telemetry_mode="otlp" if tracing.enabled else "disabled",
            )
        except asyncio.CancelledError:
            log_lifecycle_event(
                "application_startup_failed",
                level=logging.WARNING,
                duration_ms=max(0.0, (perf_counter() - startup_started_at) * 1_000),
                outcome="cancelled",
                telemetry_mode="otlp" if tracing.enabled else "disabled",
                reason_code="lifespan_startup_cancelled",
                cleanup_status=CleanupStatus.UNKNOWN.value,
            )
            if document_client is not None:
                await document_client.aclose()
            if tenant_client is not None:
                await tenant_client.aclose()
            raise
        except Exception:
            log_lifecycle_event(
                "application_startup_failed",
                level=logging.ERROR,
                duration_ms=max(0.0, (perf_counter() - startup_started_at) * 1_000),
                outcome="failed",
                telemetry_mode="otlp" if tracing.enabled else "disabled",
                reason_code="lifespan_startup_failed",
                cleanup_status=CleanupStatus.INCOMPLETE.value,
            )
            if document_client is not None:
                try:
                    await document_client.aclose()
                except Exception:
                    pass
            if tenant_client is not None:
                try:
                    await tenant_client.aclose()
                except Exception:
                    pass
            raise

        shutdown_cancelled = False
        lifespan_exit_failed = False
        try:
            yield
        except asyncio.CancelledError:
            shutdown_cancelled = True
            raise
        except Exception:
            lifespan_exit_failed = True
            raise
        finally:
            shutdown_started_at = perf_counter()
            log_lifecycle_event(
                "application_shutdown_started",
                outcome="started",
                telemetry_mode="otlp" if tracing.enabled else "disabled",
            )
            try:
                if document_client is not None:
                    await document_client.aclose()
                if tenant_client is not None:
                    await tenant_client.aclose()
                telemetry_outcome = await tracing.shutdown()
            except asyncio.CancelledError:
                log_lifecycle_event(
                    "application_shutdown_cancelled",
                    level=logging.WARNING,
                    duration_ms=max(0.0, (perf_counter() - shutdown_started_at) * 1_000),
                    outcome="cancelled",
                    telemetry_mode="otlp" if tracing.enabled else "disabled",
                    reason_code="cleanup_cancelled",
                    cleanup_status=CleanupStatus.UNKNOWN.value,
                )
                raise
            except Exception:
                log_lifecycle_event(
                    "application_shutdown_failed",
                    level=logging.ERROR,
                    duration_ms=max(0.0, (perf_counter() - shutdown_started_at) * 1_000),
                    outcome="failed",
                    telemetry_mode="otlp" if tracing.enabled else "disabled",
                    reason_code="lifespan_cleanup_failed",
                    cleanup_status=CleanupStatus.INCOMPLETE.value,
                )
                raise

            cleanup_status = telemetry_outcome.cleanup_status
            if shutdown_cancelled:
                log_lifecycle_event(
                    "application_shutdown_cancelled",
                    level=logging.WARNING,
                    duration_ms=max(0.0, (perf_counter() - shutdown_started_at) * 1_000),
                    outcome="cancelled",
                    telemetry_mode=telemetry_outcome.mode,
                    cleanup_status=cleanup_status.value,
                )
            elif lifespan_exit_failed:
                log_lifecycle_event(
                    "application_shutdown_failed",
                    level=logging.ERROR,
                    duration_ms=max(0.0, (perf_counter() - shutdown_started_at) * 1_000),
                    outcome="failed",
                    telemetry_mode=telemetry_outcome.mode,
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


app = create_app()
