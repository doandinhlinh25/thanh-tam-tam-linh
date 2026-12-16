"""chat-p04-closure T2: least-privilege MongoDB principal isolation.

Requires an auth-enabled MongoDB (``tests/integration/mongo-auth.compose.yaml``)
and ``MONGODB_AUTH_TEST_URI`` pointing at it with an administrative account.
Creates synthetic, uniquely named databases/users and removes them afterwards.
"""

import os
import uuid
from urllib.parse import quote_plus, urlsplit

import pytest
import pytest_asyncio
from pymongo import AsyncMongoClient
from pymongo.errors import OperationFailure

UNAUTHORIZED = 13


@pytest.fixture
def admin_uri():
    uri = os.getenv("MONGODB_AUTH_TEST_URI")
    if not uri:
        pytest.skip("MONGODB_AUTH_TEST_URI is not configured; permission tests not run")
    return uri


def _principal_uri(admin_uri: str, user: str, password: str, database: str) -> str:
    parts = urlsplit(admin_uri)
    host = parts.hostname or "localhost"
    port = f":{parts.port}" if parts.port else ""
    return (
        f"mongodb://{quote_plus(user)}:{quote_plus(password)}@{host}{port}/"
        f"{database}?authSource={database}&directConnection=true"
    )


@pytest_asyncio.fixture
async def principals(admin_uri):
    suffix = uuid.uuid4().hex[:8]
    chat_db = f"tt_chat_db_{suffix}"
    doc_db = f"tt_document_db_{suffix}"
    password = uuid.uuid4().hex
    admin = AsyncMongoClient(admin_uri, serverSelectionTimeoutMS=3000)
    created = []
    try:
        for db_name, user in ((chat_db, "tt_chat_app"), (doc_db, "tt_document_app")):
            await admin[db_name].command(
                "createUser",
                user,
                pwd=password,
                roles=[{"role": "readWrite", "db": db_name}],
            )
            created.append((db_name, user))
        await admin[chat_db]["messages"].insert_one({"_id": "m1", "content": "chat"})
        await admin[doc_db]["documents"].insert_one({"_id": "d1", "name": "doc"})
        yield {
            "chat": _principal_uri(admin_uri, "tt_chat_app", password, chat_db),
            "document": _principal_uri(admin_uri, "tt_document_app", password, doc_db),
            "chat_db": chat_db,
            "doc_db": doc_db,
        }
    finally:
        for db_name, user in created:
            await admin[db_name].command("dropUser", user)
        for db_name in (chat_db, doc_db):
            await admin.drop_database(db_name)
        await admin.close()


async def _assert_denied(coro):
    with pytest.raises(OperationFailure) as raised:
        await coro
    assert raised.value.code == UNAUTHORIZED


@pytest.mark.asyncio
async def test_chat_principal_reads_and_writes_only_chat_db(principals):
    client = AsyncMongoClient(principals["chat"], serverSelectionTimeoutMS=3000)
    try:
        own = client[principals["chat_db"]]
        assert (await own["messages"].find_one({"_id": "m1"}))["content"] == "chat"
        await own["messages"].insert_one({"_id": "m2"})

        other = client[principals["doc_db"]]
        await _assert_denied(other["documents"].find_one({"_id": "d1"}))
        await _assert_denied(other["documents"].insert_one({"_id": "x"}))
        await _assert_denied(client["tt_tenant_db"]["tenants"].find_one({}))
        await _assert_denied(client["tt_auth_db"]["users"].find_one({}))
        # listDatabases succeeds but MongoDB filters it to authorized databases.
        listed = await client.admin.command(
            "listDatabases", nameOnly=True, authorizedDatabases=True
        )
        assert {d["name"] for d in listed["databases"]} == {principals["chat_db"]}
    finally:
        await client.close()


@pytest.mark.asyncio
async def test_document_principal_cannot_read_chat_db(principals):
    client = AsyncMongoClient(principals["document"], serverSelectionTimeoutMS=3000)
    try:
        await _assert_denied(
            client[principals["chat_db"]]["messages"].find_one({"_id": "m1"})
        )
        await _assert_denied(
            client[principals["chat_db"]]["messages"].delete_many({})
        )
    finally:
        await client.close()
