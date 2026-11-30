import pytest
from pydantic import ValidationError

from app.core.config import Settings


def test_server_resource_profile_defaults_are_bounded():
    settings = Settings()
    assert settings.retrieval_http_host == "127.0.0.1"
    assert settings.retrieval_http_port == 8002
    assert settings.retrieval_http_max_concurrency == 32
    assert settings.retrieval_http_backlog == 128
    assert settings.retrieval_http_keepalive_seconds == 5
    assert settings.retrieval_http_graceful_shutdown_seconds == 15
    assert settings.retrieval_http_h11_max_incomplete_event_size == 16_384


@pytest.mark.parametrize(
    "kwargs",
    [
        {"retrieval_http_port": 0},
        {"retrieval_http_max_concurrency": 0},
        {"retrieval_http_backlog": 0},
        {"retrieval_http_keepalive_seconds": 0},
        {"retrieval_http_graceful_shutdown_seconds": 0},
        {"retrieval_http_h11_max_incomplete_event_size": 999},
    ],
)
def test_server_resource_profile_rejects_out_of_bounds_values(kwargs):
    with pytest.raises(ValidationError):
        Settings(**kwargs)


def test_shutdown_budget_defaults_and_container_default_are_consistent():
    settings = Settings()
    assert settings.retrieval_telemetry_force_flush_timeout_seconds == 2.5
    assert settings.retrieval_telemetry_shutdown_timeout_seconds == 3.5
    assert settings.retrieval_shutdown_safety_margin_seconds == 5
    assert settings.telemetry_cleanup_budget_seconds == 6
    assert settings.required_container_stop_grace_seconds == 26
    assert settings.retrieval_container_stop_grace_seconds is None
    assert Settings(retrieval_container_stop_grace_seconds=30)


def test_shutdown_budget_accepts_exact_boundary_and_local_standalone():
    settings = Settings(
        retrieval_http_graceful_shutdown_seconds=15,
        retrieval_container_stop_grace_seconds=26,
    )
    assert settings.required_container_stop_grace_seconds == 26
    # Local standalone does not require a container-only declaration.
    assert (
        Settings(
            retrieval_http_graceful_shutdown_seconds=120
        ).retrieval_container_stop_grace_seconds
        is None
    )


@pytest.mark.parametrize(
    "kwargs",
    [
        {"retrieval_container_stop_grace_seconds": 25.999},
        {
            "retrieval_http_graceful_shutdown_seconds": 120,
            "retrieval_container_stop_grace_seconds": 30,
        },
        {"retrieval_telemetry_force_flush_timeout_seconds": 0},
        {"retrieval_telemetry_force_flush_timeout_seconds": float("nan")},
        {"retrieval_telemetry_force_flush_timeout_seconds": "malformed"},
        {"retrieval_telemetry_shutdown_timeout_seconds": float("inf")},
        {"retrieval_shutdown_safety_margin_seconds": -0.1},
        {"retrieval_shutdown_safety_margin_seconds": float("nan")},
        {"retrieval_container_stop_grace_seconds": 0},
        {"retrieval_container_stop_grace_seconds": float("inf")},
    ],
)
def test_shutdown_budget_rejects_invalid_or_insufficient_configuration(kwargs):
    with pytest.raises(ValidationError):
        Settings(**kwargs)


def test_shutdown_budget_accepts_graceful_override_with_matching_container_budget():
    settings = Settings(
        retrieval_http_graceful_shutdown_seconds=120,
        retrieval_container_stop_grace_seconds=131,
    )
    assert settings.required_container_stop_grace_seconds == 131


def test_server_main_passes_default_options_to_uvicorn(monkeypatch):
    from app import server

    settings = Settings()
    calls = {}
    monkeypatch.setattr(server, "get_settings", lambda: settings)
    monkeypatch.setattr(server, "configure_logging", lambda _level: None)
    monkeypatch.setattr(
        server.uvicorn, "run", lambda app, **kwargs: calls.update(app=app, **kwargs)
    )

    server.main()

    assert calls == {
        "app": "app.main:app",
        "host": "127.0.0.1",
        "port": 8002,
        "workers": 1,
        "http": "h11",
        "h11_max_incomplete_event_size": 16_384,
        "limit_concurrency": 32,
        "backlog": 128,
        "timeout_keep_alive": 5,
        "timeout_graceful_shutdown": 15,
        "proxy_headers": False,
        "access_log": False,
        "server_header": False,
        "date_header": False,
        "use_colors": False,
        "log_config": None,
        "lifespan": "on",
    }


def test_server_main_uses_container_overrides(monkeypatch):
    from app import server

    settings = Settings(
        retrieval_http_host="0.0.0.0",
        retrieval_http_port=8123,
        retrieval_http_graceful_shutdown_seconds=120,
        retrieval_container_stop_grace_seconds=131,
    )
    calls = {}
    monkeypatch.setattr(server, "get_settings", lambda: settings)
    monkeypatch.setattr(server, "configure_logging", lambda _level: None)
    monkeypatch.setattr(
        server.uvicorn, "run", lambda app, **kwargs: calls.update(app=app, **kwargs)
    )

    server.main()

    assert calls["host"] == "0.0.0.0"
    assert calls["port"] == 8123
    assert calls["timeout_graceful_shutdown"] == 120


def test_server_main_fails_before_uvicorn_when_container_budget_is_invalid(monkeypatch):
    from app import server

    calls = []
    monkeypatch.setattr(
        server,
        "get_settings",
        lambda: Settings(
            retrieval_http_graceful_shutdown_seconds=120,
            retrieval_container_stop_grace_seconds=30,
        ),
    )
    monkeypatch.setattr(server, "configure_logging", lambda _level: None)
    monkeypatch.setattr(server.uvicorn, "run", lambda *args, **kwargs: calls.append((args, kwargs)))

    with pytest.raises(ValidationError):
        server.main()
    assert calls == []


@pytest.mark.parametrize(
    "endpoint",
    [
        "file:///tmp/trace",
        "http://",
        "https://user:password@otel.internal/v1/traces",
        "https://otel.internal/v1/traces?token=secret",
    ],
)
def test_invalid_otlp_endpoint_is_rejected(endpoint):
    with pytest.raises(ValidationError):
        Settings(otel_exporter_otlp_traces_endpoint=endpoint)


def test_shutdown_budget_is_loaded_from_compose_environment(monkeypatch):
    monkeypatch.setenv("RETRIEVAL_HTTP_GRACEFUL_SHUTDOWN_SECONDS", "15")
    monkeypatch.setenv("RETRIEVAL_TELEMETRY_FORCE_FLUSH_TIMEOUT_SECONDS", "2.5")
    monkeypatch.setenv("RETRIEVAL_TELEMETRY_SHUTDOWN_TIMEOUT_SECONDS", "3.5")
    monkeypatch.setenv("RETRIEVAL_SHUTDOWN_SAFETY_MARGIN_SECONDS", "5")
    monkeypatch.setenv("RETRIEVAL_CONTAINER_STOP_GRACE_SECONDS", "30")

    settings = Settings()

    assert settings.retrieval_container_stop_grace_seconds == 30
    assert settings.required_container_stop_grace_seconds == 26
