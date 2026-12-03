from types import SimpleNamespace

import pytest
from httpx import ASGITransport, AsyncClient
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter
from starlette.types import Message

from app.core.config import Settings, get_settings
from app.main import create_app
from app.middleware.observability import RequestObservabilityMiddleware
from app.observability.metrics import RetrievalMetrics
from app.observability.tracing import create_tracing_runtime

TRACEPARENT = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"
TOKEN = "local-test-chat-to-retrieval-token-0001"


@pytest.mark.asyncio
async def test_internal_metrics_count_bounded_http_auth_actor_and_body_events(monkeypatch):
    monkeypatch.setenv("RETRIEVAL_MAX_REQUEST_BODY_BYTES", "4096")
    get_settings.cache_clear()
    app = create_app()
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://retrieval.test"
    ) as client:
        assert (await client.get("/health/live")).status_code == 200
        for _ in range(3):
            assert (await client.get("/health/ready")).status_code == 503
        unauthenticated = await client.post("/internal/v1/retrieval/search", json={})
        assert unauthenticated.status_code == 401
        actor_unavailable = await client.post(
            "/internal/v1/retrieval/search",
            json={
                "request_id": "req-test",
                "scope": "course_only",
                "tenant_id": "tenant-test",
                "course_id": "course-test",
                "actor_user_id": "user-test",
                "action": "chat:ask",
                "query": "synthetic query",
                "pipeline_variant": "A",
            },
            headers={"Authorization": f"Bearer {TOKEN}"},
        )
        assert actor_unavailable.status_code == 503
        oversized = await client.post(
            "/internal/v1/retrieval/search",
            content=b"x" * 4097,
            headers={"Authorization": f"Bearer {TOKEN}"},
        )
        assert oversized.status_code == 413
        metrics = await client.get("/internal/metrics")
    get_settings.cache_clear()

    assert metrics.status_code == 200
    assert "text/plain" in metrics.headers["content-type"]
    exposition = metrics.text
    metric_lines = exposition.splitlines()
    assert metrics.status_code == 200
    assert "text/plain" in metrics.headers["content-type"]
    assert any('route="/health/live",status_class="2xx"} 1.0' in line for line in metric_lines)
    search_lines = [
        line
        for line in metric_lines
        if 'route="/internal/v1/retrieval/search"' in line
        and line.startswith("retrieval_http_requests_total")
    ]
    assert any('status_class="4xx"} 1.0' in line for line in search_lines)
    assert any('status_class="5xx"} 1.0' in line for line in search_lines)
    assert any('route="unmatched",status_class="4xx"} 1.0' in line for line in metric_lines)
    actor_lines = [
        line
        for line in metric_lines
        if line.startswith("retrieval_actor_verification_failures_total{")
    ]
    assert len(actor_lines) == 1
    assert actor_lines[0].endswith('error_code="ACTOR_VERIFICATION_UNAVAILABLE"} 1.0')
    auth_lines = [
        line for line in metric_lines if line.startswith("retrieval_authentication_failures_total{")
    ]
    assert len(auth_lines) == 1
    assert auth_lines[0].endswith(" 1.0")
    assert any(
        'retrieval_request_body_rejected_total{error_code="REQUEST_BODY_TOO_LARGE"} 1.0' == line
        for line in metric_lines
    )
    assert "tenant-test" not in exposition
    assert "user-test" not in exposition
    assert "synthetic query" not in exposition


def test_metric_labels_are_bounded_for_unknown_values():
    assert RetrievalMetrics.bounded_method("CUSTOM_SECRET_METHOD") == "OTHER"
    assert RetrievalMetrics.bounded_route("/tenant/private-course") == "unmatched"
    assert RetrievalMetrics.bounded_error("SENSITIVE_DYNAMIC_ERROR") == "other"


@pytest.mark.asyncio
async def test_tracing_is_disabled_and_no_exporter_is_created_by_default(monkeypatch):
    from opentelemetry.exporter.otlp.proto.http import trace_exporter

    monkeypatch.delenv("OTEL_EXPORTER_OTLP_TRACES_ENDPOINT", raising=False)

    def unexpected_exporter(**_kwargs):
        raise AssertionError("OTLP exporter must remain disabled by default")

    monkeypatch.setattr(trace_exporter, "OTLPSpanExporter", unexpected_exporter)
    runtime = create_tracing_runtime(Settings())
    assert runtime.enabled is False
    await runtime.shutdown()


@pytest.mark.asyncio
async def test_trace_context_is_validated_and_exported_with_safe_attributes():
    exporter = InMemorySpanExporter()
    tracing = create_tracing_runtime(Settings(), test_exporter=exporter)
    app = _App(tracing=tracing, metrics=RetrievalMetrics())
    middleware = RequestObservabilityMiddleware(app)
    scope = {
        "type": "http",
        "method": "GET",
        "path": "/health/live",
        "headers": [(b"traceparent", TRACEPARENT.encode())],
        "route": SimpleNamespace(path="/health/live"),
        "state": {},
        "app": app,
    }
    sent: list[Message] = []

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message):
        sent.append(message)

    await middleware(scope, receive, send)
    spans = exporter.get_finished_spans()
    assert len(spans) == 1
    span = spans[0]
    assert span.name == "retrieval.http.request"
    assert span.context.trace_id == int("4bf92f3577b34da6a3ce929d0e0e4736", 16)
    assert span.attributes["http.route"] == "/health/live"
    assert span.attributes["http.response.status_code"] == 200
    assert scope["state"]["retrieval_trace_id"] == f"{span.context.trace_id:032x}"
    assert "query" not in span.attributes
    assert "tenant_id" not in span.attributes
    assert sent[0]["status"] == 200
    await tracing.shutdown()


@pytest.mark.asyncio
async def test_duplicate_traceparent_is_ignored_without_logging_raw_header():
    exporter = InMemorySpanExporter()
    tracing = create_tracing_runtime(Settings(), test_exporter=exporter)
    app = _App(tracing=tracing, metrics=RetrievalMetrics())
    middleware = RequestObservabilityMiddleware(app)
    scope = {
        "type": "http",
        "method": "GET",
        "path": "/health/live",
        "headers": [
            (b"traceparent", TRACEPARENT.encode()),
            (b"traceparent", TRACEPARENT.encode()),
        ],
        "route": SimpleNamespace(path="/health/live"),
        "state": {},
        "app": app,
    }

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(_message):
        return None

    await middleware(scope, receive, send)
    span = exporter.get_finished_spans()[0]
    assert span.context.trace_id != int("4bf92f3577b34da6a3ce929d0e0e4736", 16)
    await tracing.shutdown()


class _App:
    def __init__(self, tracing, metrics):
        self.state = SimpleNamespace(tracing=tracing, metrics=metrics)

    async def __call__(self, scope, receive, send):
        assert scope["app"] is self
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b""})


@pytest.mark.parametrize(
    "values",
    [0, 1, 8, 10, 11, 16, 20, 32, 50, 64, 100, 101],
)
def test_candidate_histogram_has_fixed_cumulative_buckets(values):
    from app.observability.metrics import CANDIDATE_COUNT_BUCKETS

    metrics = RetrievalMetrics()
    metrics.observe_candidate_counts(values, values)
    samples = {
        (sample.name, sample.labels.get("le")): sample.value
        for family in metrics.registry.collect()
        for sample in family.samples
    }

    expected_bounds = (*CANDIDATE_COUNT_BUCKETS, float("inf"))
    for metric_name in (
        "retrieval_candidates_received_bucket",
        "retrieval_candidates_selected_bucket",
    ):
        for bound in expected_bounds:
            label = "+Inf" if bound == float("inf") else str(float(bound))
            expected = 1 if bound >= values or bound == float("inf") else 0
            assert samples[(metric_name, label)] == expected
        assert samples[(metric_name.removesuffix("_bucket") + "_count", None)] == 1
        assert samples[(metric_name.removesuffix("_bucket") + "_sum", None)] == values


def test_candidate_histogram_accumulates_cumulative_counts_and_zero_empty_result():
    metrics = RetrievalMetrics()
    for count in (0, 1, 8, 10, 11, 16, 20):
        metrics.observe_candidate_counts(count, count)

    samples = {
        (sample.name, sample.labels.get("le")): sample.value
        for family in metrics.registry.collect()
        for sample in family.samples
    }
    assert samples[("retrieval_candidates_received_bucket", "10.0")] == 4
    assert samples[("retrieval_candidates_received_bucket", "16.0")] == 6
    assert samples[("retrieval_candidates_received_bucket", "20.0")] == 7
    assert samples[("retrieval_candidates_received_bucket", "+Inf")] == 7
    assert samples[("retrieval_candidates_received_count", None)] == 7
    assert samples[("retrieval_candidates_received_sum", None)] == 66


@pytest.mark.asyncio
async def test_readiness_and_concurrent_requests_do_not_double_count_actor_failures():
    import asyncio

    app = create_app()
    body = {
        "request_id": "req-concurrent",
        "scope": "course_only",
        "tenant_id": "tenant-test",
        "course_id": "course-test",
        "actor_user_id": "user-test",
        "action": "chat:ask",
        "query": "synthetic query",
        "pipeline_variant": "A",
    }
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://retrieval.test"
    ) as client:
        responses = await asyncio.gather(
            *(client.get("/health/ready") for _ in range(5)),
            *(
                client.post(
                    "/internal/v1/retrieval/search",
                    json=body,
                    headers={"Authorization": f"Bearer {TOKEN}"},
                )
                for _ in range(5)
            ),
        )
        assert [response.status_code for response in responses] == [503] * 10
        metrics_response = await client.get("/internal/metrics")

    assert metrics_response.status_code == 200
    actor_lines = [
        line
        for line in metrics_response.text.splitlines()
        if line.startswith("retrieval_actor_verification_failures_total{")
    ]
    assert len(actor_lines) == 1
    assert actor_lines[0].endswith('error_code="ACTOR_VERIFICATION_UNAVAILABLE"} 5.0')


@pytest.mark.asyncio
async def test_otlp_opt_in_constructs_bounded_exporter_and_shuts_down(monkeypatch):
    from opentelemetry.exporter.otlp.proto.http import trace_exporter
    from opentelemetry.sdk.trace.export import SpanExporter, SpanExportResult

    from app.observability import tracing

    events = []
    constructor = {}
    processor_options = {}
    real_batch_processor = tracing.BatchSpanProcessor

    class FakeExporter(SpanExporter):
        def __init__(self, **kwargs):
            constructor.update(kwargs)

        def export(self, _spans):
            events.append("export")
            return SpanExportResult.SUCCESS

        def shutdown(self):
            events.append("exporter_shutdown")

        def force_flush(self, timeout_millis=30_000):
            events.append(("exporter_force_flush", timeout_millis))
            return True

    def record_batch_processor(exporter, **kwargs):
        processor_options.update(kwargs)
        return real_batch_processor(exporter, **kwargs)

    monkeypatch.setattr(trace_exporter, "OTLPSpanExporter", FakeExporter)
    monkeypatch.setattr(tracing, "BatchSpanProcessor", record_batch_processor)
    settings = Settings(
        otel_exporter_otlp_traces_endpoint="https://otel.internal/v1/traces",
        retrieval_telemetry_force_flush_timeout_seconds=1.75,
        retrieval_telemetry_shutdown_timeout_seconds=2.25,
    )
    runtime = create_tracing_runtime(settings)
    assert runtime.enabled is True
    assert runtime.force_flush_timeout_seconds == 1.75
    assert runtime.shutdown_timeout_seconds == 2.25
    assert constructor == {"endpoint": "https://otel.internal/v1/traces", "timeout": 3.0}
    assert processor_options == {
        "max_queue_size": 1024,
        "schedule_delay_millis": 5000,
        "max_export_batch_size": 128,
        "export_timeout_millis": 3000,
    }
    assert runtime.provider.resource.attributes["service.name"] == "retrieval-service"

    with runtime.tracer.start_as_current_span("test-export"):
        pass
    await runtime.shutdown()

    assert "export" in events
    assert events[-1] == "exporter_shutdown"


@pytest.mark.asyncio
async def test_tracing_shutdown_converts_configured_seconds_to_sdk_milliseconds(monkeypatch):
    from opentelemetry.sdk.trace import TracerProvider

    from app.observability import tracing

    calls = []

    class RecordingProvider(TracerProvider):
        def force_flush(self, timeout_millis=30_000):
            calls.append(("force_flush", timeout_millis))
            return True

        def shutdown(self):
            calls.append(("shutdown",))

    async def run_inline(function, *args, **kwargs):
        return function(*args, **kwargs)

    monkeypatch.setattr(tracing.asyncio, "to_thread", run_inline)
    provider = RecordingProvider()
    runtime = tracing.TracingRuntime(provider.get_tracer("test"), provider, True, 1.75, 2.25)

    await runtime.shutdown()

    assert calls == [("force_flush", 1750), ("shutdown",)]


@pytest.mark.asyncio
async def test_only_search_actor_verification_failure_increments_actor_metric(
    valid_request, service_headers
):
    from app.main import create_app

    app = create_app()
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://retrieval.test"
    ) as isolated_client:
        assert (await isolated_client.get("/health/live")).status_code == 200
        for _ in range(4):
            assert (await isolated_client.get("/health/ready")).status_code == 503
        assert (
            await isolated_client.post("/internal/v1/retrieval/search", json=valid_request)
        ).status_code == 401
        assert (
            await isolated_client.post(
                "/internal/v1/retrieval/search",
                json=valid_request,
                headers=[
                    ("Authorization", service_headers["Authorization"]),
                    ("authorization", service_headers["Authorization"]),
                ],
            )
        ).status_code == 401
        assert (
            await isolated_client.post(
                "/internal/v1/retrieval/search",
                content="{",
                headers={"Content-Type": "application/json"},
            )
        ).status_code == 400
        assert (await isolated_client.get("/unknown-route")).status_code == 404
        assert (
            await isolated_client.post(
                "/internal/v1/retrieval/search",
                json=valid_request,
                headers=service_headers,
            )
        ).status_code == 503
        metrics = await isolated_client.get("/internal/metrics")

    actor_lines = [
        line
        for line in metrics.text.splitlines()
        if line.startswith("retrieval_actor_verification_failures_total{")
    ]
    assert len(actor_lines) == 1
    assert actor_lines[0].endswith('error_code="ACTOR_VERIFICATION_UNAVAILABLE"} 1.0')


@pytest.mark.asyncio
async def test_application_lifespan_shuts_down_owned_tracing_runtime(monkeypatch):
    from opentelemetry.trace import NoOpTracerProvider

    from app import main as application_module
    from app.observability.tracing import (
        CleanupStatus,
        OperationOutcome,
        TelemetryShutdownOutcome,
    )

    events = []
    provider = NoOpTracerProvider()

    class FakeTracingRuntime:
        tracer = provider.get_tracer("lifespan-test")
        enabled = False

        async def shutdown(self):
            events.append("shutdown")
            return TelemetryShutdownOutcome(
                mode="disabled",
                force_flush=OperationOutcome.NOT_REQUIRED,
                provider_shutdown=OperationOutcome.NOT_REQUIRED,
                cleanup_status=CleanupStatus.NOT_REQUIRED,
            )

    monkeypatch.setattr(
        application_module,
        "create_tracing_runtime",
        lambda _settings: FakeTracingRuntime(),
    )
    app = application_module.create_app()

    async with app.router.lifespan_context(app):
        assert events == []

    assert events == ["shutdown"]
