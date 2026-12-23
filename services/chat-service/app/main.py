"""Main FastAPI application entry point for Chat Service."""

import asyncio
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.ai.llm.factory import LLMFactory
from app.ai.retrieval.client import RetrievalClient
from app.api.error_handlers import register_error_handlers
from app.api.middleware.body_limit import RequestBodyLimitMiddleware
from app.api.middleware.request_id import RequestIdMiddleware
from app.api.middleware.request_logging import RequestLoggingMiddleware
from app.api.router import api_router
from app.core.config import Settings, get_settings
from app.integrations.auth_actor_delegation.client import AuthActorDelegationClient
from app.integrations.database.session import close_database, initialize_database
from app.integrations.document_final_authority import DocumentFinalAuthorityVerifier
from app.integrations.tenant_authorization.client import TenantAuthorizationClient

_CLEANUP_TIMEOUT_SECONDS = 5.0


async def _close_owned_resources(
    resources: list[tuple[str, Callable[[], Awaitable[None]]]],
) -> tuple[list[tuple[str, BaseException]], asyncio.CancelledError | None]:
    """Attempt bounded cleanup for every app-owned resource in list order."""
    loop = asyncio.get_running_loop()
    deadline = loop.time() + _CLEANUP_TIMEOUT_SECONDS
    errors: list[tuple[str, BaseException]] = []
    cancellation: asyncio.CancelledError | None = None
    per_resource_budget = _CLEANUP_TIMEOUT_SECONDS / max(1, len(resources))
    for name, close in resources:
        remaining = deadline - loop.time()
        if remaining <= 0:
            errors.append((name, TimeoutError("cleanup budget exhausted")))
            continue
        try:
            async with asyncio.timeout(min(per_resource_budget, remaining)):
                await close()
        except asyncio.CancelledError as exc:
            cancellation = cancellation or exc
            errors.append((name, exc))
        except Exception as exc:  # noqa: BLE001 - continue closing owned resources.
            errors.append((name, exc))
    return errors, cancellation


def create_app(settings_override: Settings | None = None) -> FastAPI:
    """Create the app and own its MongoDB, Auth, Tenant, Retrieval and LLM resources.

    :param settings_override: Optional settings instance used by isolated tests.
    :returns: A configured FastAPI application.
    """
    app_settings = settings_override or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        app_settings.validate_chat_authorization()
        mongo_initialized = False
        tenant_http: httpx.AsyncClient | None = None
        auth_client: AuthActorDelegationClient | None = None
        retrieval_client: RetrievalClient | None = None
        final_verifier: DocumentFinalAuthorityVerifier | None = None
        llm_provider = None
        primary_error: BaseException | None = None
        app.state.tenant_authorization_client = None
        app.state.auth_actor_delegation_client = None
        app.state.retrieval_client = None
        app.state.llm_provider = None
        app.state.final_authority_verifier = None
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
            auth_client = AuthActorDelegationClient(
                base_url=app_settings.AUTH_SERVICE_URL,
                service_token=app_settings.CHAT_SERVICE_TOKEN.get_secret_value(),
            )
            retrieval_client = RetrievalClient(settings=app_settings)
            llm_provider = LLMFactory.get_chat_provider(app_settings)
            app.state.auth_actor_delegation_client = auth_client
            app.state.retrieval_client = retrieval_client
            app.state.llm_provider = llm_provider
            if app_settings.CHAT_REQUIRE_FINAL_AUTHORITY:
                final_verifier = DocumentFinalAuthorityVerifier(
                    base_url=app_settings.DOCUMENT_SERVICE_URL,
                    service_token=app_settings.CHAT_TO_DOCUMENT_SERVICE_TOKEN.get_secret_value(),
                    auth_client=auth_client,
                    timeout=app_settings.DOCUMENT_FINAL_AUTHORITY_TIMEOUT_SECONDS,
                )
                app.state.final_authority_verifier = final_verifier
            yield
        except BaseException as exc:
            # Preserve startup, request, and cancellation errors through cleanup.
            primary_error = exc
            raise
        finally:
            app.state.tenant_authorization_client = None
            app.state.auth_actor_delegation_client = None
            app.state.retrieval_client = None
            app.state.llm_provider = None
            app.state.final_authority_verifier = None
            resources: list[tuple[str, Callable[[], Awaitable[None]]]] = []
            if final_verifier is not None:
                resources.append(
                    ("Document final authority client", final_verifier.close)
                )
            if llm_provider is not None:
                resources.append(("LLM provider", llm_provider.aclose))
            if retrieval_client is not None:
                resources.append(("Retrieval client", retrieval_client.close))
            if auth_client is not None:
                resources.append(("Auth actor delegation client", auth_client.close))
            if tenant_http is not None:
                resources.append(("Tenant HTTP client", tenant_http.aclose))
            if mongo_initialized:
                resources.append(("MongoDB client", close_database))
            cleanup_errors, cleanup_cancellation = await _close_owned_resources(
                resources
            )
            if cleanup_cancellation is not None and primary_error is None:
                primary_error = cleanup_cancellation
            if cleanup_errors:
                if primary_error is not None:
                    for resource, cleanup_error in cleanup_errors:
                        primary_error.add_note(
                            f"{resource} cleanup also failed: {type(cleanup_error).__name__}"
                        )
                else:
                    first_error = cleanup_errors[0][1]
                    for resource, additional_error in cleanup_errors[1:]:
                        first_error.add_note(
                            "Additional resource cleanup failure "
                            f"({resource}): {type(additional_error).__name__}"
                        )
                    if cleanup_cancellation is not None:
                        cleanup_cancellation.add_note(
                            f"Additional cleanup failures: {len(cleanup_errors)}"
                        )
                        raise cleanup_cancellation
                    raise first_error
            if (
                primary_error is cleanup_cancellation
                and cleanup_cancellation is not None
            ):
                raise cleanup_cancellation

    is_production = str(app_settings.APP_ENV).strip().lower() == "production"
    app = FastAPI(
        title=app_settings.APP_NAME,
        version="0.1.0",
        docs_url=None if is_production else "/docs",
        redoc_url=None if is_production else "/redoc",
        openapi_url=None if is_production else "/openapi.json",
        lifespan=lifespan,
    )
    app.state.settings = app_settings
    if settings_override is not None:
        app.dependency_overrides[get_settings] = lambda: app_settings

    app.add_middleware(
        CORSMiddleware,
        allow_origins=app_settings.CORS_ORIGINS,
        allow_credentials=True,
        expose_headers=["Content-Disposition"],
        allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=[
            "Content-Type",
            # X-Tenant-Id is only a tenant selector; identity comes from the
            # Tenant authorization response, never from client headers.
            "X-Tenant-Id",
            "X-CSRF-Token",
            "X-Request-ID",
            "Idempotency-Key",
        ],
    )

    app.add_middleware(
        RequestBodyLimitMiddleware,
        max_body_bytes=app_settings.MAX_REQUEST_BODY_BYTES,
    )
    app.add_middleware(RequestIdMiddleware)
    app.add_middleware(RequestLoggingMiddleware)
    register_error_handlers(app)
    app.include_router(api_router)
    return app


app = create_app()
