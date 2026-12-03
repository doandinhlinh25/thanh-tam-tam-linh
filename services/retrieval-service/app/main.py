import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from time import perf_counter

from fastapi import FastAPI

from app.api.routes.health import router as health_router
from app.api.routes.observability import router as observability_router
from app.api.routes.retrieval import router as retrieval_router
from app.core.actor_context import ActorContextVerifier, UnavailableActorContextVerifier
from app.core.config import get_settings
from app.core.errors import register_error_handlers
from app.middleware.body_limit import RequestBodyLimitMiddleware
from app.middleware.observability import RequestObservabilityMiddleware
from app.middleware.request_logging import RequestLoggingMiddleware
from app.observability.logging import log_lifecycle_event
from app.observability.metrics import RetrievalMetrics
from app.observability.tracing import (
    CleanupStatus,
    create_tracing_runtime,
)


def create_app(
    actor_context_verifier: ActorContextVerifier | None = None,
) -> FastAPI:
    resolved_settings = get_settings()
    metrics = RetrievalMetrics()
    tracing = create_tracing_runtime(resolved_settings)

    @asynccontextmanager
    async def lifespan(_application: FastAPI) -> AsyncIterator[None]:
        startup_started_at = perf_counter()
        log_lifecycle_event(
            "application_startup_started",
            outcome="started",
            telemetry_mode="otlp" if tracing.enabled else "disabled",
        )
        try:
            # No external resources are currently initialized during application startup.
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
    application.state.actor_context_verifier = (
        actor_context_verifier or UnavailableActorContextVerifier()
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
