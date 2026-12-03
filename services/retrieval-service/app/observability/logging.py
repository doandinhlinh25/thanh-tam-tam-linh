import json
import logging
import math
from datetime import UTC, datetime
from typing import Any

SERVICE_LOGGER_NAME = "retrieval_service"
ALLOWED_EVENT_FIELDS = frozenset(
    {
        "correlation_id",
        "trace_id",
        "route",
        "http_method",
        "http_status",
        "duration_ms",
        "error_code",
        "dependency",
        "outcome",
        "telemetry_mode",
        "operation",
        "reason_code",
        "cleanup_status",
    }
)
LIFECYCLE_EVENTS = frozenset(
    {
        "application_startup_started",
        "application_startup_completed",
        "application_startup_failed",
        "application_shutdown_started",
        "application_shutdown_completed",
        "application_shutdown_failed",
        "application_shutdown_cancelled",
        "telemetry_shutdown_started",
        "telemetry_shutdown_skipped",
        "telemetry_shutdown_completed",
        "telemetry_shutdown_timed_out",
        "telemetry_shutdown_failed",
        "telemetry_shutdown_cancelled",
        "telemetry_cleanup_operation_started",
        "telemetry_cleanup_operation_completed",
        "telemetry_cleanup_operation_timed_out",
        "telemetry_cleanup_operation_failed",
        "telemetry_cleanup_operation_cancelled",
    }
)
LIFECYCLE_OUTCOMES = frozenset(
    {
        "started",
        "completed",
        "skipped",
        "succeeded",
        "returned",
        "returned_unsuccessful",
        "timed_out",
        "failed",
        "cancelled",
    }
)
LIFECYCLE_TELEMETRY_MODES = frozenset({"disabled", "otlp"})
LIFECYCLE_OPERATIONS = frozenset({"force_flush", "provider_shutdown"})
LIFECYCLE_REASON_CODES = frozenset(
    {
        "noop_provider",
        "force_flush_returned_false",
        "force_flush_timeout",
        "force_flush_failed",
        "force_flush_cancelled",
        "provider_shutdown_timeout",
        "provider_shutdown_failed",
        "provider_shutdown_cancelled",
        "cleanup_timeout",
        "cleanup_failed",
        "cleanup_cancelled",
        "lifespan_cleanup_failed",
        "lifespan_startup_failed",
        "lifespan_startup_cancelled",
        "lifespan_exit_failed",
    }
)
LIFECYCLE_CLEANUP_STATUSES = frozenset({"completed", "not_required", "incomplete", "unknown"})


class RetrievalJsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        fields: dict[str, Any] = getattr(record, "retrieval_fields", {})
        safe_fields = {
            key: value
            for key, value in fields.items()
            if key in ALLOWED_EVENT_FIELDS and isinstance(value, (str, int, float, bool))
        }
        payload: dict[str, Any] = {
            "timestamp": datetime.fromtimestamp(record.created, UTC).isoformat(),
            "level": record.levelname.lower(),
            "service": "retrieval-service",
            "event": str(getattr(record, "retrieval_event", "application.event"))[:80],
        }
        payload.update(safe_fields)
        return json.dumps(payload, separators=(",", ":"), ensure_ascii=False, allow_nan=False)


def get_service_logger() -> logging.Logger:
    return logging.getLogger(SERVICE_LOGGER_NAME)


def log_lifecycle_event(
    event: str,
    *,
    level: int = logging.INFO,
    duration_ms: float | None = None,
    outcome: str | None = None,
    telemetry_mode: str | None = None,
    operation: str | None = None,
    reason_code: str | None = None,
    cleanup_status: str | None = None,
) -> None:
    if event not in LIFECYCLE_EVENTS:
        raise ValueError("unsupported lifecycle event")
    if level not in {logging.INFO, logging.WARNING, logging.ERROR}:
        raise ValueError("unsupported lifecycle log level")
    if duration_ms is not None and (
        isinstance(duration_ms, bool) or not math.isfinite(duration_ms) or duration_ms < 0
    ):
        raise ValueError("duration_ms must be a finite non-negative number")

    allowed_values = (
        (outcome, LIFECYCLE_OUTCOMES),
        (telemetry_mode, LIFECYCLE_TELEMETRY_MODES),
        (operation, LIFECYCLE_OPERATIONS),
        (reason_code, LIFECYCLE_REASON_CODES),
        (cleanup_status, LIFECYCLE_CLEANUP_STATUSES),
    )
    if any(value is not None and value not in choices for value, choices in allowed_values):
        raise ValueError("unsupported lifecycle field value")

    fields = {
        key: value
        for key, value in {
            "duration_ms": duration_ms,
            "outcome": outcome,
            "telemetry_mode": telemetry_mode,
            "operation": operation,
            "reason_code": reason_code,
            "cleanup_status": cleanup_status,
        }.items()
        if value is not None
    }
    get_service_logger().log(
        level,
        event,
        extra={"retrieval_event": event, "retrieval_fields": fields},
    )


def configure_logging(log_level: str = "INFO") -> None:
    logger = get_service_logger()
    logger.setLevel(log_level)
    logger.propagate = False
    if any(getattr(handler, "_retrieval_json_handler", False) for handler in logger.handlers):
        return
    handler = logging.StreamHandler()
    handler.setFormatter(RetrievalJsonFormatter())
    setattr(handler, "_retrieval_json_handler", True)
    logger.addHandler(handler)
