"""Owner/history tools against an actual Mongo replica set; external authority is fake."""

import asyncio
import json
from datetime import UTC, datetime
from types import SimpleNamespace

import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI

from app.api.controllers.conversation_library_controller import router
from app.api.error_handlers import register_error_handlers
from app.dependencies import get_uow
from app.integrations.database.unit_of_work import UnitOfWork
from app.integrations.tenant_authorization.errors import ChatAuthorizationError
from app.repositories.mongodb.conversation_repository import MongoConversationRepository
from scripts.conversation_library_migrate import ensure_library_indexes

TENANT, USER, COURSE = "a" * 24, "b" * 24, "c" * 24
ROOT = "/api/v1/conversation-library"


@pytest_asyncio.fixture
async def library(mongo_uow):
    await ensure_library_indexes(mongo_uow.database)
    state = SimpleNamespace(
        allowed=True, denied=set(), failure=None, user=USER, checks=0
    )

    class Authority:
        async def resolve_context(self, **kw):
            state.checks += 1
            if not state.allowed or kw["session_cookie"] != "tokenAdmin=fixture":
                raise ChatAuthorizationError(
                    status_code=401,
                    error_code="SESSION_INVALID",
                    message="Invalid session",
                )
            return SimpleNamespace(
                data=SimpleNamespace(
                    user_id=state.user,
                    tenant_id=kw["tenant_id"],
                    csrf_verified=kw["csrf_token"] == "csrf-fixture",
                )
            )

        async def check_course(self, **kw):
            assert kw["action"] == "course:read"
            if state.failure:
                raise ChatAuthorizationError(
                    status_code=503,
                    error_code="DEPENDENCY_UNAVAILABLE",
                    message="Unavailable",
                )
            if kw["course_id"] in state.denied:
                raise ChatAuthorizationError(
                    status_code=403, error_code="ACCESS_DENIED", message="Denied"
                )
            return SimpleNamespace(
                data=SimpleNamespace(user_id=state.user, tenant_id=kw["tenant_id"])
            )

    app = FastAPI()
    register_error_handlers(app)
    app.include_router(router)
    app.state.settings = SimpleNamespace(
        CONVERSATION_LIBRARY_ENABLED=True, CORS_ORIGINS=["https://web.test"]
    )
    app.state.tenant_authorization_client = Authority()

    async def scoped():
        uow = UnitOfWork(mongo_uow.client, mongo_uow.database)
        try:
            yield uow
        finally:
            await uow.close()

    app.dependency_overrides[get_uow] = scoped
    now = datetime.now(UTC).replace(microsecond=0)

    async def seed(identifier="conv-1", **values):
        row = {
            "_id": identifier,
            "tenantId": TENANT,
            "ownerUserId": USER,
            "courseId": COURSE,
            "status": "active",
            "title": "Hội thoại",
            "createdAt": now,
            "updatedAt": now,
            **values,
        }
        await mongo_uow.database["conversations"].insert_one(row)
        return row

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="https://web.test",
        headers={
            "Cookie": "tokenAdmin=fixture",
            "X-Tenant-Id": TENANT,
            "Origin": "https://web.test",
            "X-CSRF-Token": "csrf-fixture",
        },
    ) as client:
        yield client, state, mongo_uow, seed, app


@pytest.mark.asyncio
async def test_metadata_survives_stale_chat_save_and_archive_is_reversible(library):
    client, _, uow, seed, _ = library
    await seed()
    repo = MongoConversationRepository(uow)
    stale = await repo.get_by_id("conv-1", TENANT, USER)
    response = await client.patch(
        ROOT + "/conv-1",
        json={"revision": 0, "title": "Tên mới", "pinned": True, "archived": True},
    )
    assert response.status_code == 200, response.text
    assert response.json()["data"]["revision"] == 1
    await repo.save(stale)
    await uow.commit()
    assert await repo.list_by_user(USER, TENANT) == []
    result = (await client.get(ROOT + "/conv-1")).json()["data"]
    assert (result["title"], result["pinned"], result["archived"]) == (
        "Tên mới",
        True,
        True,
    )
    assert (await client.get(ROOT)).json()["data"]["items"] == []
    assert (
        len((await client.get(ROOT + "?archived=archived")).json()["data"]["items"])
        == 1
    )
    assert (
        await client.patch(ROOT + "/conv-1", json={"revision": 1, "archived": False})
    ).status_code == 200
    assert len(await repo.list_by_user(USER, TENANT)) == 1


@pytest.mark.asyncio
async def test_compare_and_set_prevents_lost_updates(library):
    client, _, _, seed, _ = library
    await seed()
    responses = await asyncio.gather(
        *(
            client.patch(ROOT + "/conv-1", json={"revision": 0, "title": title})
            for title in ["A", "B"]
        )
    )
    assert sorted(r.status_code for r in responses) == [200, 409]


@pytest.mark.asyncio
async def test_search_literal_and_pin_cursor_no_duplicates(library):
    client, _, _, seed, _ = library
    await seed("conv-a", title="Literal .*", library={"pinned": True, "revision": 1})
    await seed("conv-b", title="Other", library={"pinned": False, "revision": 1})
    await seed("conv-c", title="Other")
    literal = await client.get(ROOT, params={"q": ".*"})
    assert [r["conversationId"] for r in literal.json()["data"]["items"]] == ["conv-a"]
    seen, cursor = [], None
    for _ in range(4):
        result = await client.get(
            ROOT, params={"limit": 1, **({"cursor": cursor} if cursor else {})}
        )
        assert result.status_code == 200, result.text
        data = result.json()["data"]
        seen += [r["conversationId"] for r in data["items"]]
        cursor = data["nextCursor"]
        if not cursor:
            break
        assert (
            await client.get(ROOT, params={"q": "changed", "cursor": cursor})
        ).status_code == 400
    assert seen == ["conv-a", "conv-c", "conv-b"]


@pytest.mark.asyncio
async def test_owner_tenant_course_and_dependency_boundaries(library):
    client, state, _, seed, _ = library
    await seed()
    await seed("conv-other", ownerUserId="d" * 24)
    await seed("conv-tenant", tenantId="e" * 24)
    for identifier in ("conv-other", "conv-tenant"):
        for suffix in ("", "/export"):
            assert (
                await client.get(ROOT + "/" + identifier + suffix)
            ).status_code == 404
    state.denied.add(COURSE)
    assert (await client.get(ROOT)).json()["data"]["items"] == []
    assert (await client.get(ROOT + "/conv-1/export")).status_code == 403
    state.denied.clear()
    state.failure = True
    assert (await client.get(ROOT)).status_code == 503
    state.failure = None
    state.allowed = False
    assert (await client.get(ROOT)).status_code == 401


@pytest.mark.parametrize(
    "payload",
    [
        {"revision": 0},
        {"revision": True, "pinned": True},
        {"revision": 0, "title": None},
        {"revision": 0, "title": "bad\nname"},
        {"revision": 0, "ownerUserId": USER},
        {"revision": 10**40, "pinned": True},
    ],
)
@pytest.mark.asyncio
async def test_reject_invalid_patch(library, payload):
    client, _, _, seed, _ = library
    await seed()
    assert (await client.patch(ROOT + "/conv-1", json=payload)).status_code == 400


@pytest.mark.asyncio
async def test_origin_csrf_and_query_validation(library):
    client, _, _, seed, app = library
    await seed()
    for headers in ({"Origin": "https://evil.test"}, {"X-CSRF-Token": "wrong"}):
        assert (
            await client.patch(
                ROOT + "/conv-1", headers=headers, json={"revision": 0, "pinned": True}
            )
        ).status_code == 403
    for query in (
        "?limit=101",
        "?cursor=invalid",
        "?q=a&q=b",
        "?userId=spoof",
        "?pinned=1",
    ):
        assert (await client.get(ROOT + query)).status_code == 400
    app.state.settings.CONVERSATION_LIBRARY_ENABLED = False
    assert (await client.get(ROOT)).status_code == 403


@pytest.mark.asyncio
async def test_export_named_conversation_does_not_accept_export_query_on_detail(
    library,
):
    client, _, _, seed, _ = library
    await seed("export")
    assert (await client.get(ROOT + "/export")).status_code == 200
    assert (await client.get(ROOT + "/export?format=json")).status_code == 400
    assert (
        await client.patch(
            ROOT + "/export?format=json", json={"revision": 0, "title": "New"}
        )
    ).status_code == 400
    assert (await client.get(ROOT + "/export/export?format=txt")).status_code == 200


@pytest.mark.asyncio
async def test_export_json_txt_labels_only_and_delete(library):
    client, _, uow, seed, _ = library
    row = await seed(courseId=None)
    await uow.database["messages"].insert_many(
        [
            {
                "_id": "msg-2",
                "tenantId": TENANT,
                "ownerUserId": USER,
                "conversationId": "conv-1",
                "role": "assistant",
                "content": "Answer",
                "createdAt": row["createdAt"],
            },
            {
                "_id": "msg-1",
                "tenantId": TENANT,
                "ownerUserId": USER,
                "conversationId": "conv-1",
                "role": "user",
                "content": "Question",
                "createdAt": row["createdAt"],
            },
        ]
    )
    await uow.database["citation_snapshots"].insert_one(
        {
            "_id": "citation-1",
            "tenantId": TENANT,
            "ownerUserId": USER,
            "messageId": "msg-2",
            "citationId": "c1",
            "documentId": "doc1",
            "documentName": "Lesson.pdf",
            "pageFrom": 1,
            "pageTo": 2,
            "snippet": "SECRET_SNIPPET",
            "storageKey": "SECRET_STORAGE",
            "url": "SECRET_URL",
        }
    )
    response = await client.get(ROOT + "/conv-1/export")
    assert response.status_code == 200, response.text
    data = json.loads(response.content)
    assert [m["messageId"] for m in data["messages"]] == ["msg-1", "msg-2"]
    assert data["messageCount"] == 2
    assert "SECRET" not in response.text
    assert "attachment" in response.headers["content-disposition"]
    txt = await client.get(ROOT + "/conv-1/export?format=txt")
    assert txt.status_code == 200 and "Source: Lesson.pdf" in txt.text
    assert await MongoConversationRepository(uow).delete(
        "conv-1", TENANT, USER, hard_delete=True
    )
    await uow.commit()
    assert (await client.get(ROOT + "/conv-1/export")).status_code == 404


@pytest.mark.asyncio
async def test_export_limits_and_reauthorization(library, monkeypatch):
    from app.services import conversation_library as service

    client, state, uow, seed, _ = library
    row = await seed()
    await uow.database["messages"].insert_many(
        [
            {
                "_id": f"msg-{i}",
                "tenantId": TENANT,
                "ownerUserId": USER,
                "conversationId": "conv-1",
                "role": "user",
                "content": "Q",
                "createdAt": row["createdAt"],
            }
            for i in range(3)
        ]
    )
    monkeypatch.setattr(service, "MAX_EXPORT_MESSAGES", 2)
    assert (await client.get(ROOT + "/conv-1/export")).status_code == 413
    monkeypatch.setattr(service, "MAX_EXPORT_MESSAGES", 2000)
    original = service.ConversationLibrary.export

    async def revoked(self, *args):
        result = await original(self, *args)
        state.allowed = False
        return result

    monkeypatch.setattr(service.ConversationLibrary, "export", revoked)
    assert (await client.get(ROOT + "/conv-1/export")).status_code == 401


@pytest.mark.parametrize(
    "change,expected", [("delete", 404), ("rename", 409), ("course_revoke", 403)]
)
@pytest.mark.asyncio
async def test_export_does_not_release_changed_or_revoked_snapshot(
    library, monkeypatch, change, expected
):
    from app.services.conversation_library import ConversationLibrary

    client, state, uow, seed, _ = library
    await seed()
    original = ConversationLibrary.export

    async def change_after_snapshot(self, *args):
        result = await original(self, *args)
        if change == "delete":
            await uow.database["conversations"].delete_one({"_id": "conv-1"})
        elif change == "rename":
            await uow.database["conversations"].update_one(
                {"_id": "conv-1"}, {"$inc": {"library.revision": 1}}
            )
        else:
            state.denied.add(COURSE)
        return result

    monkeypatch.setattr(ConversationLibrary, "export", change_after_snapshot)
    response = await client.get(ROOT + "/conv-1/export")
    assert response.status_code == expected, response.text
    assert response.headers["cache-control"] == "no-store"


@pytest.mark.asyncio
async def test_filtered_page_advances_without_leaking_course_or_message(library):
    client, state, _, seed, _ = library
    await seed("conv-z")
    await seed("conv-a", courseId=None)
    state.denied.add(COURSE)
    first = (await client.get(ROOT + "?limit=1")).json()["data"]
    assert first["items"] == [] and first["nextCursor"]
    second = (
        await client.get(ROOT, params={"limit": 1, "cursor": first["nextCursor"]})
    ).json()["data"]
    assert [r["conversationId"] for r in second["items"]] == ["conv-a"]
    assert (await client.get(ROOT, params={"courseId": COURSE})).status_code == 403


@pytest.mark.asyncio
async def test_identity_change_and_membership_revocation_after_read_fail_closed(
    library, monkeypatch
):
    from app.services.conversation_library import ConversationLibrary

    client, state, _, seed, _ = library
    await seed()
    original = ConversationLibrary.search

    async def revoked_after_read(self, *args):
        result = await original(self, *args)
        state.allowed = False
        return result

    monkeypatch.setattr(ConversationLibrary, "search", revoked_after_read)
    assert (await client.get(ROOT)).status_code == 401


@pytest.mark.asyncio
async def test_export_byte_bound_and_timeout(library, monkeypatch):
    from app.services import conversation_library as service

    client, _, _, seed, _ = library
    await seed()
    monkeypatch.setattr(service, "MAX_EXPORT_BYTES", 5)
    assert (await client.get(ROOT + "/conv-1/export")).status_code == 413

    async def timed_out(self, *args):
        raise TimeoutError()

    monkeypatch.setattr(service.ConversationLibrary, "get", timed_out)
    response = await client.get(ROOT + "/conv-1")
    assert response.status_code == 504
    assert response.json()["error"]["errorCode"] == "DEPENDENCY_TIMEOUT"
