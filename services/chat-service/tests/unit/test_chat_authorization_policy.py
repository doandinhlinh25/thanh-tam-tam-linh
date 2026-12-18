"""Configuration and request-boundary policy tests for Chat authorization."""

import pytest
from starlette.requests import Request

from app.api.controllers.chat_controller import _get_attr_or_key
from app.core.config import Settings
from app.dependencies import _session_cookie
from app.integrations.tenant_authorization.errors import ChatAuthorizationError


def valid_settings(**changes: object) -> Settings:
    values: dict[str, object] = {
        "AUTH_SERVICE_URL": "http://auth:8080",
        "CHAT_TO_RETRIEVAL_SERVICE_TOKEN": "r" * 40,
        "TENANT_SERVICE_URL": "http://tenant:8080",
        "CHAT_SERVICE_TOKEN": "t" * 40,
        "TENANT_AUTHORIZATION_TIMEOUT_SECONDS": 5.0,
        "CORS_ORIGINS": ["https://chat.example.test"],
    }
    values.update(changes)
    return Settings(**values)


def test_valid_authorization_settings_are_accepted() -> None:
    valid_settings().validate_chat_authorization()


def test_optional_idempotency_key_ring_can_be_disabled():
    settings = valid_settings(CHAT_IDEMPOTENCY_HMAC_KEY_RING="")

    assert settings.idempotency_key_ring() == {}
    settings.validate_chat_authorization()


@pytest.mark.parametrize(
    "key_ring",
    [
        "not-json",
        "[]",
        "{}",
        '{"v1":"short"}',
        '{"v1":null}',
        '{"":' + '"' + "x" * 32 + '"}',
    ],
)
def test_invalid_idempotency_key_rings_fail_closed(key_ring: str):
    settings = valid_settings(CHAT_IDEMPOTENCY_HMAC_KEY_RING=key_ring)

    with pytest.raises(ValueError):
        settings.idempotency_key_ring()


def test_configured_idempotency_key_version_must_exist_in_ring():
    settings = valid_settings(
        CHAT_IDEMPOTENCY_HMAC_KEY_RING='{"v1":"' + "x" * 32 + '"}',
        CHAT_IDEMPOTENCY_CURRENT_KEY_VERSION="v2",
    )

    with pytest.raises(ValueError, match="must exist in the key ring"):
        settings.validate_chat_authorization()


@pytest.mark.parametrize(
    "changes",
    [
        {"TENANT_SERVICE_URL": ""},
        {"TENANT_SERVICE_URL": "file:///tmp/tenant"},
        {"TENANT_SERVICE_URL": "http://tenant:8080/internal"},
        {"TENANT_SERVICE_URL": "https://tenant.example:invalid"},
        {"TENANT_SERVICE_URL": "https://user:password@tenant.example"},
        {"AUTH_SERVICE_URL": ""},
        {"AUTH_SERVICE_URL": "http://user:password@auth.example"},
        {"AUTH_SERVICE_URL": "https://auth.example/internal"},
        {"RETRIEVAL_SERVICE_URL": "file:///tmp/retrieval"},
        {"CHAT_TO_RETRIEVAL_SERVICE_TOKEN": ""},
        {"CHAT_TO_RETRIEVAL_SERVICE_TOKEN": "**********"},
        {"CHAT_TO_RETRIEVAL_SERVICE_TOKEN": "x" * 40 + "\n"},
        {"CHAT_TO_RETRIEVAL_SERVICE_TOKEN": "t" * 40},
        {"CHAT_SERVICE_TOKEN": "short"},
        {"TENANT_AUTHORIZATION_TIMEOUT_SECONDS": 0},
        {"TENANT_AUTHORIZATION_TIMEOUT_SECONDS": -1},
        {"TENANT_AUTHORIZATION_TIMEOUT_SECONDS": float("inf")},
        {"CORS_ORIGINS": []},
        {"CORS_ORIGINS": ["*"]},
        {"CORS_ORIGINS": ["null"]},
        {"CORS_ORIGINS": ["https://chat.example.test/path"]},
        {"CORS_ORIGINS": ["https://chat.example.test:invalid"]},
    ],
)
def test_invalid_authorization_settings_fail_validation(
    changes: dict[str, object],
) -> None:
    with pytest.raises(ValueError):
        valid_settings(**changes).validate_chat_authorization()


def test_service_token_secret_repr_is_redacted() -> None:
    settings = valid_settings(CHAT_SERVICE_TOKEN="private-service-credential-value")

    assert "private-service-credential-value" not in repr(settings.CHAT_SERVICE_TOKEN)


def test_settings_case_aliases_and_non_mapping_validator_input():
    settings = valid_settings()
    assert Settings.normalize_keys(None) is None
    assert settings.tenant_service_url == "http://tenant:8080"

    settings.app_name = "chat-test"
    assert settings.APP_NAME == "chat-test"
    with pytest.raises(AttributeError):
        _ = settings.not_a_setting
    with pytest.raises((AttributeError, ValueError)):
        settings.not_a_setting = "ignored"


def test_citation_attribute_lookup_handles_dict_object_and_fallback_paths():
    class CitationLike:
        missing_first = None
        fallback_value = "object-value"

    assert (
        _get_attr_or_key(
            {"present_but_none": None, "next": "dict-value"},
            "missing",
            "present_but_none",
            "next",
        )
        == "dict-value"
    )
    assert (
        _get_attr_or_key(
            CitationLike(), "missing_first", "fallback_value", default="unused"
        )
        == "object-value"
    )
    assert _get_attr_or_key(object(), "absent", default="fallback") == "fallback"


@pytest.mark.parametrize(
    ("cookie_headers", "expected_cookie", "expected_error"),
    [
        pytest.param([], None, "SESSION_INVALID", id="COOKIE01-no-token-admin"),
        pytest.param(
            ["tokenAdmin=session-value"],
            "tokenAdmin=session-value",
            None,
            id="COOKIE02-one-valid-token-admin",
        ),
        pytest.param(
            ["tokenAdmin="], None, "SESSION_INVALID", id="COOKIE03-empty-token-admin"
        ),
        pytest.param(
            ["tokenAdmin=first; tokenAdmin=second"],
            None,
            "VALIDATION_ERROR",
            id="COOKIE04-duplicate-in-one-header",
        ),
        pytest.param(
            ["tokenAdmin=first", "tokenAdmin=second"],
            None,
            "VALIDATION_ERROR",
            id="COOKIE05-duplicate-across-raw-headers",
        ),
        pytest.param(
            ["tokenAdmin=same", "tokenAdmin=same"],
            None,
            "VALIDATION_ERROR",
            id="COOKIE06-duplicate-identical-values",
        ),
        pytest.param(
            ["tokenAdmin=first", "tokenAdmin=second"],
            None,
            "VALIDATION_ERROR",
            id="COOKIE07-duplicate-conflicting-values",
        ),
        pytest.param(
            ["tokenAdmin=", "tokenAdmin=valid"],
            None,
            "VALIDATION_ERROR",
            id="COOKIE08-empty-and-valid-duplicate",
        ),
        pytest.param(
            ["theme=dark; tokenAdmin=valid", "session=unrelated"],
            "tokenAdmin=valid",
            None,
            id="COOKIE09-many-fields-one-valid-token-admin",
        ),
        pytest.param(
            ["theme=dark", "tokenAdmin=second-field"],
            "tokenAdmin=second-field",
            None,
            id="COOKIE10-valid-token-admin-in-second-field",
        ),
        pytest.param(
            ["session=unrelated; tokenAdmin=only-session; theme=dark"],
            "tokenAdmin=only-session",
            None,
            id="COOKIE11-forward-only-token-admin",
        ),
    ],
)
def test_session_cookie_counts_token_admin_across_all_cookie_fields(
    cookie_headers: list[str],
    expected_cookie: str | None,
    expected_error: str | None,
) -> None:
    request = Request(
        {
            "type": "http",
            "headers": [(b"cookie", value.encode("ascii")) for value in cookie_headers],
        }
    )

    if expected_error is not None:
        with pytest.raises(ChatAuthorizationError) as caught:
            _session_cookie(request)
        assert caught.value.error_code == expected_error
        assert caught.value.status_code == (
            401 if expected_error == "SESSION_INVALID" else 400
        )
    else:
        assert _session_cookie(request) == expected_cookie
