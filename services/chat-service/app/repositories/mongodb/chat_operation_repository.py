"""Atomic Mongo claims and fenced operation transitions."""

from datetime import UTC, datetime

from pymongo.errors import DuplicateKeyError

from app.domain.entities.chat_operation import ChatOperation
from app.domain.repositories.chat_operation_repository import IChatOperationRepository


class MongoChatOperationRepository(IChatOperationRepository):
    def __init__(self, unit_of_work):
        self.uow = unit_of_work

    async def claim(self, operation: ChatOperation) -> tuple[dict | None, bool]:
        document = operation.to_document()
        try:
            await self.uow.database["chat_operations"].insert_one(document)
            return document, True
        except DuplicateKeyError:
            if operation.key_hash is None:
                raise
            existing = await self.uow.database["chat_operations"].find_one(
                {
                    "tenantId": operation.tenant_id,
                    "userId": operation.user_id,
                    "keyHash": operation.key_hash,
                }
            )
            if existing is None:
                # A conflicting operationId is not an idempotency-key match.
                raise
            return existing, False

    async def transition(
        self,
        tenant_id: str,
        operation_id: str,
        expected_states: tuple[str, ...],
        state: str,
        **fields,
    ) -> bool:
        values = {
            key: value
            for key, value in fields.items()
            if key in {"conversationId", "messageId", "inferenceAttemptId"}
        }
        result = await self.uow.database["chat_operations"].update_one(
            {
                "tenantId": tenant_id,
                "operationId": operation_id,
                "state": {"$in": list(expected_states)},
            },
            {
                "$set": {"state": state, "updatedAt": datetime.now(UTC), **values},
                "$inc": {"stateVersion": 1},
            },
            **self.uow.session_option(),
        )
        return result.modified_count == 1

    async def tombstone_conversation(
        self, tenant_id: str, user_id: str, conversation_id: str
    ) -> int:
        result = await self.uow.database["chat_operations"].update_many(
            {
                "tenantId": tenant_id,
                "userId": user_id,
                "conversationId": conversation_id,
                "state": "COMPLETED",
            },
            {
                "$set": {
                    "state": "RESULT_DELETED",
                    "messageId": None,
                    "updatedAt": datetime.now(UTC),
                },
                "$inc": {"stateVersion": 1},
            },
            **self.uow.session_option(),
        )
        return result.modified_count
