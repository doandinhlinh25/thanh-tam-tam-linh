"""Persistence port for durable chat operation claims and state transitions."""

from typing import Protocol

from app.domain.entities.chat_operation import ChatOperation


class IChatOperationRepository(Protocol):
    async def claim(self, operation: ChatOperation) -> tuple[dict | None, bool]: ...

    async def transition(
        self,
        tenant_id: str,
        operation_id: str,
        expected_states: tuple[str, ...],
        state: str,
        **fields,
    ) -> bool: ...
