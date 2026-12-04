import pytest
from pydantic import ValidationError

from app.core.config import Settings


def test_configuration_defaults_and_limits():
    settings = Settings(
        app_env="test",
        chat_to_retrieval_service_token="x" * 40,
    )
    assert settings.app_name == "retrieval-service"
    assert settings.retrieval_default_candidate_k == 20
    assert settings.retrieval_default_final_k == 8
    assert settings.retrieval_max_k == 100
    assert settings.retrieval_max_query_length == 4000


@pytest.mark.parametrize(
    "values",
    [
        {"retrieval_default_candidate_k": 0},
        {"retrieval_default_final_k": 9, "retrieval_default_candidate_k": 8},
        {"retrieval_default_candidate_k": 20, "retrieval_max_k": 10},
        {"retrieval_max_k": 101},
        {"retrieval_max_query_length": 4001},
    ],
)
def test_invalid_configuration_is_rejected(values):
    with pytest.raises(ValidationError):
        Settings(app_env="test", chat_to_retrieval_service_token="x" * 40, **values)


@pytest.mark.parametrize("token", [" " * 40, "short"])
def test_whitespace_or_short_service_credential_is_rejected(token):
    with pytest.raises(ValidationError):
        Settings(app_env="test", chat_to_retrieval_service_token=token)


def test_missing_service_credential_has_no_authenticating_default(monkeypatch):
    monkeypatch.delenv("CHAT_TO_RETRIEVAL_SERVICE_TOKEN", raising=False)
    settings = Settings(app_env="test")
    assert not settings.service_auth_configured
    assert settings.chat_to_retrieval_service_token is None


def test_empty_service_credential_is_treated_as_unconfigured():
    settings = Settings(app_env="test", chat_to_retrieval_service_token="")
    assert not settings.service_auth_configured


def test_secret_is_masked_from_settings_repr():
    secret = "a-very-private-service-credential-value-123"
    settings = Settings(app_env="test", chat_to_retrieval_service_token=secret)
    assert secret not in repr(settings)
    assert "**********" in repr(settings)


def test_production_requires_service_credential(monkeypatch):
    monkeypatch.delenv("CHAT_TO_RETRIEVAL_SERVICE_TOKEN", raising=False)
    with pytest.raises(ValidationError):
        Settings(app_env="production")


@pytest.mark.parametrize(
    "token",
    [
        "A" * 32,
        "Az09._~+/-" * 4,
        "A" * 32 + "==",
    ],
)
def test_service_credentials_accept_token68_values(token):
    settings = Settings(app_env="production", chat_to_retrieval_service_token=token)
    assert settings.service_auth_configured


@pytest.mark.parametrize(
    "outbound_field",
    ["retrieval_to_tenant_token", "retrieval_to_document_token"],
)
def test_edge_credentials_must_differ_from_chat_service_token(outbound_field):
    with pytest.raises(ValidationError, match="must be distinct"):
        Settings(
            app_env="test",
            chat_to_retrieval_service_token="s" * 40,
            **{outbound_field: "s" * 40},
        )


@pytest.mark.parametrize(
    "token",
    [
        "A" * 31 + "!",
        "A" * 16 + " " + "B" * 16,
        " " + "A" * 32,
        "A" * 32 + " ",
        "A" * 16 + "=" + "B" * 16,
        "A" * 32 + ",B",
        "A" * 31 + "é",
    ],
)
@pytest.mark.parametrize("app_env", ["development", "production"])
def test_invalid_service_token_grammar_fails_configuration(token, app_env):
    with pytest.raises(ValidationError) as error:
        Settings(app_env=app_env, chat_to_retrieval_service_token=token)
    assert token not in str(error.value)


def test_invalid_service_token_does_not_leak_synthetic_secret():
    sentinel = "SYNTHETIC_SECRET_SENTINEL_123456789!"
    with pytest.raises(ValidationError) as error:
        Settings(app_env="production", chat_to_retrieval_service_token=sentinel)
    assert sentinel not in str(error.value)


@pytest.mark.parametrize("value", [0, -1, "not-an-integer"])
def test_invalid_request_body_limit_is_rejected(value):
    with pytest.raises(ValidationError):
        Settings(
            app_env="test",
            chat_to_retrieval_service_token="x" * 40,
            retrieval_max_request_body_bytes=value,
        )


def test_request_body_limit_defaults_to_64_kib():
    settings = Settings(app_env="test", chat_to_retrieval_service_token="x" * 40)
    assert settings.retrieval_max_request_body_bytes == 65536
