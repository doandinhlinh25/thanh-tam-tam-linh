import asyncio
import json
import logging
from io import StringIO

import pytest

from app.middleware.request_logging import RequestLoggingMiddleware, current_correlation_id
from app.observability.logging import RetrievalJsonFormatter, configure_logging, get_service_logger


def _record(event, **fields):
    record = logging.LogRecord("retrieval", logging.INFO, "", 1, event, (), None)
    record.retrieval_event = event
    record.retrieval_fields = fields
    return json.loads(RetrievalJsonFormatter().format(record))


def test_formatter_emits_structured_allowlisted_fields_and_omits_sensitive_values():
    payload = _record(
        "http.request.completed",
        correlation_id="correlation-1",
        http_method="POST",
        route="/internal/v1/retrieval/search",
        http_status=200,
        duration_ms=1.2,
        query="SENSITIVE_QUERY_SENTINEL",
        actor_user_id="SENSITIVE_ACTOR_SENTINEL",
    )
    assert payload["service"] == "retrieval-service"
    assert payload["event"] == "http.request.completed"
    assert payload["correlation_id"] == "correlation-1"
    assert "SENSITIVE_QUERY_SENTINEL" not in json.dumps(payload)
    assert "SENSITIVE_ACTOR_SENTINEL" not in json.dumps(payload)


@pytest.mark.asyncio
async def test_middleware_logs_early_rejections_without_raw_path_and_resets_context():
    output = StringIO()
    logger = get_service_logger()
    handler = logging.StreamHandler(output)
    handler.setFormatter(RetrievalJsonFormatter())
    logger.addHandler(handler)
    logger.propagate = False

    async def app(scope, receive, send):
        await send({"type": "http.response.start", "status": 413, "headers": []})
        await send({"type": "http.response.body", "body": b""})

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(_message):
        return None

    await RequestLoggingMiddleware(app)(
        {"type": "http", "method": "POST", "path": "/secret/path", "headers": []},
        receive,
        send,
    )
    output_value = output.getvalue()
    event = json.loads(output_value)
    assert event["event"] == "http.request.rejected"
    assert event["route"] == "unmatched"
    assert "/secret/path" not in output_value
    assert current_correlation_id() is None
    logger.removeHandler(handler)


@pytest.mark.asyncio
async def test_context_is_request_local_for_concurrent_requests():
    observed = []

    async def app(scope, receive, send):
        initial = current_correlation_id()
        await asyncio.sleep(0)
        assert current_correlation_id() == initial
        observed.append(initial)
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b""})

    async def invoke():
        async def receive():
            return {"type": "http.request", "body": b"", "more_body": False}

        async def send(_message):
            return None

        await RequestLoggingMiddleware(app)(
            {"type": "http", "method": "GET", "path": "/", "headers": []},
            receive,
            send,
        )

    await asyncio.gather(invoke(), invoke())
    assert len(set(observed)) == 2
    assert current_correlation_id() is None


def test_configure_logging_does_not_duplicate_its_handler():
    logger = get_service_logger()
    owned = [
        handler for handler in logger.handlers if getattr(handler, "_retrieval_json_handler", False)
    ]
    for handler in owned:
        logger.removeHandler(handler)
    configure_logging()
    configure_logging()
    owned = [
        handler for handler in logger.handlers if getattr(handler, "_retrieval_json_handler", False)
    ]
    assert len(owned) == 1
    for handler in owned:
        logger.removeHandler(handler)
