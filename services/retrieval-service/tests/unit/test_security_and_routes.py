import pytest
from httpx import ASGITransport, AsyncClient

from app.api.routes.retrieval import _map_verification_error
from app.core.config import Settings, get_settings
from app.core.delegated_actor_context import (
    ActorContextVerificationError,
    VerificationFailure,
)
from app.core.errors import (
    AccessDeniedError,
    ActorVerificationUnavailableError,
    RetrievalUnavailableError,
    UpstreamInvalidResponseError,
    UpstreamTimeoutError,
)
from app.core.tenant_actor_verifier import TenantActorContextVerifier
from app.main import create_app

TEST_SERVICE_TOKEN = "local-test-chat-to-retrieval-token-0001"
TEST_PROOF = "ad1_" + "A" * 43


@pytest.mark.parametrize(
    "failure,expected_type",
    [
        (VerificationFailure.MISSING_PROOF, AccessDeniedError),
        (VerificationFailure.AUTHORITY_INVALID_RESPONSE, UpstreamInvalidResponseError),
        (VerificationFailure.AUTHORITY_UNAVAILABLE, RetrievalUnavailableError),
        (VerificationFailure.AUTHORITY_TIMEOUT, UpstreamTimeoutError),
        (VerificationFailure.INVALID_DEADLINE, UpstreamTimeoutError),
    ],
)
def test_tenant_verification_failure_mapping_is_typed_and_fail_closed(failure, expected_type):
    mapped = _map_verification_error(ActorContextVerificationError(failure))
    assert type(mapped) is expected_type


def test_unknown_verification_failure_maps_to_unavailable():
    class UnknownFailure:
        kind = "unknown"

    assert type(_map_verification_error(UnknownFailure())) is ActorVerificationUnavailableError


async def test_liveness_is_independent_of_auth_and_actor_state(client):
    response = await client.get("/health/live")
    assert response.status_code == 200
    assert response.json() == {"status": "live"}


async def test_internal_metrics_scrape_is_exposed_without_counting_itself(client):
    first = await client.get("/internal/metrics")
    second = await client.get("/internal/metrics")
    assert first.status_code == second.status_code == 200
    assert "text/plain" in first.headers["content-type"]
    assert "retrieval_http_requests_total" in first.text
    assert 'route="/internal/metrics"' not in second.text


async def test_readiness_fails_closed_without_actor_verifier(client):
    response = await client.get("/health/ready")
    assert response.status_code == 503
    assert response.json()["error"]["errorCode"] == "ACTOR_VERIFICATION_UNAVAILABLE"


class AvailableActorVerifier:
    @property
    def is_available(self):
        return True

    async def verify(self, claims):
        raise AssertionError("readiness must not verify an actor")


async def test_readiness_stays_blocked_until_retrieval_backend_exists():
    async with AsyncClient(
        transport=ASGITransport(app=create_app(actor_context_verifier=AvailableActorVerifier())),
        base_url="http://retrieval.test",
    ) as client:
        response = await client.get("/health/ready")
    assert response.status_code == 503
    assert response.json()["error"]["errorCode"] == "DEPENDENCY_UNAVAILABLE"


async def test_default_activation_stays_blocked_when_only_urls_and_tokens_exist(monkeypatch):
    import app.api.routes.health as health_module
    import app.main as application_module

    settings = Settings(
        chat_to_retrieval_service_token="c" * 40,
        tenant_base_url="http://tenant.internal",
        retrieval_to_tenant_token="t" * 40,
        document_base_url="http://document.internal",
        retrieval_to_document_token="d" * 40,
    )
    monkeypatch.setattr(application_module, "get_settings", lambda: settings)
    monkeypatch.setattr(health_module, "get_settings", lambda: settings)
    app = create_app()
    app.dependency_overrides[get_settings] = lambda: settings

    async with app.router.lifespan_context(app):
        assert app.state.runtime_configured is False
        assert app.state.retrieval_service is None
        assert isinstance(app.state.actor_context_verifier, TenantActorContextVerifier)
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://retrieval.test"
        ) as client:
            response = await client.get("/health/ready")

    assert response.status_code == 503
    assert response.json()["error"]["errorCode"] == "DEPENDENCY_UNAVAILABLE"


@pytest.mark.parametrize("token_value", [None, ""])
async def test_unconfigured_service_credential_fails_closed(monkeypatch, token_value):
    if token_value is None:
        monkeypatch.delenv("CHAT_TO_RETRIEVAL_SERVICE_TOKEN", raising=False)
    else:
        monkeypatch.setenv("CHAT_TO_RETRIEVAL_SERVICE_TOKEN", token_value)
    get_settings.cache_clear()
    async with AsyncClient(
        transport=ASGITransport(app=create_app()),
        base_url="http://retrieval.test",
    ) as client:
        response = await client.post(
            "/internal/v1/retrieval/search",
            json={
                "request_id": "req-1",
                "scope": "course_only",
                "tenant_id": "tenant-1",
                "course_id": "course-1",
                "actor_user_id": "user-1",
                "action": "chat:ask",
                "query": "Question",
                "pipeline_variant": "A",
            },
        )
    assert response.status_code == 503
    assert response.json()["error"]["errorCode"] == "SERVICE_AUTH_UNAVAILABLE"
    get_settings.cache_clear()


async def test_missing_service_bearer_returns_401(client, valid_request):
    response = await client.post("/internal/v1/retrieval/search", json=valid_request)
    assert response.status_code == 401
    assert response.json()["error"]["errorCode"] == "SERVICE_UNAUTHENTICATED"


async def test_malformed_or_wrong_service_bearer_returns_401(client, valid_request):
    for authorization in ("Basic credentials", "Bearer wrong-service-token"):
        response = await client.post(
            "/internal/v1/retrieval/search",
            json=valid_request,
            headers={"Authorization": authorization},
        )
        assert response.status_code == 401
        assert response.json()["error"]["errorCode"] == "SERVICE_UNAUTHENTICATED"


class CountingActorVerifier:
    def __init__(self):
        self.calls = 0

    @property
    def is_available(self):
        return True

    async def verify(self, _requested, _transport, *, deadline):
        self.calls += 1
        raise ActorVerificationUnavailableError()


@pytest.mark.parametrize(
    "authorization_values",
    [
        [f"Bearer {TEST_SERVICE_TOKEN}", "Bearer invalid-duplicate-token"],
        ["Bearer invalid-duplicate-token", f"Bearer {TEST_SERVICE_TOKEN}"],
        [f"Bearer {TEST_SERVICE_TOKEN}", f"Bearer {TEST_SERVICE_TOKEN}"],
        ["Bearer invalid-duplicate-token", "Bearer invalid-duplicate-token"],
        [
            f"Bearer {TEST_SERVICE_TOKEN}",
            "Bearer invalid-duplicate-token",
            "Basic third-value",
        ],
    ],
)
async def test_duplicate_authorization_headers_are_rejected_before_actor_verification(
    valid_request, authorization_values
):
    verifier = CountingActorVerifier()
    async with AsyncClient(
        transport=ASGITransport(app=create_app(actor_context_verifier=verifier)),
        base_url="http://retrieval.test",
    ) as client:
        response = await client.post(
            "/internal/v1/retrieval/search",
            json=valid_request,
            headers=[("Authorization", value) for value in authorization_values],
        )

    assert response.status_code == 401
    assert response.json()["error"]["errorCode"] == "SERVICE_UNAUTHENTICATED"
    assert verifier.calls == 0
    assert TEST_SERVICE_TOKEN not in response.text
    assert "invalid-duplicate-token" not in response.text


async def test_duplicate_authorization_header_names_are_case_insensitive(valid_request):
    verifier = CountingActorVerifier()
    async with AsyncClient(
        transport=ASGITransport(app=create_app(actor_context_verifier=verifier)),
        base_url="http://retrieval.test",
    ) as client:
        response = await client.post(
            "/internal/v1/retrieval/search",
            json=valid_request,
            headers=[
                (b"Authorization", f"Bearer {TEST_SERVICE_TOKEN}".encode()),
                (b"aUtHoRiZaTiOn", b"Bearer another-invalid-token"),
            ],
        )

    assert response.status_code == 401
    assert response.json()["error"]["errorCode"] == "SERVICE_UNAUTHENTICATED"
    assert verifier.calls == 0
    assert TEST_SERVICE_TOKEN not in response.text


async def test_unconfigured_service_auth_still_returns_503_for_duplicate_headers(
    monkeypatch, valid_request
):
    monkeypatch.delenv("CHAT_TO_RETRIEVAL_SERVICE_TOKEN", raising=False)
    get_settings.cache_clear()
    async with AsyncClient(
        transport=ASGITransport(app=create_app()),
        base_url="http://retrieval.test",
    ) as client:
        response = await client.post(
            "/internal/v1/retrieval/search",
            json=valid_request,
            headers=[
                ("Authorization", f"Bearer {TEST_SERVICE_TOKEN}"),
                ("authorization", "Bearer another-invalid-token"),
            ],
        )
    get_settings.cache_clear()

    assert response.status_code == 503
    assert response.json()["error"]["errorCode"] == "SERVICE_AUTH_UNAVAILABLE"
    assert TEST_SERVICE_TOKEN not in response.text


@pytest.mark.parametrize(
    "ambiguous_token",
    [
        f"{TEST_SERVICE_TOKEN}, Bearer {TEST_SERVICE_TOKEN}",
        f"{TEST_SERVICE_TOKEN} {TEST_SERVICE_TOKEN}",
    ],
)
async def test_combined_bearer_values_are_rejected_even_if_configured(
    monkeypatch, valid_request, ambiguous_token
):
    get_settings.cache_clear()
    verifier = CountingActorVerifier()
    async with AsyncClient(
        transport=ASGITransport(app=create_app(actor_context_verifier=verifier)),
        base_url="http://retrieval.test",
    ) as client:
        response = await client.post(
            "/internal/v1/retrieval/search",
            json=valid_request,
            headers={"Authorization": f"Bearer {ambiguous_token}"},
        )
    get_settings.cache_clear()

    assert response.status_code == 401
    assert response.json()["error"]["errorCode"] == "SERVICE_UNAUTHENTICATED"
    assert verifier.calls == 0
    assert ambiguous_token not in response.text


async def test_valid_service_bearer_still_fails_closed_for_actor_verification(
    client, valid_request, service_headers
):
    response = await client.post(
        "/internal/v1/retrieval/search",
        json=valid_request,
        headers={**service_headers, "X-Actor-Delegation": TEST_PROOF},
    )
    assert response.status_code == 503
    assert response.json()["error"]["errorCode"] == "ACTOR_VERIFICATION_UNAVAILABLE"
    assert response.json()["data"] is None


@pytest.mark.parametrize(
    "proof_headers",
    [
        [],
        [("X-Actor-Delegation", "malformed-proof")],
        [("X-Actor-Delegation", TEST_PROOF), ("x-actor-delegation", TEST_PROOF)],
    ],
)
async def test_missing_malformed_or_duplicate_actor_proof_is_denied_before_verifier(
    valid_request, proof_headers
):
    verifier = CountingActorVerifier()
    async with AsyncClient(
        transport=ASGITransport(app=create_app(actor_context_verifier=verifier)),
        base_url="http://retrieval.test",
    ) as client:
        response = await client.post(
            "/internal/v1/retrieval/search",
            json=valid_request,
            headers=[("Authorization", f"Bearer {TEST_SERVICE_TOKEN}"), *proof_headers],
        )
    assert response.status_code == 403
    assert response.json()["error"]["errorCode"] == "ACCESS_DENIED"
    assert verifier.calls == 0
    assert TEST_PROOF not in response.text


async def test_forged_actor_fields_never_authorize_or_return_evidence(
    client, valid_request, service_headers
):
    valid_request.update(
        tenant_id="507f1f77bcf86cd799439021",
        course_id="507f1f77bcf86cd799439022",
        actor_user_id="507f1f77bcf86cd799439023",
    )
    response = await client.post(
        "/internal/v1/retrieval/search",
        json=valid_request,
        headers={**service_headers, "X-Actor-Delegation": TEST_PROOF},
    )
    assert response.status_code == 503
    assert response.json()["error"]["errorCode"] == "ACTOR_VERIFICATION_UNAVAILABLE"
    assert response.json()["data"] is None
    assert "507f1f77bcf86cd79943902" not in response.text


async def test_parseable_invalid_request_maps_to_422(client, valid_request, service_headers):
    valid_request["scope"] = "combined"
    response = await client.post(
        "/internal/v1/retrieval/search",
        json=valid_request,
        headers=service_headers,
    )
    assert response.status_code == 422
    payload = response.json()
    assert payload["error"]["errorCode"] == "REQUEST_VALIDATION_FAILED"
    assert "input" not in response.text
    assert "combined" not in response.text


async def test_explicit_null_k_maps_to_422(client, valid_request, service_headers):
    valid_request["candidate_k"] = None
    response = await client.post(
        "/internal/v1/retrieval/search",
        json=valid_request,
        headers=service_headers,
    )
    assert response.status_code == 422
    assert response.json()["error"]["errorCode"] == "REQUEST_VALIDATION_FAILED"


async def test_parseable_invalid_body_checks_auth_before_model_validation(client, valid_request):
    valid_request["scope"] = "combined"
    response = await client.post("/internal/v1/retrieval/search", json=valid_request)
    assert response.status_code == 401
    assert response.json()["error"]["errorCode"] == "SERVICE_UNAUTHENTICATED"


async def test_malformed_json_maps_to_400_before_auth_dependency(client):
    response = await client.post(
        "/internal/v1/retrieval/search",
        content="{",
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 400
    assert response.json()["error"]["errorCode"] == "INVALID_JSON"


async def test_error_responses_do_not_echo_credentials_or_query(client, valid_request):
    secret = "local-test-chat-to-retrieval-token-0001"
    valid_request["query"] = "sensitive query that must not echo"
    response = await client.post(
        "/internal/v1/retrieval/search",
        json=valid_request,
        headers={"Authorization": f"Bearer {secret}", "X-Actor-Delegation": TEST_PROOF},
    )
    assert response.status_code == 503
    assert secret not in response.text
    assert "sensitive query that must not echo" not in response.text


async def test_interactive_api_docs_are_disabled():
    async with AsyncClient(
        transport=ASGITransport(app=create_app()),
        base_url="http://retrieval.test",
    ) as client:
        assert (await client.get("/docs")).status_code == 404
        assert (await client.get("/redoc")).status_code == 404
        assert (await client.get("/openapi.json")).status_code == 404


class DenyingActorVerifier:
    @property
    def is_available(self):
        return True

    async def verify(self, requested, transport, *, deadline):
        raise AccessDeniedError()


async def test_verified_actor_denial_maps_to_403(valid_request, service_headers):
    async with AsyncClient(
        transport=ASGITransport(app=create_app(actor_context_verifier=DenyingActorVerifier())),
        base_url="http://retrieval.test",
    ) as client:
        response = await client.post(
            "/internal/v1/retrieval/search",
            json=valid_request,
            headers={**service_headers, "X-Actor-Delegation": TEST_PROOF},
        )
    assert response.status_code == 403
    assert response.json()["error"]["errorCode"] == "ACCESS_DENIED"


async def test_invalid_verifier_result_is_a_sanitized_upstream_error(
    valid_request, service_headers
):
    class InvalidVerifier:
        is_available = True

        async def verify(self, _requested, _transport, *, deadline):
            return object()

    async with AsyncClient(
        transport=ASGITransport(app=create_app(actor_context_verifier=InvalidVerifier())),
        base_url="http://retrieval.test",
    ) as client:
        response = await client.post(
            "/internal/v1/retrieval/search",
            json=valid_request,
            headers={**service_headers, "X-Actor-Delegation": TEST_PROOF},
        )
    assert response.status_code == 502
    assert response.json()["error"]["errorCode"] == "UPSTREAM_INVALID_RESPONSE"


async def test_unexpected_verifier_error_is_sanitized(valid_request, service_headers):
    class CrashingVerifier:
        is_available = True

        async def verify(self, _requested, _transport, *, deadline):
            raise RuntimeError("synthetic private detail")

    async with AsyncClient(
        transport=ASGITransport(
            app=create_app(actor_context_verifier=CrashingVerifier()),
            raise_app_exceptions=False,
        ),
        base_url="http://retrieval.test",
    ) as client:
        response = await client.post(
            "/internal/v1/retrieval/search",
            json=valid_request,
            headers={**service_headers, "X-Actor-Delegation": TEST_PROOF},
        )
    assert response.status_code == 500
    assert "synthetic private detail" not in response.text


async def test_inconsistent_request_budget_fails_before_verifier(valid_request, service_headers):
    verifier = CountingActorVerifier()
    app = create_app(actor_context_verifier=verifier)
    app.state.settings.retrieval_total_timeout_seconds = 0.5
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://retrieval.test"
    ) as client:
        response = await client.post(
            "/internal/v1/retrieval/search",
            json=valid_request,
            headers={**service_headers, "X-Actor-Delegation": TEST_PROOF},
        )
    assert response.status_code == 504
    assert response.json()["error"]["errorCode"] == "UPSTREAM_TIMEOUT"
    assert verifier.calls == 0


async def test_unexpected_exception_returns_sanitized_common_500_envelope():
    app = create_app()

    async def raise_unexpected_exception():
        raise RuntimeError("SENSITIVE_TEST_SENTINEL")

    app.add_api_route("/__test/unexpected", raise_unexpected_exception, methods=["GET"])
    async with AsyncClient(
        transport=ASGITransport(app=app, raise_app_exceptions=False),
        base_url="http://retrieval.test",
    ) as client:
        response = await client.get("/__test/unexpected")

    assert response.status_code == 500
    payload = response.json()
    assert payload["successful"] is False
    assert payload["data"] is None
    assert payload["error"] == {
        "errorCode": "INTERNAL_ERROR",
        "errorMessage": "The retrieval request could not be completed.",
        "fieldErrors": {},
    }
    assert "SENSITIVE_TEST_SENTINEL" not in response.text
    assert "Traceback" not in response.text


async def test_valid_padded_token68_reaches_actor_verifier(monkeypatch, valid_request):
    token = "Token._~+/" * 3 + "=="
    monkeypatch.setenv("CHAT_TO_RETRIEVAL_SERVICE_TOKEN", token)
    get_settings.cache_clear()
    verifier = CountingActorVerifier()
    async with AsyncClient(
        transport=ASGITransport(app=create_app(actor_context_verifier=verifier)),
        base_url="http://retrieval.test",
    ) as client:
        response = await client.post(
            "/internal/v1/retrieval/search",
            json=valid_request,
            headers={"Authorization": f"Bearer {token}", "X-Actor-Delegation": TEST_PROOF},
        )
    get_settings.cache_clear()
    assert response.status_code == 503
    assert response.json()["error"]["errorCode"] == "ACTOR_VERIFICATION_UNAVAILABLE"
    assert verifier.calls == 1


async def test_invalid_token68_caller_credential_is_rejected_before_actor_verification(
    valid_request,
):
    verifier = CountingActorVerifier()
    async with AsyncClient(
        transport=ASGITransport(app=create_app(actor_context_verifier=verifier)),
        base_url="http://retrieval.test",
    ) as client:
        response = await client.post(
            "/internal/v1/retrieval/search",
            json=valid_request,
            headers={"Authorization": f"Bearer {'A' * 39}!"},
        )
    assert response.status_code == 401
    assert response.json()["error"]["errorCode"] == "SERVICE_UNAUTHENTICATED"
    assert verifier.calls == 0
