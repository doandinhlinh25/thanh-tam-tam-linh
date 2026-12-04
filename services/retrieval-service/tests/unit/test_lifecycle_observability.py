import asyncio
import json
import logging
from contextlib import contextmanager
from io import StringIO

import pytest
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.trace import NoOpTracerProvider

from app import main as application_module
from app.observability.logging import (
    RetrievalJsonFormatter,
    get_service_logger,
    log_lifecycle_event,
)
from app.observability.tracing import (
    CleanupStatus,
    OperationOutcome,
    TelemetryShutdownOutcome,
    TracingRuntime,
)


@contextmanager
def _captured_service_logs():
    logger = get_service_logger()
    original_handlers = logger.handlers[:]
    original_level = logger.level
    original_propagate = logger.propagate
    output = StringIO()
    handler = logging.StreamHandler(output)
    handler.setFormatter(RetrievalJsonFormatter())
    logger.handlers[:] = [handler]
    logger.setLevel(logging.DEBUG)
    logger.propagate = False
    try:
        yield output
    finally:
        logger.handlers[:] = original_handlers
        logger.setLevel(original_level)
        logger.propagate = original_propagate


def _records(output):
    return [json.loads(line) for line in output.getvalue().splitlines()]


def _runtime(provider):
    return TracingRuntime(
        provider.get_tracer("lifecycle-test"),
        provider,
        True,
        force_flush_timeout_seconds=0.2,
        shutdown_timeout_seconds=0.2,
    )


class _RecordingProvider(TracerProvider):
    def __init__(self, *, flush_result=True, flush_error=None, shutdown_error=None):
        super().__init__()
        self.calls = []
        self.flush_result = flush_result
        self.flush_error = flush_error
        self.shutdown_error = shutdown_error

    def force_flush(self, timeout_millis=30_000):
        self.calls.append(("force_flush", timeout_millis))
        if self.flush_error is not None:
            raise self.flush_error
        return self.flush_result

    def shutdown(self):
        self.calls.append(("provider_shutdown",))
        if self.shutdown_error is not None:
            raise self.shutdown_error


def _completed_outcome(status=CleanupStatus.NOT_REQUIRED):
    if status is CleanupStatus.NOT_REQUIRED:
        return TelemetryShutdownOutcome(
            mode="disabled",
            force_flush=OperationOutcome.NOT_REQUIRED,
            provider_shutdown=OperationOutcome.NOT_REQUIRED,
            cleanup_status=status,
        )
    return TelemetryShutdownOutcome(
        mode="otlp",
        force_flush=OperationOutcome.TIMED_OUT,
        provider_shutdown=OperationOutcome.RETURNED,
        cleanup_status=status,
    )


@pytest.mark.asyncio
async def test_noop_tracing_shutdown_is_not_required_and_calls_no_sdk_operations(monkeypatch):
    provider = NoOpTracerProvider()
    runtime = TracingRuntime(provider.get_tracer("test"), provider, False)
    monkeypatch.setattr(
        runtime.provider,
        "force_flush",
        lambda *_args, **_kwargs: pytest.fail("NoOp must not flush"),
        raising=False,
    )
    with _captured_service_logs() as output:
        outcome = await runtime.shutdown()

    assert outcome.mode == "disabled"
    assert outcome.force_flush is OperationOutcome.NOT_REQUIRED
    assert outcome.provider_shutdown is OperationOutcome.NOT_REQUIRED
    assert outcome.cleanup_status is CleanupStatus.NOT_REQUIRED
    records = _records(output)
    assert [record["event"] for record in records] == [
        "telemetry_shutdown_started",
        "telemetry_shutdown_skipped",
    ]
    assert records[-1]["reason_code"] == "noop_provider"
    assert records[-1]["cleanup_status"] == "not_required"


@pytest.mark.parametrize(
    ("flush_result", "flush_outcome", "cleanup_status", "aggregate_event"),
    [
        (True, OperationOutcome.SUCCEEDED, CleanupStatus.COMPLETED, "telemetry_shutdown_completed"),
        (
            False,
            OperationOutcome.RETURNED_UNSUCCESSFUL,
            CleanupStatus.INCOMPLETE,
            "telemetry_shutdown_failed",
        ),
    ],
)
@pytest.mark.asyncio
async def test_force_flush_boolean_and_provider_return_are_classified(
    monkeypatch, flush_result, flush_outcome, cleanup_status, aggregate_event
):
    import app.observability.tracing as tracing_module

    async def run_inline(function, *args, **kwargs):
        return function(*args, **kwargs)

    monkeypatch.setattr(tracing_module.asyncio, "to_thread", run_inline)
    provider = _RecordingProvider(flush_result=flush_result)
    runtime = _runtime(provider)
    with _captured_service_logs() as output:
        outcome = await runtime.shutdown()

    assert provider.calls == [
        ("force_flush", 200),
        ("provider_shutdown",),
    ]
    assert outcome.force_flush is flush_outcome
    assert outcome.provider_shutdown is OperationOutcome.RETURNED
    assert outcome.cleanup_status is cleanup_status
    records = _records(output)
    assert records[-1]["event"] == aggregate_event
    assert not (
        cleanup_status is not CleanupStatus.COMPLETED
        and any(record["event"] == "telemetry_shutdown_completed" for record in records)
    )


@pytest.mark.parametrize("timed_out_operation", ["force_flush", "provider_shutdown"])
@pytest.mark.asyncio
async def test_tracing_timeout_is_unknown_and_does_not_claim_telemetry_completion(
    monkeypatch, timed_out_operation
):
    import app.observability.tracing as tracing_module

    provider = _RecordingProvider()

    async def controlled_to_thread(function, *args, **kwargs):
        expected_method = "force_flush" if timed_out_operation == "force_flush" else "shutdown"
        if function.__name__ == expected_method:
            raise TimeoutError
        return function(*args, **kwargs)

    monkeypatch.setattr(tracing_module.asyncio, "to_thread", controlled_to_thread)
    runtime = _runtime(provider)
    with _captured_service_logs() as output:
        outcome = await runtime.shutdown()

    assert outcome.cleanup_status is CleanupStatus.UNKNOWN
    assert outcome.force_flush is (
        OperationOutcome.TIMED_OUT
        if timed_out_operation == "force_flush"
        else OperationOutcome.SUCCEEDED
    )
    assert outcome.provider_shutdown is (
        OperationOutcome.TIMED_OUT
        if timed_out_operation == "provider_shutdown"
        else OperationOutcome.RETURNED
    )
    records = _records(output)
    assert records[-1]["event"] == "telemetry_shutdown_timed_out"
    assert records[-1]["cleanup_status"] == "unknown"
    assert not any(record["event"] == "telemetry_shutdown_completed" for record in records)


@pytest.mark.asyncio
async def test_tracing_failure_is_redacted_and_other_owned_cleanup_still_runs(monkeypatch):
    import app.observability.tracing as tracing_module

    async def run_inline(function, *args, **kwargs):
        return function(*args, **kwargs)

    monkeypatch.setattr(tracing_module.asyncio, "to_thread", run_inline)
    provider = _RecordingProvider(flush_error=RuntimeError("SENSITIVE_TEST_SENTINEL"))
    runtime = _runtime(provider)
    with _captured_service_logs() as output:
        outcome = await runtime.shutdown()

    assert provider.calls == [
        ("force_flush", 200),
        ("provider_shutdown",),
    ]
    assert outcome.force_flush is OperationOutcome.FAILED
    assert outcome.provider_shutdown is OperationOutcome.RETURNED
    assert outcome.cleanup_status is CleanupStatus.INCOMPLETE
    records = _records(output)
    assert records[-1]["event"] == "telemetry_shutdown_failed"
    assert "SENSITIVE_TEST_SENTINEL" not in output.getvalue()
    assert all("exc_info" not in record for record in records)


@pytest.mark.asyncio
async def test_tracing_shutdown_cancellation_is_logged_and_propagated(monkeypatch):
    import app.observability.tracing as tracing_module

    entered = asyncio.Event()
    provider = _RecordingProvider()

    async def blocked_to_thread(function, *args, **kwargs):
        if function.__name__ == "force_flush":
            entered.set()
            await asyncio.Event().wait()
        return function(*args, **kwargs)

    monkeypatch.setattr(tracing_module.asyncio, "to_thread", blocked_to_thread)
    runtime = _runtime(provider)
    with _captured_service_logs() as output:
        task = asyncio.create_task(runtime.shutdown())
        await asyncio.wait_for(entered.wait(), timeout=1)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task

    assert provider.calls == []
    records = _records(output)
    assert records[-1]["event"] == "telemetry_shutdown_cancelled"
    assert records[-1]["cleanup_status"] == "unknown"
    assert not any(record["event"] == "telemetry_shutdown_completed" for record in records)


@pytest.mark.asyncio
async def test_application_lifecycle_logs_actual_cleanup_order_and_status(monkeypatch):
    calls = []
    monkeypatch.setattr(
        application_module,
        "create_tracing_runtime",
        lambda _settings: type(
            "FakeRuntime",
            (),
            {"enabled": False, "shutdown": lambda self: _async_return(calls, _completed_outcome())},
        )(),
    )
    app = application_module.create_app()

    with _captured_service_logs() as output:
        async with app.router.lifespan_context(app):
            pass

    records = _records(output)
    names = [record["event"] for record in records]
    assert names == [
        "application_startup_started",
        "application_startup_completed",
        "application_shutdown_started",
        "application_shutdown_completed",
    ]
    assert calls == ["shutdown"]
    assert records[1]["duration_ms"] >= 0
    assert records[-1]["cleanup_status"] == "not_required"


@pytest.mark.asyncio
async def test_application_completion_reports_unknown_cleanup_without_claiming_export(monkeypatch):
    outcome = _completed_outcome(CleanupStatus.UNKNOWN)

    class FakeRuntime:
        enabled = False

        async def shutdown(self):
            return outcome

    monkeypatch.setattr(
        application_module,
        "create_tracing_runtime",
        lambda _settings: FakeRuntime(),
    )
    app = application_module.create_app()

    with _captured_service_logs() as output:
        async with app.router.lifespan_context(app):
            pass

    records = _records(output)
    completed = [
        record for record in records if record["event"] == "application_shutdown_completed"
    ]
    assert len(completed) == 1
    assert completed[0]["cleanup_status"] == "unknown"
    assert not any(record["event"] == "application_shutdown_failed" for record in records)


async def _async_return(calls, outcome):
    calls.append("shutdown")
    return outcome


@pytest.mark.asyncio
async def test_application_lifespan_cancellation_is_preserved_and_not_marked_completed(monkeypatch):
    calls = []

    class FakeRuntime:
        enabled = False

        async def shutdown(self):
            calls.append("shutdown")
            return _completed_outcome()

    monkeypatch.setattr(
        application_module,
        "create_tracing_runtime",
        lambda _settings: FakeRuntime(),
    )
    app = application_module.create_app()

    with _captured_service_logs() as output:
        with pytest.raises(asyncio.CancelledError):
            async with app.router.lifespan_context(app):
                raise asyncio.CancelledError

    names = [record["event"] for record in _records(output)]
    assert calls == ["shutdown"]
    assert names[-1] == "application_shutdown_cancelled"
    assert "application_shutdown_completed" not in names


@pytest.mark.asyncio
async def test_application_cleanup_exception_is_propagated_and_redacted(monkeypatch):
    class FakeRuntime:
        enabled = False

        async def shutdown(self):
            raise RuntimeError("SENSITIVE_TEST_SENTINEL")

    monkeypatch.setattr(
        application_module,
        "create_tracing_runtime",
        lambda _settings: FakeRuntime(),
    )
    app = application_module.create_app()

    with _captured_service_logs() as output:
        with pytest.raises(RuntimeError, match="SENSITIVE_TEST_SENTINEL"):
            async with app.router.lifespan_context(app):
                pass

    records = _records(output)
    assert records[-1]["event"] == "application_shutdown_failed"
    assert records[-1]["reason_code"] == "lifespan_cleanup_failed"
    assert "application_shutdown_completed" not in [record["event"] for record in records]
    assert "SENSITIVE_TEST_SENTINEL" not in output.getvalue()


@pytest.mark.parametrize("client_created", [False, True])
@pytest.mark.asyncio
async def test_startup_failure_cleans_up_only_resources_that_were_created(
    monkeypatch, client_created
):
    from app.core.config import Settings

    calls = []

    class FakeClient:
        async def aclose(self):
            calls.append("tenant client")

    class FakeRuntime:
        enabled = False

        async def shutdown(self):
            calls.append("tracing runtime")
            return _completed_outcome()

    monkeypatch.setattr(
        application_module,
        "get_settings",
        lambda: Settings(
            app_env="test",
            tenant_base_url="http://tenant.internal",
            retrieval_to_tenant_token="T" * 40,
        ),
    )
    monkeypatch.setattr(
        application_module, "create_tracing_runtime", lambda _settings: FakeRuntime()
    )
    if client_created:
        monkeypatch.setattr(
            application_module,
            "create_tenant_httpx_client",
            lambda _config: FakeClient(),
        )

        def fail_gateway(_config, *, client):
            assert isinstance(client, FakeClient)
            raise RuntimeError("gateway setup failed")

        monkeypatch.setattr(application_module, "TenantAuthorizationHttpClient", fail_gateway)
    else:

        def fail_client(_config):
            raise RuntimeError("tenant client setup failed")

        monkeypatch.setattr(application_module, "create_tenant_httpx_client", fail_client)

    app = application_module.create_app()
    with pytest.raises(RuntimeError, match="setup failed"):
        async with app.router.lifespan_context(app):
            pytest.fail("startup should fail before entering the lifespan")

    expected = ["tenant client", "tracing runtime"] if client_created else ["tracing runtime"]
    assert calls == expected


@pytest.mark.asyncio
async def test_lifespan_error_remains_primary_when_cleanup_also_fails(monkeypatch):
    class FakeRuntime:
        enabled = False

        async def shutdown(self):
            raise RuntimeError("cleanup failed")

    monkeypatch.setattr(
        application_module,
        "create_tracing_runtime",
        lambda _settings: FakeRuntime(),
    )
    app = application_module.create_app()

    with pytest.raises(ValueError, match="lifespan failed") as captured:
        async with app.router.lifespan_context(app):
            raise ValueError("lifespan failed")

    assert any(
        "tracing runtime cleanup also failed: RuntimeError" in note
        for note in captured.value.__notes__
    )


@pytest.mark.asyncio
async def test_bounded_cleanup_attempts_later_resources_after_failure():
    from app.main import _attempt_cleanup

    calls = []

    async def first_close():
        calls.append("first")
        raise RuntimeError("first close failed")

    async def second_close():
        calls.append("second")

    errors, cancellation, outcome = await _attempt_cleanup(
        [("first", first_close), ("second", second_close)], 1.0
    )

    assert calls == ["first", "second"]
    assert len(errors) == 1 and errors[0][0] == "first"
    assert isinstance(errors[0][1], RuntimeError)
    assert cancellation is None
    assert outcome is None


@pytest.mark.asyncio
async def test_bounded_cleanup_preserves_cancellation_and_attempts_remaining_resources():
    from app.main import _attempt_cleanup

    calls = []

    async def cancelled_close():
        calls.append("cancelled")
        raise asyncio.CancelledError

    async def later_close():
        calls.append("later")

    errors, cancellation, _outcome = await _attempt_cleanup(
        [("cancelled", cancelled_close), ("later", later_close)], 1.0
    )

    assert calls == ["cancelled", "later"]
    assert isinstance(cancellation, asyncio.CancelledError)
    assert errors[0][0] == "cancelled"


def test_lifecycle_log_formatter_drops_sensitive_and_unbounded_fields():
    record = logging.LogRecord("test", logging.ERROR, "", 1, "lifecycle", (), None)
    record.retrieval_event = "application_shutdown_failed"
    record.retrieval_fields = {
        "reason_code": "lifespan_cleanup_failed",
        "cleanup_status": "incomplete",
        "query": "SENSITIVE_TEST_SENTINEL",
        "tenant_id": "SENSITIVE_TEST_SENTINEL",
        "actor_user_id": "SENSITIVE_TEST_SENTINEL",
        "exception": "SENSITIVE_TEST_SENTINEL",
    }

    serialized = RetrievalJsonFormatter().format(record)
    payload = json.loads(serialized)
    assert payload["event"] == "application_shutdown_failed"
    assert payload["reason_code"] == "lifespan_cleanup_failed"
    assert payload["cleanup_status"] == "incomplete"
    assert "SENSITIVE_TEST_SENTINEL" not in serialized


def test_lifecycle_event_helper_rejects_unbounded_event_names_and_fields():
    with pytest.raises(ValueError, match="unsupported lifecycle event"):
        log_lifecycle_event("SENSITIVE_TEST_SENTINEL")
    with pytest.raises(TypeError):
        log_lifecycle_event("application_shutdown_failed", query="SENSITIVE_TEST_SENTINEL")
