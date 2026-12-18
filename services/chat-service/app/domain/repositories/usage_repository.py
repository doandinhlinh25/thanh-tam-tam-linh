"""Persistence port for inference usage attempts."""

from typing import Protocol

from app.domain.entities.inference_usage import InferenceUsage


class IUsageRepository(Protocol):
    async def save(self, usage: InferenceUsage) -> None: ...
