import pytest
from pydantic import ValidationError

from app.core.config import Settings

TOKEN = "retrieval-to-document-service-token-001"


def test_document_adapter_configuration_is_optional_for_skeleton_startup():
    settings = Settings(app_env="test", chat_to_retrieval_service_token="c" * 40)

    assert settings.document_base_url is None
    assert settings.retrieval_to_document_token is None
    assert settings.document_total_timeout_seconds == 8
    assert settings.document_max_response_bytes == 2_097_152


def test_valid_document_configuration_and_secret_redaction():
    settings = Settings(
        app_env="test",
        chat_to_retrieval_service_token="c" * 40,
        document_base_url="https://document.internal/",
        retrieval_to_document_token=TOKEN,
    )

    assert settings.document_base_url == "https://document.internal"
    assert settings.retrieval_to_document_token.get_secret_value() == TOKEN
    assert TOKEN not in repr(settings)


def test_invalid_document_credential_validation_error_redacts_secret():
    secret = "retrieval-to-document-service-token-secret-value,bad"
    with pytest.raises(ValidationError) as error:
        Settings(app_env="test", retrieval_to_document_token=secret)
    assert secret not in str(error.value)


@pytest.mark.parametrize(
    "base_url",
    [
        "document.internal",
        "ftp://document.internal",
        "http:///missing-host",
        "http://user:password@document.internal",
        "http://document.internal/internal-prefix",
        "http://document.internal?query=unexpected",
        "http://document.internal#fragment",
        "http://document.internal:99999",
    ],
)
def test_invalid_document_base_url_is_rejected(base_url):
    with pytest.raises(ValidationError):
        Settings(
            app_env="test",
            chat_to_retrieval_service_token="c" * 40,
            document_base_url=base_url,
        )


@pytest.mark.parametrize("token", ["short", " " * 40, "bad,token-with-enough-length-123"])
def test_missing_or_invalid_document_bearer_token_is_rejected_when_present(token):
    with pytest.raises(ValidationError):
        Settings(
            app_env="test",
            chat_to_retrieval_service_token="c" * 40,
            retrieval_to_document_token=token,
        )


def test_empty_document_token_means_unconfigured_and_no_auth_default():
    settings = Settings(app_env="test", retrieval_to_document_token="")
    assert settings.retrieval_to_document_token is None


@pytest.mark.parametrize(
    "override",
    [
        {"document_connect_timeout_seconds": 0},
        {"document_read_timeout_seconds": float("inf")},
        {"document_write_timeout_seconds": float("nan")},
        {"document_pool_timeout_seconds": -1},
        {"document_total_timeout_seconds": 0},
        {"document_max_connections": 0},
        {"document_max_keepalive_connections": 21},
        {"document_max_response_bytes": 0},
    ],
)
def test_invalid_document_runtime_limits_are_rejected(override):
    with pytest.raises(ValidationError):
        Settings(
            app_env="test",
            chat_to_retrieval_service_token="c" * 40,
            **override,
        )
