"""ChatService dependency cleanup and pipeline ownership tests."""

import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from starlette.requests import Request

from app.core.config import Settings
from app.dependencies import _session_cookie, get_tenant_authorization_client
from app.integrations.auth_actor_delegation.context import DelegationIssueContext
from app.integrations.tenant_authorization.errors import ChatAuthorizationError
from app.main import create_app
from app.services.chat_service import ChatService


@pytest.mark.asyncio
async def test_chat_service_closes_owned_pipeline_once(monkeypatch):
    import app.services.chat_service as chat_service_module

    pipeline = AsyncMock()
    monkeypatch.setattr(chat_service_module, "AIPipeline", lambda: pipeline)
    service = ChatService()

    await service.close()
    await service.close()

    pipeline.close.assert_awaited_once()


@pytest.mark.asyncio
async def test_chat_service_does_not_close_injected_shared_pipeline():
    pipeline = AsyncMock()
    service = ChatService(pipeline=pipeline, owns_pipeline=False)

    await service.close()
    await service.close()

    pipeline.close.assert_not_awaited()


@pytest.mark.asyncio
@pytest.mark.parametrize("request_fails", [False, True])
async def test_chat_service_dependency_closes_after_success_or_failure(
    monkeypatch, request_fails
):
    import app.api.controllers.chat_controller as controller

    service = AsyncMock()
    monkeypatch.setattr(controller, "ChatService", lambda **_kwargs: service)
    uow = AsyncMock()
    uow.conversations = AsyncMock()
    uow.messages = AsyncMock()
    request = Request(
        {
            "type": "http",
            "app": SimpleNamespace(state=SimpleNamespace()),
        }
    )
    delegation_context = DelegationIssueContext(
        tenant_id="tenant-1",
        course_id="course-1",
        actor_user_id="actor-1",
        request_id="request-1",
        session_cookie="tokenAdmin=test",
        csrf_token="test-csrf",
    )
    dependency = controller.get_chat_service(
        request, delegation_context=delegation_context, uow=uow
    )
    assert await anext(dependency) is service

    if request_fails:
        with pytest.raises(RuntimeError, match="endpoint failed"):
            await dependency.athrow(RuntimeError("endpoint failed"))
    else:
        with pytest.raises(StopAsyncIteration):
            await anext(dependency)

    service.close.assert_awaited_once()


def valid_auth_settings() -> Settings:
    return Settings(
        AUTH_SERVICE_URL="https://auth.internal",
        CHAT_TO_RETRIEVAL_SERVICE_TOKEN="r" * 40,
        TENANT_SERVICE_URL="https://tenant.internal",
        CHAT_SERVICE_TOKEN="t" * 40,
        TENANT_AUTHORIZATION_TIMEOUT_SECONDS=2.5,
        CORS_ORIGINS=["http://localhost:3000"],
    )


class FakeTenantHttpClient:
    def __init__(self) -> None:
        self.aclose = AsyncMock()


@pytest.mark.asyncio
async def test_lifespan_owns_and_closes_tenant_http_and_mongo_once(monkeypatch):
    from app import main

    mongo_start = AsyncMock()
    mongo_close = AsyncMock()
    tenant_http = FakeTenantHttpClient()
    monkeypatch.setattr(main, "initialize_database", mongo_start)
    monkeypatch.setattr(main, "close_database", mongo_close)
    monkeypatch.setattr(main.httpx, "AsyncClient", lambda **_kwargs: tenant_http)
    app = create_app(valid_auth_settings())

    async with app.router.lifespan_context(app):
        assert app.state.tenant_authorization_client is not None
        assert app.state.tenant_authorization_client._http_client is tenant_http
        assert app.state.auth_actor_delegation_client is not None
        assert (
            app.state.auth_actor_delegation_client.base_url == "https://auth.internal"
        )
        assert app.state.retrieval_client is not None
        assert app.state.retrieval_client.service_http_client._token == "r" * 40
        assert app.state.llm_provider is not None

    assert app.state.tenant_authorization_client is None
    assert app.state.auth_actor_delegation_client is None
    assert app.state.retrieval_client is None
    assert app.state.llm_provider is None
    mongo_start.assert_awaited_once()
    tenant_http.aclose.assert_awaited_once()
    mongo_close.assert_awaited_once()


@pytest.mark.asyncio
async def test_lifespan_closes_mongo_after_tenant_client_construction_failure(
    monkeypatch,
):
    from app import main

    mongo_start = AsyncMock()
    mongo_close = AsyncMock()

    def fail_http_client(**_kwargs):
        raise RuntimeError("tenant HTTP client construction failed")

    monkeypatch.setattr(main, "initialize_database", mongo_start)
    monkeypatch.setattr(main, "close_database", mongo_close)
    monkeypatch.setattr(main.httpx, "AsyncClient", fail_http_client)
    app = create_app(valid_auth_settings())

    with pytest.raises(RuntimeError, match="construction failed"):
        async with app.router.lifespan_context(app):
            pytest.fail("startup should fail before serving")

    mongo_start.assert_awaited_once()
    mongo_close.assert_awaited_once()
    assert app.state.tenant_authorization_client is None


@pytest.mark.asyncio
async def test_lifespan_attempts_mongo_cleanup_when_tenant_cleanup_fails(monkeypatch):
    from app import main

    mongo_start = AsyncMock()
    mongo_close = AsyncMock()
    tenant_http = FakeTenantHttpClient()
    tenant_http.aclose.side_effect = RuntimeError("tenant close failed")
    monkeypatch.setattr(main, "initialize_database", mongo_start)
    monkeypatch.setattr(main, "close_database", mongo_close)
    monkeypatch.setattr(main.httpx, "AsyncClient", lambda **_kwargs: tenant_http)
    app = create_app(valid_auth_settings())

    with pytest.raises(RuntimeError, match="tenant close failed"):
        async with app.router.lifespan_context(app):
            pass

    tenant_http.aclose.assert_awaited_once()
    mongo_close.assert_awaited_once()


@pytest.mark.asyncio
async def test_lifespan_preserves_cancellation_and_attempts_all_cleanup(monkeypatch):
    from app import main

    mongo_start = AsyncMock()
    mongo_close = AsyncMock()
    tenant_http = FakeTenantHttpClient()
    monkeypatch.setattr(main, "initialize_database", mongo_start)
    monkeypatch.setattr(main, "close_database", mongo_close)
    monkeypatch.setattr(main.httpx, "AsyncClient", lambda **_kwargs: tenant_http)
    app = create_app(valid_auth_settings())
    entered = asyncio.Event()

    async def run_lifespan():
        async with app.router.lifespan_context(app):
            entered.set()
            await asyncio.Future()

    task = asyncio.create_task(run_lifespan())
    await entered.wait()
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task

    tenant_http.aclose.assert_awaited_once()
    mongo_close.assert_awaited_once()
    assert app.state.tenant_authorization_client is None


@pytest.mark.asyncio
async def test_lifespan_mongo_start_failure_does_not_close_uninitialized_resources(
    monkeypatch,
):
    from app import main

    mongo_start = AsyncMock(side_effect=RuntimeError("mongo startup failed"))
    mongo_close = AsyncMock()
    http_factory = AsyncMock()
    monkeypatch.setattr(main, "initialize_database", mongo_start)
    monkeypatch.setattr(main, "close_database", mongo_close)
    monkeypatch.setattr(main.httpx, "AsyncClient", http_factory)
    app = create_app(valid_auth_settings())

    with pytest.raises(RuntimeError, match="mongo startup failed"):
        async with app.router.lifespan_context(app):
            pytest.fail("Mongo startup should fail before HTTP setup")

    mongo_close.assert_not_awaited()
    http_factory.assert_not_called()
    assert app.state.tenant_authorization_client is None


@pytest.mark.asyncio
async def test_lifespan_keeps_primary_error_and_attempts_both_cleanup_failures(
    monkeypatch,
):
    from app import main

    mongo_start = AsyncMock()
    mongo_close = AsyncMock(side_effect=RuntimeError("mongo close failed"))
    tenant_http = FakeTenantHttpClient()
    tenant_http.aclose.side_effect = RuntimeError("tenant close failed")
    monkeypatch.setattr(main, "initialize_database", mongo_start)
    monkeypatch.setattr(main, "close_database", mongo_close)
    monkeypatch.setattr(main.httpx, "AsyncClient", lambda **_kwargs: tenant_http)
    app = create_app(valid_auth_settings())

    with pytest.raises(RuntimeError, match="original request failure") as caught:
        async with app.router.lifespan_context(app):
            raise RuntimeError("original request failure")

    assert len(caught.value.__notes__) == 2
    assert all("RuntimeError" in note for note in caught.value.__notes__)
    tenant_http.aclose.assert_awaited_once()
    mongo_close.assert_awaited_once()


@pytest.mark.asyncio
async def test_lifespan_reports_additional_cleanup_failure_after_attempting_both(
    monkeypatch,
):
    from app import main

    mongo_start = AsyncMock()
    mongo_close = AsyncMock(side_effect=RuntimeError("mongo close failed"))
    tenant_http = FakeTenantHttpClient()
    tenant_http.aclose.side_effect = RuntimeError("tenant close failed")
    monkeypatch.setattr(main, "initialize_database", mongo_start)
    monkeypatch.setattr(main, "close_database", mongo_close)
    monkeypatch.setattr(main.httpx, "AsyncClient", lambda **_kwargs: tenant_http)
    app = create_app(valid_auth_settings())

    with pytest.raises(RuntimeError, match="tenant close failed") as caught:
        async with app.router.lifespan_context(app):
            pass

    assert any(
        "Additional resource cleanup failure" in note for note in caught.value.__notes__
    )
    tenant_http.aclose.assert_awaited_once()
    mongo_close.assert_awaited_once()


def test_tenant_client_dependency_borrows_app_client_and_fails_if_absent():
    tenant_client = object()
    request = SimpleNamespace(
        app=SimpleNamespace(
            state=SimpleNamespace(tenant_authorization_client=tenant_client)
        )
    )
    assert get_tenant_authorization_client(request) is tenant_client

    request.app.state.tenant_authorization_client = None
    with pytest.raises(ChatAuthorizationError) as caught:
        get_tenant_authorization_client(request)
    assert caught.value.status_code == 503


def test_session_cookie_rejects_line_breaks_before_forwarding():
    request = SimpleNamespace(
        headers=SimpleNamespace(get=lambda _name, _default="": "tokenAdmin=bad\rvalue")
    )
    with pytest.raises(ChatAuthorizationError) as caught:
        _session_cookie(request)
    assert caught.value.status_code == 400
