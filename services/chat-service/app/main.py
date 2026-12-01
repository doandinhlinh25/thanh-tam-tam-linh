"""Main FastAPI application entry point for Chat Service."""

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.error_handlers import register_error_handlers
from app.api.middleware.request_id import RequestIdMiddleware
from app.api.middleware.request_logging import RequestLoggingMiddleware
from app.api.router import api_router
from app.core.config import Settings, get_settings
from app.integrations.database.session import close_database, initialize_database
from app.integrations.tenant_authorization.client import TenantAuthorizationClient


def create_app(settings_override: Settings | None = None) -> FastAPI:
    """Create the app and own its MongoDB and Tenant HTTP resources.

    :param settings_override: Optional settings instance used by isolated tests.
    :returns: A configured FastAPI application.
    """
    app_settings = settings_override or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        app_settings.validate_chat_authorization()
        mongo_initialized = False
        tenant_http: httpx.AsyncClient | None = None
        primary_error: BaseException | None = None
        app.state.tenant_authorization_client = None
        try:
            await initialize_database()
            mongo_initialized = True
            tenant_http = httpx.AsyncClient(
                timeout=app_settings.TENANT_AUTHORIZATION_TIMEOUT_SECONDS,
                follow_redirects=False,
            )
            app.state.tenant_authorization_client = TenantAuthorizationClient(
                base_url=app_settings.TENANT_SERVICE_URL,
                service_token=app_settings.CHAT_SERVICE_TOKEN.get_secret_value(),
                http_client=tenant_http,
            )
            yield
        except BaseException as exc:
            # Re-raise cancellation and startup/request failures unchanged after cleanup.
            primary_error = exc
            raise
        finally:
            app.state.tenant_authorization_client = None
            cleanup_errors: list[BaseException] = []
            if tenant_http is not None:
                try:
                    await tenant_http.aclose()
                except asyncio.CancelledError as exc:
                    cleanup_errors.append(exc)
                except Exception as exc:  # noqa: BLE001 - continue closing owned resources.
                    cleanup_errors.append(exc)
            if mongo_initialized:
                try:
                    await close_database()
                except asyncio.CancelledError as exc:
                    cleanup_errors.append(exc)
                except Exception as exc:  # noqa: BLE001 - continue closing owned resources.
                    cleanup_errors.append(exc)
            if cleanup_errors:
                if primary_error is not None:
                    for cleanup_error in cleanup_errors:
                        primary_error.add_note(
                            f"Resource cleanup also failed: {type(cleanup_error).__name__}"
                        )
                else:
                    cleanup_error = cleanup_errors[0]
                    for additional_error in cleanup_errors[1:]:
                        cleanup_error.add_note(
                            f"Additional resource cleanup failure: {type(additional_error).__name__}"
                        )
                    raise cleanup_error

    app = FastAPI(
        title=app_settings.APP_NAME,
        version="0.1.0",
        docs_url="/docs",
        redoc_url="/redoc",
        lifespan=lifespan,
    )
    app.state.settings = app_settings
    if settings_override is not None:
        app.dependency_overrides[get_settings] = lambda: app_settings

    app.add_middleware(
        CORSMiddleware,
        allow_origins=app_settings.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
        allow_headers=[
            "Content-Type",
            "X-Tenant-Id",
            "X-User-Id",
            "X-CSRF-Token",
            "X-Request-ID",
        ],
    )

    app.add_middleware(RequestIdMiddleware)
    app.add_middleware(RequestLoggingMiddleware)
    register_error_handlers(app)
    app.include_router(api_router)
    return app


app = create_app()
