"""Factory to instantiate configured LLM provider."""

from app.ai.llm.base import BaseLLMProvider
from app.ai.llm.fallback import FallbackProvider
from app.ai.llm.providers.openai_provider import OpenAIProvider
from app.core.config import Settings, get_settings

# The backup is only useful while the user is still waiting.
BACKUP_TIMEOUT_SECONDS = 20.0


class LLMFactory:
    @staticmethod
    def get_provider(settings: Settings | None = None) -> BaseLLMProvider:
        cfg = settings or get_settings()
        provider_name = (
            getattr(cfg, "LLM_PROVIDER", None)
            or getattr(cfg, "llm_provider", "openai")
            or "openai"
        )
        normalized = str(provider_name).strip().lower()
        if normalized in ("openai", "openai_compatible", "openai-compatible"):
            return OpenAIProvider(cfg)
        raise ValueError(f"Unknown LLM provider: {provider_name}")

    @staticmethod
    def get_chat_provider(settings: Settings) -> BaseLLMProvider:
        """Provider for live chat: the main model, plus the backup if configured.

        Evaluation must stay on one model, so it uses ``get_provider``.
        """
        primary = LLMFactory.get_provider(settings)
        if not settings.LLM_FALLBACK_MODEL.strip():
            return primary
        backup = LLMFactory.get_provider(
            settings.model_copy(
                update={
                    "LLM_BASE_URL": settings.LLM_FALLBACK_BASE_URL,
                    "LLM_MODEL": settings.LLM_FALLBACK_MODEL,
                    "LLM_API_KEY": settings.LLM_FALLBACK_API_KEY,
                    "LLM_TIMEOUT_SECONDS": BACKUP_TIMEOUT_SECONDS,
                    "LLM_MAX_RETRIES": 0,
                }
            )
        )
        return FallbackProvider(
            primary, backup, primary_seconds=settings.LLM_FALLBACK_AFTER_SECONDS
        )
