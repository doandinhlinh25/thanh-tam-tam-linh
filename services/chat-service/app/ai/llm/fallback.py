"""Answer from a backup model when the main one is overloaded or too slow."""

import asyncio
import time

from app.ai.llm.base import BaseLLMProvider, ProviderResult
from app.ai.llm.schemas import LLMRequest, LLMResponse
from app.core.logging import logger
from app.schemas.llm import GenerateRequest
from app.services.errors import LLMServiceError, ProviderTimeoutError

# After the main model fails, later calls go to the backup first for this long, so
# one chat turn (rewrite, answer, retry) waits for a stuck main model only once.
COOLDOWN_SECONDS = 60.0


class FallbackProvider(BaseLLMProvider):
    """Try ``primary`` for a bounded time, then ``backup``.

    The response keeps the ``model`` of whichever provider answered.
    """

    def __init__(
        self,
        primary: BaseLLMProvider,
        backup: BaseLLMProvider,
        *,
        primary_seconds: float,
    ) -> None:
        self.primary = primary
        self.backup = backup
        self._primary_seconds = primary_seconds
        self._backup_first_until = 0.0

    async def generate(
        self, request: LLMRequest | GenerateRequest
    ) -> LLMResponse | ProviderResult:
        if time.monotonic() < self._backup_first_until:
            try:
                return await self.backup.generate(request)
            except LLMServiceError as exc:
                logger.warning("Backup LLM failed (%s), trying the main one", exc.code)
            return await self._generate_primary(request)
        try:
            return await self._generate_primary(request)
        except LLMServiceError as primary_error:
            logger.warning("Main LLM failed (%s), using the backup", primary_error.code)
            try:
                return await self.backup.generate(request)
            except LLMServiceError as exc:
                logger.warning("Backup LLM failed too (%s)", exc.code)
                raise primary_error from exc

    async def _generate_primary(
        self, request: LLMRequest | GenerateRequest
    ) -> LLMResponse | ProviderResult:
        try:
            async with asyncio.timeout(self._primary_seconds):
                response = await self.primary.generate(request)
        except TimeoutError as exc:
            self._backup_first_until = time.monotonic() + COOLDOWN_SECONDS
            raise ProviderTimeoutError from exc
        except LLMServiceError:
            self._backup_first_until = time.monotonic() + COOLDOWN_SECONDS
            raise
        self._backup_first_until = 0.0
        return response

    async def aclose(self) -> None:
        try:
            await self.primary.aclose()
        finally:
            await self.backup.aclose()
