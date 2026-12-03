import asyncio
import logging
import math
from dataclasses import dataclass
from enum import StrEnum
from time import perf_counter
from typing import Any, Literal

from opentelemetry.context import Context
from opentelemetry.propagators.textmap import Getter
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor, SimpleSpanProcessor, SpanExporter
from opentelemetry.trace import NoOpTracerProvider, Tracer
from opentelemetry.trace.propagation.tracecontext import TraceContextTextMapPropagator

from app.core.config import Settings
from app.observability.logging import log_lifecycle_event


class OperationOutcome(StrEnum):
    NOT_REQUIRED = "not_required"
    SUCCEEDED = "succeeded"
    RETURNED_UNSUCCESSFUL = "returned_unsuccessful"
    RETURNED = "returned"
    TIMED_OUT = "timed_out"
    FAILED = "failed"


class CleanupStatus(StrEnum):
    NOT_REQUIRED = "not_required"
    COMPLETED = "completed"
    INCOMPLETE = "incomplete"
    UNKNOWN = "unknown"


@dataclass(frozen=True)
class TelemetryShutdownOutcome:
    mode: Literal["disabled", "otlp"]
    force_flush: OperationOutcome
    provider_shutdown: OperationOutcome
    cleanup_status: CleanupStatus


@dataclass
class TracingRuntime:
    tracer: Tracer
    provider: TracerProvider | NoOpTracerProvider
    enabled: bool
    force_flush_timeout_seconds: float = 2.5
    shutdown_timeout_seconds: float = 3.5

    async def _run_cleanup_operation(
        self,
        operation: Literal["force_flush", "provider_shutdown"],
        function: Any,
        *,
        timeout_seconds: float,
        args: tuple[Any, ...] = (),
    ) -> OperationOutcome:
        started_at = perf_counter()
        log_lifecycle_event(
            "telemetry_cleanup_operation_started",
            outcome="started",
            telemetry_mode="otlp",
            operation=operation,
        )
        try:
            result = await asyncio.wait_for(
                asyncio.to_thread(function, *args),
                timeout=timeout_seconds,
            )
        except TimeoutError:
            log_lifecycle_event(
                "telemetry_cleanup_operation_timed_out",
                level=logging.WARNING,
                duration_ms=max(0.0, (perf_counter() - started_at) * 1_000),
                outcome="timed_out",
                telemetry_mode="otlp",
                operation=operation,
                reason_code=f"{operation}_timeout",
                cleanup_status="unknown",
            )
            return OperationOutcome.TIMED_OUT
        except asyncio.CancelledError:
            log_lifecycle_event(
                "telemetry_cleanup_operation_cancelled",
                level=logging.WARNING,
                duration_ms=max(0.0, (perf_counter() - started_at) * 1_000),
                outcome="cancelled",
                telemetry_mode="otlp",
                operation=operation,
                reason_code=f"{operation}_cancelled",
                cleanup_status="unknown",
            )
            raise
        except Exception:
            log_lifecycle_event(
                "telemetry_cleanup_operation_failed",
                level=logging.ERROR,
                duration_ms=max(0.0, (perf_counter() - started_at) * 1_000),
                outcome="failed",
                telemetry_mode="otlp",
                operation=operation,
                reason_code=f"{operation}_failed",
                cleanup_status="incomplete",
            )
            return OperationOutcome.FAILED

        if operation == "force_flush":
            if result is True:
                outcome = OperationOutcome.SUCCEEDED
                event = "telemetry_cleanup_operation_completed"
                level = 20
                reason_code = None
                cleanup_status = "completed"
            else:
                outcome = OperationOutcome.RETURNED_UNSUCCESSFUL
                event = "telemetry_cleanup_operation_failed"
                level = 30
                reason_code = "force_flush_returned_false"
                cleanup_status = "incomplete"
        else:
            outcome = OperationOutcome.RETURNED
            event = "telemetry_cleanup_operation_completed"
            level = 20
            reason_code = None
            cleanup_status = "completed"

        log_lifecycle_event(
            event,
            level=level,
            duration_ms=max(0.0, (perf_counter() - started_at) * 1_000),
            outcome=outcome.value,
            telemetry_mode="otlp",
            operation=operation,
            reason_code=reason_code,
            cleanup_status=cleanup_status,
        )
        return outcome

    async def shutdown(self) -> TelemetryShutdownOutcome:
        if not isinstance(self.provider, TracerProvider):
            outcome = TelemetryShutdownOutcome(
                mode="disabled",
                force_flush=OperationOutcome.NOT_REQUIRED,
                provider_shutdown=OperationOutcome.NOT_REQUIRED,
                cleanup_status=CleanupStatus.NOT_REQUIRED,
            )
            log_lifecycle_event(
                "telemetry_shutdown_started",
                outcome="started",
                telemetry_mode="disabled",
            )
            log_lifecycle_event(
                "telemetry_shutdown_skipped",
                outcome="skipped",
                telemetry_mode="disabled",
                reason_code="noop_provider",
                cleanup_status=CleanupStatus.NOT_REQUIRED.value,
            )
            return outcome

        log_lifecycle_event(
            "telemetry_shutdown_started",
            outcome="started",
            telemetry_mode="otlp",
        )
        shutdown_started_at = perf_counter()
        try:
            force_flush_outcome = await self._run_cleanup_operation(
                "force_flush",
                self.provider.force_flush,
                timeout_seconds=self.force_flush_timeout_seconds,
                args=(math.ceil(self.force_flush_timeout_seconds * 1_000),),
            )
            provider_shutdown_outcome = await self._run_cleanup_operation(
                "provider_shutdown",
                self.provider.shutdown,
                timeout_seconds=self.shutdown_timeout_seconds,
            )
        except asyncio.CancelledError:
            log_lifecycle_event(
                "telemetry_shutdown_cancelled",
                level=logging.WARNING,
                outcome="cancelled",
                telemetry_mode="otlp",
                reason_code="cleanup_cancelled",
                cleanup_status=CleanupStatus.UNKNOWN.value,
            )
            raise

        operation_outcomes = (force_flush_outcome, provider_shutdown_outcome)
        if OperationOutcome.TIMED_OUT in operation_outcomes:
            cleanup_status = CleanupStatus.UNKNOWN
            event = "telemetry_shutdown_timed_out"
            level = 30
            outcome = "timed_out"
            reason_code = "cleanup_timeout"
        elif any(
            status in {OperationOutcome.FAILED, OperationOutcome.RETURNED_UNSUCCESSFUL}
            for status in operation_outcomes
        ):
            cleanup_status = CleanupStatus.INCOMPLETE
            event = "telemetry_shutdown_failed"
            level = 40
            outcome = "failed"
            reason_code = "cleanup_failed"
        else:
            cleanup_status = CleanupStatus.COMPLETED
            event = "telemetry_shutdown_completed"
            level = 20
            outcome = "completed"
            reason_code = None

        log_lifecycle_event(
            event,
            level=level,
            duration_ms=max(0.0, (perf_counter() - shutdown_started_at) * 1_000),
            outcome=outcome,
            telemetry_mode="otlp",
            reason_code=reason_code,
            cleanup_status=cleanup_status.value,
        )
        return TelemetryShutdownOutcome(
            mode="otlp",
            force_flush=force_flush_outcome,
            provider_shutdown=provider_shutdown_outcome,
            cleanup_status=cleanup_status,
        )


class _SingleHeaderGetter(Getter[dict[str, str]]):
    def get(self, carrier: dict[str, str], key: str) -> list[str] | None:
        value = carrier.get(key.lower())
        return [value] if value is not None else None

    def keys(self, carrier: dict[str, str]) -> list[str]:
        return list(carrier)


def create_tracing_runtime(
    settings: Settings,
    *,
    test_exporter: SpanExporter | None = None,
) -> TracingRuntime:
    if test_exporter is not None:
        provider = TracerProvider(
            resource=Resource.create({"service.name": "retrieval-service"}),
        )
        provider.add_span_processor(SimpleSpanProcessor(test_exporter))
        return TracingRuntime(
            provider.get_tracer("retrieval-service"),
            provider,
            True,
            settings.retrieval_telemetry_force_flush_timeout_seconds,
            settings.retrieval_telemetry_shutdown_timeout_seconds,
        )

    endpoint = settings.otel_exporter_otlp_traces_endpoint
    if not endpoint:
        provider = NoOpTracerProvider()
        return TracingRuntime(
            provider.get_tracer("retrieval-service"),
            provider,
            False,
            settings.retrieval_telemetry_force_flush_timeout_seconds,
            settings.retrieval_telemetry_shutdown_timeout_seconds,
        )

    from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter

    exporter = OTLPSpanExporter(endpoint=endpoint, timeout=3.0)
    provider = TracerProvider(
        resource=Resource.create({"service.name": "retrieval-service"}),
    )
    provider.add_span_processor(
        BatchSpanProcessor(
            exporter,
            max_queue_size=1024,
            schedule_delay_millis=5000,
            max_export_batch_size=128,
            export_timeout_millis=3000,
        )
    )
    return TracingRuntime(
        provider.get_tracer("retrieval-service"),
        provider,
        True,
        settings.retrieval_telemetry_force_flush_timeout_seconds,
        settings.retrieval_telemetry_shutdown_timeout_seconds,
    )


def extract_trace_context(headers: list[tuple[bytes, bytes]]) -> Context:
    values = [value for name, value in headers if name.lower() == b"traceparent"]
    if len(values) != 1 or len(values[0]) > 128:
        return Context()
    try:
        value = values[0].decode("ascii")
    except UnicodeDecodeError:
        return Context()
    return TraceContextTextMapPropagator().extract(
        {"traceparent": value}, context=Context(), getter=_SingleHeaderGetter()
    )
