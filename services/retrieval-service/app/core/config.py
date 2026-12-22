from functools import lru_cache
from typing import Literal
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.core.token_policy import is_token68


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        case_sensitive=False,
        extra="ignore",
        hide_input_in_errors=True,
    )

    app_name: str = "retrieval-service"
    app_env: Literal["development", "test", "production"] = "development"
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"

    retrieval_default_candidate_k: int = Field(default=20, ge=1, le=100)
    retrieval_default_final_k: int = Field(default=8, ge=1, le=100)
    retrieval_max_k: int = Field(default=100, ge=1, le=100)
    retrieval_max_query_length: int = Field(default=4000, ge=1, le=4000)
    retrieval_max_request_body_bytes: int = Field(default=65_536, ge=1)

    # Variant B baseline reranker (ADR-0002). Disabled by default; Variant A never uses it.
    retrieval_reranker_enabled: bool = False
    retrieval_c_enabled: bool = False
    retrieval_c_base: str = ""
    retrieval_c_checkpoint: str = ""
    retrieval_c_sha256: str = ""
    retrieval_c_threads: int = Field(default=4, ge=1, le=32)
    retrieval_c_token: SecretStr | None = None
    retrieval_reranker_model_id: str = "BAAI/bge-reranker-v2-m3"
    retrieval_reranker_model_revision: str | None = None
    retrieval_reranker_version: str = "rerank-b-baseline-v1"
    retrieval_reranker_timeout_seconds: float = Field(
        default=4.0, gt=0, le=9.0, allow_inf_nan=False
    )
    retrieval_reranker_max_candidates: int = Field(default=100, ge=1, le=100)
    retrieval_reranker_max_length: int = Field(default=512, ge=16, le=8192)
    retrieval_reranker_batch_size: int = Field(default=16, ge=1, le=256)
    retrieval_reranker_device: str | None = None

    retrieval_http_host: str = "127.0.0.1"
    retrieval_http_port: int = Field(default=8002, ge=1, le=65_535)
    retrieval_http_max_concurrency: int = Field(default=32, ge=1, le=1024)
    retrieval_http_backlog: int = Field(default=128, ge=1, le=4096)
    retrieval_http_keepalive_seconds: int = Field(default=5, ge=1, le=120)
    retrieval_http_graceful_shutdown_seconds: int = Field(default=15, ge=1, le=120)
    retrieval_http_h11_max_incomplete_event_size: int = Field(default=16_384, ge=1024, le=65_536)
    retrieval_telemetry_force_flush_timeout_seconds: float = Field(
        default=2.5, gt=0, allow_inf_nan=False
    )
    retrieval_telemetry_shutdown_timeout_seconds: float = Field(
        default=3.5, gt=0, allow_inf_nan=False
    )
    retrieval_shutdown_safety_margin_seconds: float = Field(default=5.0, ge=0, allow_inf_nan=False)
    retrieval_container_stop_grace_seconds: float | None = Field(
        default=None, gt=0, allow_inf_nan=False
    )
    otel_exporter_otlp_traces_endpoint: str | None = None

    chat_to_retrieval_service_token: SecretStr | None = None
    tenant_base_url: str | None = None
    retrieval_to_tenant_token: SecretStr | None = None
    tenant_connect_timeout_seconds: float = Field(default=0.5, gt=0, allow_inf_nan=False)
    tenant_read_timeout_seconds: float = Field(default=1.0, gt=0, allow_inf_nan=False)
    tenant_write_timeout_seconds: float = Field(default=0.5, gt=0, allow_inf_nan=False)
    tenant_pool_timeout_seconds: float = Field(default=0.25, gt=0, allow_inf_nan=False)
    tenant_max_response_bytes: int = Field(default=16_384, ge=1, le=16_384)
    tenant_max_connections: int = Field(default=20, ge=1)
    tenant_max_keepalive_connections: int = Field(default=10, ge=0)
    tenant_max_checked_at_age_seconds: float = Field(default=30.0, ge=0, allow_inf_nan=False)
    tenant_max_future_clock_skew_seconds: float = Field(default=2.0, ge=0, allow_inf_nan=False)
    retrieval_total_timeout_seconds: float = Field(default=9.0, gt=0, le=9.0, allow_inf_nan=False)
    retrieval_tenant_phase_timeout_seconds: float = Field(default=1.5, gt=0, allow_inf_nan=False)
    retrieval_document_phase_timeout_seconds: float = Field(default=5.0, gt=0, allow_inf_nan=False)
    retrieval_prerelease_reserve_seconds: float = Field(default=1.5, gt=0, allow_inf_nan=False)
    # Index profile Retrieval accepts from the Document probe and search responses.
    # Defaults match the pinned Qwen3 deployment; change them together with Document.
    retrieval_expected_index_version: str = Field(
        default="qwen3e-0.6b-1024-v1", min_length=1, max_length=128
    )
    retrieval_expected_embedding_model_version: str = Field(
        default="Qwen/Qwen3-Embedding-0.6B@97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3",
        min_length=1,
        max_length=256,
    )
    retrieval_expected_embedding_dimension: int = Field(default=1024, ge=1, le=4096)
    document_base_url: str | None = None
    retrieval_to_document_token: SecretStr | None = None

    document_connect_timeout_seconds: float = Field(default=2.0, gt=0, allow_inf_nan=False)
    document_read_timeout_seconds: float = Field(default=5.0, gt=0, allow_inf_nan=False)
    document_write_timeout_seconds: float = Field(default=2.0, gt=0, allow_inf_nan=False)
    document_pool_timeout_seconds: float = Field(default=1.0, gt=0, allow_inf_nan=False)
    document_total_timeout_seconds: float = Field(default=8.0, gt=0, allow_inf_nan=False)

    document_max_connections: int = Field(default=20, ge=1)
    document_max_keepalive_connections: int = Field(default=10, ge=0)
    document_max_response_bytes: int = Field(default=2_097_152, ge=1)

    @field_validator("retrieval_http_host")
    @classmethod
    def validate_http_host(cls, value: str) -> str:
        if not value or value != value.strip() or any(char.isspace() for char in value):
            raise ValueError("HTTP bind host must be a non-empty host value")
        return value

    @field_validator("otel_exporter_otlp_traces_endpoint", mode="before")
    @classmethod
    def validate_otel_endpoint(cls, value: object) -> object:
        if value is None or value == "":
            return None
        if not isinstance(value, str) or value != value.strip():
            raise ValueError("OTLP trace endpoint must be an absolute HTTP(S) URL")
        try:
            parsed = urlsplit(value)
            _ = parsed.port
        except ValueError as exc:
            raise ValueError("OTLP trace endpoint must be an absolute HTTP(S) URL") from exc
        if (
            parsed.scheme.lower() not in {"http", "https"}
            or not parsed.hostname
            or parsed.username is not None
            or parsed.password is not None
            or parsed.query
            or parsed.fragment
            or "?" in value
            or "#" in value
        ):
            raise ValueError("OTLP trace endpoint must not contain credentials or query data")
        return value

    @field_validator("chat_to_retrieval_service_token", mode="before")
    @classmethod
    def validate_service_token(cls, value: object) -> object:
        if value is None or value == "":
            return None
        if not isinstance(value, str):
            raise ValueError("service credential must be a string")
        if not value.strip():
            raise ValueError("service credential must not be whitespace-only")
        if len(value) < 32:
            raise ValueError("service credential must contain at least 32 characters")
        if not is_token68(value):
            raise ValueError("service credential must be a valid Bearer token")
        return value

    @field_validator("retrieval_to_tenant_token", mode="before")
    @classmethod
    def validate_tenant_service_token(cls, value: object) -> object:
        if value is None or value == "":
            return None
        if not isinstance(value, str) or len(value) < 32 or not is_token68(value):
            raise ValueError(
                "Tenant service credential must be a Bearer token of at least 32 characters"
            )
        return value

    @field_validator("tenant_base_url", mode="before")
    @classmethod
    def validate_tenant_base_url(cls, value: object) -> object:
        if value is None or value == "":
            return None
        if not isinstance(value, str) or value != value.strip():
            raise ValueError("Tenant base URL must be a fixed HTTP(S) origin")
        try:
            parsed = urlsplit(value)
            _ = parsed.port
        except ValueError as exc:
            raise ValueError("Tenant base URL must be a fixed HTTP(S) origin") from exc
        if (
            parsed.scheme.lower() not in {"http", "https"}
            or not parsed.hostname
            or parsed.username is not None
            or parsed.password is not None
            or parsed.path not in {"", "/"}
            or parsed.query
            or parsed.fragment
            or "?" in value
            or "#" in value
        ):
            raise ValueError("Tenant base URL must be a fixed HTTP(S) origin")
        return value.rstrip("/")

    @field_validator("document_base_url", mode="before")
    @classmethod
    def validate_document_base_url(cls, value: object) -> object:
        if value is None or value == "":
            return None
        if not isinstance(value, str) or value != value.strip():
            raise ValueError("Document base URL must be a valid absolute HTTP(S) URL")
        try:
            parsed = urlsplit(value)
            _ = parsed.port
        except ValueError as exc:
            raise ValueError("Document base URL must be a valid absolute HTTP(S) URL") from exc
        if (
            parsed.scheme.lower() not in {"http", "https"}
            or not parsed.hostname
            or parsed.username is not None
            or parsed.password is not None
            or parsed.path not in {"", "/"}
            or parsed.query
            or parsed.fragment
            or "?" in value
            or "#" in value
        ):
            raise ValueError(
                "Document base URL must be a valid HTTP(S) origin without credentials or path"
            )
        return value.rstrip("/")

    @field_validator("retrieval_c_token", "retrieval_to_document_token", mode="before")
    @classmethod
    def validate_document_service_token(cls, value: object) -> object:
        if value is None or value == "":
            return None
        if not isinstance(value, str):
            raise ValueError("Document service credential must be a string")
        if len(value) < 32 or not is_token68(value):
            raise ValueError(
                "Document service credential must be a Bearer token of at least 32 characters"
            )
        return value

    @model_validator(mode="after")
    def validate_retrieval_limits(self) -> "Settings":
        credentials = (
            self.retrieval_c_token,
            self.chat_to_retrieval_service_token,
            self.retrieval_to_tenant_token,
            self.retrieval_to_document_token,
        )
        configured = [
            credential.get_secret_value() for credential in credentials if credential is not None
        ]
        if len(configured) != len(set(configured)):
            raise ValueError("service credentials for different edges must be distinct")
        if self.retrieval_c_enabled and (
            not self.retrieval_c_base.strip()
            or not self.retrieval_c_checkpoint.strip()
            or len(self.retrieval_c_sha256) != 64
            or any(c not in "0123456789abcdef" for c in self.retrieval_c_sha256)
        ):
            raise ValueError("C requires local model, checkpoint and SHA-256")
        if self.retrieval_reranker_enabled and (
            not self.retrieval_reranker_model_id.strip()
            or not self.retrieval_reranker_version.strip()
        ):
            raise ValueError("enabled reranker requires a model id and version")
        if self.retrieval_reranker_max_candidates > self.retrieval_max_k:
            raise ValueError("reranker candidate limit exceeds configured maximum K")
        if self.retrieval_reranker_timeout_seconds >= self.retrieval_total_timeout_seconds:
            raise ValueError("reranker timeout must be less than the total request budget")
        if self.retrieval_default_candidate_k > self.retrieval_max_k:
            raise ValueError("default candidate K exceeds configured maximum")
        if self.retrieval_default_final_k > self.retrieval_default_candidate_k:
            raise ValueError("default final K exceeds default candidate K")
        if self.document_max_keepalive_connections > self.document_max_connections:
            raise ValueError("Document keepalive connections exceed maximum connections")
        if self.tenant_max_keepalive_connections > self.tenant_max_connections:
            raise ValueError("Tenant keepalive connections exceed maximum connections")
        if self.retrieval_prerelease_reserve_seconds >= self.retrieval_total_timeout_seconds:
            raise ValueError("pre-release reserve must be less than the total request budget")
        if (
            self.retrieval_document_phase_timeout_seconds
            + self.retrieval_prerelease_reserve_seconds
            > self.retrieval_total_timeout_seconds
        ):
            raise ValueError(
                "Document phase and pre-release reserve exceed the total request budget"
            )
        if (
            self.retrieval_tenant_phase_timeout_seconds
            + self.retrieval_document_phase_timeout_seconds
            + self.retrieval_prerelease_reserve_seconds
            + 1.0
            > self.retrieval_total_timeout_seconds
        ):
            raise ValueError("phase budgets exceed the total request budget")
        if (
            self.retrieval_container_stop_grace_seconds is not None
            and self.retrieval_container_stop_grace_seconds
            < self.required_container_stop_grace_seconds
        ):
            raise ValueError("container stop grace is below the configured shutdown budget")
        if self.app_env == "production" and self.chat_to_retrieval_service_token is None:
            raise ValueError("service credential is required in production")
        return self

    @property
    def telemetry_cleanup_budget_seconds(self) -> float:
        return (
            self.retrieval_telemetry_force_flush_timeout_seconds
            + self.retrieval_telemetry_shutdown_timeout_seconds
        )

    @property
    def required_container_stop_grace_seconds(self) -> float:
        return (
            self.retrieval_http_graceful_shutdown_seconds
            + self.telemetry_cleanup_budget_seconds
            + self.retrieval_shutdown_safety_margin_seconds
        )

    @property
    def service_auth_configured(self) -> bool:
        return self.chat_to_retrieval_service_token is not None


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
