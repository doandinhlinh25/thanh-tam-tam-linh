"""Application configuration loaded from environment variables."""

import json
import math
import re
from functools import lru_cache
from typing import Any, Literal
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_TOKEN68_PATTERN = re.compile(r"[A-Za-z0-9._~+/-]+=*")


def is_token68(value: object) -> bool:
    return isinstance(value, str) and _TOKEN68_PATTERN.fullmatch(value) is not None


def secret_value(value: object) -> str:
    """Return the raw string from a SecretStr or plain string setting."""
    if isinstance(value, SecretStr):
        return value.get_secret_value()
    return value if isinstance(value, str) else ""


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        extra="ignore",
        # A startup validation error must not print keys from the environment.
        hide_input_in_errors=True,
    )

    APP_ENV: str = "development"
    APP_NAME: str = "chat-service"
    APP_PORT: int = 8000
    LOG_LEVEL: str = "INFO"

    MONGODB_URI: str = "mongodb://localhost:27017/?replicaSet=rs0"
    MONGODB_DATABASE: str = "tt_chat_db"

    # Per-tenant chat requests per UTC day; 0 disables enforcement.
    # Usage is always recorded in tt_chat_db.model_usage.
    CHAT_TENANT_DAILY_REQUEST_LIMIT: int = Field(default=0, ge=0)
    # "local" keeps the UTC counter above. "tenant" consumes Tenant's quota v1
    # (Vietnam day, tenant + per-user allowance) per chat operation and ignores
    # CHAT_TENANT_DAILY_REQUEST_LIMIT. Switch only after Tenant's quota migration.
    CHAT_QUOTA_SOURCE: Literal["local", "tenant"] = "local"
    AI_USAGE_REPORTS_ENABLED: bool = False
    # "free" records costStatus=free_tier with the paid-rate estimate (nothing
    # is billed); "paid" records costStatus=known. See app/services/pricing.py.
    LLM_BILLING_TIER: Literal["paid", "free"] = "paid"

    # Readiness: ping MongoDB (bounded and cached). Set READINESS_CHECK_MONGODB
    # to false only as an emergency switch to restore config-only readiness.
    READINESS_CHECK_MONGODB: bool = True
    READINESS_MONGO_TIMEOUT_SECONDS: float = Field(default=2.0, gt=0, le=10)
    READINESS_CACHE_SECONDS: float = Field(default=5.0, ge=0, le=60)
    MAX_REQUEST_BODY_BYTES: int = Field(default=262_144, ge=1)
    LLM_PROVIDER: str = "openai"
    OPENAI_API_KEY: SecretStr = SecretStr("sk-placeholder")
    OPENAI_MODEL: str = "gpt-4o"
    OPENAI_EMBEDDING_MODEL: str = "text-embedding-3-small"

    # LLM upstream inference configuration
    LLM_BASE_URL: str = "https://api.openai.com/v1"
    LLM_MODEL: str = ""
    LLM_API_KEY: SecretStr = SecretStr("")
    LLM_API_ACCESS_TOKEN: SecretStr = SecretStr("")
    LLM_TIMEOUT_SECONDS: float = 30.0
    LLM_MAX_INPUT_CHARS: int = 20_000
    LLM_MAX_OUTPUT_TOKENS: int = 2_048
    LLM_MAX_RETRIES: int = 0

    # Optional backup model for live chat, used when the main one fails or takes
    # longer than LLM_FALLBACK_AFTER_SECONDS. Off while LLM_FALLBACK_MODEL is empty.
    LLM_FALLBACK_BASE_URL: str = ""
    LLM_FALLBACK_MODEL: str = ""
    LLM_FALLBACK_API_KEY: SecretStr = SecretStr("")
    LLM_FALLBACK_AFTER_SECONDS: float = Field(default=20.0, gt=0)

    RETRIEVAL_SERVICE_URL: str = "http://localhost:8002"
    RETRIEVAL_TIMEOUT_SECONDS: float = 10.0
    AUTH_SERVICE_URL: str = ""
    CHAT_TO_RETRIEVAL_SERVICE_TOKEN: SecretStr = SecretStr("")

    TENANT_SERVICE_URL: str = ""
    CHAT_SERVICE_TOKEN: SecretStr = SecretStr("")
    CHAT_REPORTING_TOKEN: SecretStr = SecretStr("")
    FEEDBACK_REVIEW_ENABLED: bool = False
    CONVERSATION_LIBRARY_ENABLED: bool = False
    EVALUATION_MANAGEMENT_ENABLED: bool = False
    EVALUATION_DAILY_CASE_LIMIT: int = Field(default=100, ge=1, le=10000)
    TENANT_AUTHORIZATION_TIMEOUT_SECONDS: float = 5.0

    CORS_ORIGINS: list[str] = ["http://localhost:3000"]
    AUTH_SECRET_KEY: SecretStr = SecretStr("change-me-in-production")
    CHAT_IDEMPOTENCY_HMAC_KEY_RING: SecretStr = SecretStr("")
    CHAT_IDEMPOTENCY_CURRENT_KEY_VERSION: str = "v1"
    # Re-verify cited sources with Document before releasing an answer. Keep
    # false until both services and their dedicated credential are configured.
    CHAT_REQUIRE_FINAL_AUTHORITY: bool = False
    DOCUMENT_SERVICE_URL: str = ""
    CHAT_TO_DOCUMENT_SERVICE_TOKEN: SecretStr = SecretStr("")
    DOCUMENT_FINAL_AUTHORITY_TIMEOUT_SECONDS: float = Field(default=5.0, gt=0, le=10)

    def idempotency_key_ring(self) -> dict[str, str]:
        """Load the optional versioned idempotency fingerprint key ring."""
        raw = self.CHAT_IDEMPOTENCY_HMAC_KEY_RING.get_secret_value().strip()
        if not raw:
            return {}
        try:
            value = json.loads(raw)
        except (TypeError, ValueError):
            raise ValueError("CHAT_IDEMPOTENCY_HMAC_KEY_RING must be JSON") from None
        if not isinstance(value, dict) or not value:
            raise ValueError(
                "CHAT_IDEMPOTENCY_HMAC_KEY_RING must be a non-empty object"
            )
        if any(
            not isinstance(version, str)
            or not version.strip()
            or not isinstance(secret, str)
            or len(secret) < 32
            for version, secret in value.items()
        ):
            raise ValueError("Idempotency fingerprint keys must be versioned secrets")
        return value

    @model_validator(mode="before")
    @classmethod
    def normalize_keys(cls, data: Any) -> Any:
        if isinstance(data, dict):
            normalized = {k.upper(): v for k, v in data.items()}
            environment = str(normalized.get("APP_ENV", "development")).strip().lower()
            if environment in {"production", "prod", "staging"}:
                normalized.setdefault("CHAT_QUOTA_SOURCE", "tenant")
            return normalized
        return data

    def __getattr__(self, name: str) -> Any:
        upper = name.upper()
        if upper in type(self).model_fields:
            return getattr(self, upper)
        raise AttributeError(
            f"'{type(self).__name__}' object has no attribute '{name}'"
        )

    def __setattr__(self, name: str, value: Any) -> None:
        upper = name.upper()
        if upper in type(self).model_fields:
            super().__setattr__(upper, value)
        else:
            super().__setattr__(name, value)

    def validate_chat_authorization(self) -> None:
        """Validate owned Auth, Tenant, and Retrieval settings plus browser Origins.

        :raises ValueError: If required authorization configuration is absent or unsafe.
        """
        tenant_url = self.TENANT_SERVICE_URL.strip()
        parsed_url = urlsplit(tenant_url)
        try:
            _ = parsed_url.port
        except ValueError:
            raise ValueError("TENANT_SERVICE_URL must have a valid port") from None
        if (
            not tenant_url
            or parsed_url.scheme not in {"http", "https"}
            or not parsed_url.hostname
            or parsed_url.username
            or parsed_url.password
            or parsed_url.path not in {"", "/"}
            or parsed_url.query
            or parsed_url.fragment
        ):
            raise ValueError(
                "TENANT_SERVICE_URL must be an absolute HTTP(S) service origin"
            )

        token = self.CHAT_SERVICE_TOKEN.get_secret_value()
        if len(token) < 32 or not is_token68(token):
            raise ValueError(
                "CHAT_SERVICE_TOKEN must be a Bearer token of at least 32 characters"
            )

        idempotency_keys = self.idempotency_key_ring()
        if (
            idempotency_keys
            and self.CHAT_IDEMPOTENCY_CURRENT_KEY_VERSION not in idempotency_keys
        ):
            raise ValueError(
                "CHAT_IDEMPOTENCY_CURRENT_KEY_VERSION must exist in the key ring"
            )

        auth_url = self.AUTH_SERVICE_URL.strip()
        auth_parsed = urlsplit(auth_url)
        try:
            _ = auth_parsed.port
        except ValueError:
            raise ValueError("AUTH_SERVICE_URL must have a valid port") from None
        if (
            not auth_url
            or auth_parsed.scheme not in {"http", "https"}
            or not auth_parsed.hostname
            or auth_parsed.username
            or auth_parsed.password
            or auth_parsed.path not in {"", "/"}
            or auth_parsed.query
            or auth_parsed.fragment
        ):
            raise ValueError(
                "AUTH_SERVICE_URL must be an absolute HTTP(S) service origin"
            )

        retrieval_url = self.RETRIEVAL_SERVICE_URL.strip()
        retrieval_parsed = urlsplit(retrieval_url)
        try:
            _ = retrieval_parsed.port
        except ValueError:
            raise ValueError("RETRIEVAL_SERVICE_URL must have a valid port") from None
        if (
            not retrieval_url
            or retrieval_parsed.scheme not in {"http", "https"}
            or not retrieval_parsed.hostname
            or retrieval_parsed.username
            or retrieval_parsed.password
            or retrieval_parsed.path not in {"", "/"}
            or retrieval_parsed.query
            or retrieval_parsed.fragment
        ):
            raise ValueError(
                "RETRIEVAL_SERVICE_URL must be an absolute HTTP(S) service origin"
            )
        retrieval_token = self.CHAT_TO_RETRIEVAL_SERVICE_TOKEN.get_secret_value()
        if len(retrieval_token) < 32 or not is_token68(retrieval_token):
            raise ValueError(
                "CHAT_TO_RETRIEVAL_SERVICE_TOKEN must be a Bearer token of at least 32 characters"
            )
        if retrieval_token == token:
            raise ValueError(
                "CHAT_TO_RETRIEVAL_SERVICE_TOKEN must be distinct from CHAT_SERVICE_TOKEN"
            )

        if (
            not math.isfinite(self.TENANT_AUTHORIZATION_TIMEOUT_SECONDS)
            or self.TENANT_AUTHORIZATION_TIMEOUT_SECONDS <= 0
        ):
            raise ValueError("TENANT_AUTHORIZATION_TIMEOUT_SECONDS must be positive")

        if self.CHAT_REQUIRE_FINAL_AUTHORITY:
            document_url = self.DOCUMENT_SERVICE_URL.strip()
            parsed_document = urlsplit(document_url)
            try:
                _ = parsed_document.port
            except ValueError:
                raise ValueError(
                    "DOCUMENT_SERVICE_URL must have a valid port"
                ) from None
            if (
                not document_url
                or parsed_document.scheme not in {"http", "https"}
                or not parsed_document.hostname
                or parsed_document.username
                or parsed_document.password
                or parsed_document.path not in {"", "/"}
                or parsed_document.query
                or parsed_document.fragment
            ):
                raise ValueError(
                    "DOCUMENT_SERVICE_URL must be an absolute HTTP(S) service origin"
                )
            document_token = self.CHAT_TO_DOCUMENT_SERVICE_TOKEN.get_secret_value()
            if (
                len(document_token) < 32
                or not is_token68(document_token)
                or document_token in {token, retrieval_token}
            ):
                raise ValueError(
                    "CHAT_TO_DOCUMENT_SERVICE_TOKEN must be a distinct Bearer token of at least 32 characters"
                )
            if not math.isfinite(self.DOCUMENT_FINAL_AUTHORITY_TIMEOUT_SECONDS):
                raise ValueError(
                    "DOCUMENT_FINAL_AUTHORITY_TIMEOUT_SECONDS must be finite"
                )

        if not self.CORS_ORIGINS or "*" in self.CORS_ORIGINS:
            raise ValueError(
                "CORS_ORIGINS must explicitly list allowed browser Origins"
            )
        for origin in self.CORS_ORIGINS:
            parsed_origin = urlsplit(origin)
            try:
                _ = parsed_origin.port
            except ValueError:
                raise ValueError(
                    "CORS_ORIGINS entries must have a valid port"
                ) from None
            if (
                origin != origin.strip()
                or parsed_origin.scheme not in {"http", "https"}
                or not parsed_origin.netloc
                or parsed_origin.path
                or parsed_origin.query
                or parsed_origin.fragment
                or parsed_origin.username
                or parsed_origin.password
                or origin == "null"
            ):
                raise ValueError("CORS_ORIGINS entries must be exact HTTP(S) Origins")

    @model_validator(mode="after")
    def single_quota_authority(self) -> "Settings":
        """Tenant is the sole deployed allowance authority; never fall back locally."""
        if (
            self.APP_ENV.strip().lower() in {"production", "prod", "staging"}
            and self.CHAT_QUOTA_SOURCE != "tenant"
        ):
            raise ValueError("Deployed Chat requires CHAT_QUOTA_SOURCE=tenant")
        if self.CHAT_QUOTA_SOURCE == "tenant" and self.CHAT_TENANT_DAILY_REQUEST_LIMIT:
            raise ValueError("Tenant quota requires CHAT_TENANT_DAILY_REQUEST_LIMIT=0")
        return self

    @model_validator(mode="after")
    def complete_llm_fallback(self) -> "Settings":
        """A half-configured backup would only be noticed when it is needed."""
        if self.LLM_FALLBACK_MODEL.strip() and not (
            self.LLM_FALLBACK_BASE_URL.strip()
            and self.LLM_FALLBACK_API_KEY.get_secret_value().strip()
        ):
            raise ValueError(
                "LLM_FALLBACK_MODEL requires LLM_FALLBACK_BASE_URL and "
                "LLM_FALLBACK_API_KEY"
            )
        return self

    def is_ready(self) -> bool:
        """Cho biết cấu hình thiết yếu đã được cung cấp hay chưa."""
        return all(
            (
                bool(self.LLM_BASE_URL and self.LLM_BASE_URL.strip()),
                bool(self.LLM_MODEL and self.LLM_MODEL.strip()),
                bool(secret_value(self.LLM_API_KEY).strip()),
                bool(secret_value(self.LLM_API_ACCESS_TOKEN).strip()),
            )
        )


@lru_cache
def get_settings() -> Settings:
    """Trả về instance cấu hình dùng chung trong tiến trình."""
    return Settings()


settings = get_settings()
