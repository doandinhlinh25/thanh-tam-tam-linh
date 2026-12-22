"""Prometheus metrics for Chat Service.

Every label has a small, fixed value set. Values come only through the
``record_*`` helpers, which map anything unexpected to ``other``/``OTHER``, so
no tenant, user, course, conversation, request id or user text can ever
become a label value (that would also create an unbounded number of series).
Per-course or per-tenant figures belong to ``tt_chat_db.model_usage``.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from prometheus_client import Counter, Histogram

REQUEST_STATUSES = frozenset(
    {
        "answered",
        "conversational",
        "insufficient_evidence",
        "client_error",
        "quota_exceeded",
        "technical_error",
    }
)
STEPS = frozenset({"retrieval", "llm", "total"})
REFUSAL_REASONS = frozenset(
    {"empty_query", "insufficient_evidence", "semantic_refusal", "citation_invalid"}
)
TOKEN_KINDS = frozenset({"prompt", "completion"})

# Error codes that Chat itself defines (class constants and fixed mapping
# tables in app/). Any other value is reported as OTHER.
TECHNICAL_ERROR_CODES = frozenset(
    {
        "AUTH_DEPENDENCY_FAILURE",
        "AUTH_DEPENDENCY_INVALID_RESPONSE",
        "AUTH_DEPENDENCY_TIMEOUT",
        "AUTH_DEPENDENCY_UNAVAILABLE",
        "AUTH_RESPONSE_INVALID",
        "AUTH_SERVICE_CREDENTIAL_INVALID",
        "AUTH_SERVICE_UNAVAILABLE",
        "INTERNAL_SERVER_ERROR",
        "LLM_ERROR",
        "LLM_INTERNAL_ERROR",
        "LLM_INVALID_RESPONSE",
        "LLM_PROVIDER_AUTH_FAILED",
        "LLM_PROVIDER_RATE_LIMITED",
        "LLM_PROVIDER_UNAVAILABLE",
        "LLM_UNAUTHORIZED",
        "LLM_UNAVAILABLE",
        "LLM_UPSTREAM_BAD_GATEWAY",
        "LLM_UPSTREAM_TIMEOUT",
        "RETRIEVAL_ERROR",
        "RETRIEVAL_INVALID_RESPONSE",
        "RETRIEVAL_RATE_LIMITED",
        "RETRIEVAL_SERVICE_UNAVAILABLE",
        "RETRIEVAL_TIMEOUT",
        "UNHANDLED",
    }
)
OTHER = "other"
OTHER_CODE = "OTHER"

# LLM calls can take tens of seconds; default client buckets stop at 10 s.
LATENCY_BUCKETS = (0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0, 20.0, 30.0, 60.0)

CHAT_REQUESTS_TOTAL = Counter(
    "chat_requests_total",
    "Chat questions handled, by outcome.",
    ["status"],
)
CHAT_LATENCY_SECONDS = Histogram(
    "chat_latency_seconds",
    "Chat processing latency in seconds, by step.",
    ["step"],
    buckets=LATENCY_BUCKETS,
)
REFUSALS_TOTAL = Counter(
    "chat_refusals_total",
    "Safe refusals (insufficient_evidence results), by reason.",
    ["reason"],
)
TECHNICAL_ERRORS_TOTAL = Counter(
    "chat_technical_errors_total",
    "Chat requests that failed with a technical (5xx-class) error, by code.",
    ["code"],
)
LLM_TOKENS_TOTAL = Counter(
    "chat_llm_tokens_total",
    "LLM tokens consumed by chat answers, by kind.",
    ["kind"],
)


def _allowed(value: Any, allowed: frozenset[str], fallback: str) -> str:
    return value if isinstance(value, str) and value in allowed else fallback


def record_request(status: Any) -> None:
    CHAT_REQUESTS_TOTAL.labels(status=_allowed(status, REQUEST_STATUSES, OTHER)).inc()


def observe_step(step: Any, seconds: float) -> None:
    if seconds < 0:
        return
    CHAT_LATENCY_SECONDS.labels(step=_allowed(step, STEPS, OTHER)).observe(seconds)


def record_refusal(reason: Any) -> None:
    REFUSALS_TOTAL.labels(reason=_allowed(reason, REFUSAL_REASONS, OTHER)).inc()


def record_technical_error(code: Any) -> None:
    TECHNICAL_ERRORS_TOTAL.labels(
        code=_allowed(code, TECHNICAL_ERROR_CODES, OTHER_CODE)
    ).inc()


def record_tokens(metadata: Mapping[str, Any] | None) -> None:
    if not metadata:
        return
    for kind, key in (("prompt", "prompt_tokens"), ("completion", "completion_tokens")):
        value = metadata.get(key)
        if isinstance(value, int) and not isinstance(value, bool) and value > 0:
            LLM_TOKENS_TOTAL.labels(kind=kind).inc(value)


def classify_failure(exc: BaseException) -> tuple[str, str | None]:
    """Return ``(status, technical_code)`` for a failed chat request.

    Quota is reported separately; other errors below HTTP 500 are client or
    authorization errors; everything else (upstream failures and unexpected
    exceptions) is a technical error.
    """
    from app.core.exceptions import QuotaExceededException

    if isinstance(exc, QuotaExceededException):
        return "quota_exceeded", None
    status_code = getattr(exc, "status_code", None)
    if isinstance(status_code, int) and 400 <= status_code < 500:
        return "client_error", None
    code = getattr(exc, "error_code", None) or getattr(exc, "code", None)
    if not isinstance(code, str) or not code:
        code = "UNHANDLED"
    return "technical_error", code
