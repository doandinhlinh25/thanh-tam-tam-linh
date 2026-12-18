from unittest.mock import AsyncMock

import pytest
from pymongo.errors import DuplicateKeyError

from app.domain.entities.chat_operation import ChatOperation
from app.repositories.mongodb.chat_operation_repository import (
    MongoChatOperationRepository,
)


class _FakeDatabase:
    def __init__(self, collection):
        self.collection = collection

    def __getitem__(self, _name):
        return self.collection


class _FakeUnitOfWork:
    def __init__(self, collection):
        self.database = _FakeDatabase(collection)


def _operation(*, key_hash: str | None) -> ChatOperation:
    return ChatOperation(
        tenant_id="tenant-1",
        user_id="user-1",
        course_id="course-1",
        operation_id="operation-1",
        correlation_request_id="request-1",
        payload_fingerprint=None,
        fingerprint_key_version=None,
        key_hash=key_hash,
    )


@pytest.mark.asyncio
async def test_duplicate_operation_id_without_idempotency_key_is_not_replayed():
    collection = AsyncMock()
    collection.insert_one.side_effect = DuplicateKeyError("duplicate operation id")
    repository = MongoChatOperationRepository(_FakeUnitOfWork(collection))

    with pytest.raises(DuplicateKeyError):
        await repository.claim(_operation(key_hash=None))

    collection.find_one.assert_not_awaited()


@pytest.mark.asyncio
async def test_duplicate_key_without_matching_idempotency_record_fails_closed():
    collection = AsyncMock()
    collection.insert_one.side_effect = DuplicateKeyError("operation id collision")
    collection.find_one.return_value = None
    repository = MongoChatOperationRepository(_FakeUnitOfWork(collection))

    with pytest.raises(DuplicateKeyError):
        await repository.claim(_operation(key_hash="stable-key-hash"))

    collection.find_one.assert_awaited_once_with(
        {
            "tenantId": "tenant-1",
            "userId": "user-1",
            "keyHash": "stable-key-hash",
        }
    )
