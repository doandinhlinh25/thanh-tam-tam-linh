"""Keep dedicated history contract and runtime routes/patch fields aligned."""

from pathlib import Path

import httpx
import pytest
import yaml

from app.main import app
from app.schemas.conversation_library import ConversationLibraryPatch


def test_conversation_library_contract():
    contract = yaml.safe_load(
        (
            Path(__file__).parents[4] / "contracts/openapi/conversation-library.v1.yaml"
        ).read_text(encoding="utf-8")
    )
    expected = {
        (path, method)
        for path, item in contract["paths"].items()
        for method in ("get", "patch")
        if method in item
    }
    runtime = {
        (path.removeprefix("/api/v1"), method)
        for path, item in app.openapi()["paths"].items()
        if path.startswith("/api/v1/conversation-library")
        for method in ("get", "patch")
        if method in item
    }
    assert expected == runtime and len(expected) == 4
    assert set(contract["components"]["schemas"]["Patch"]["properties"]) == set(
        ConversationLibraryPatch.model_fields
    )
    patch = contract["paths"]["/conversation-library/{conversationId}"]["patch"]
    assert patch["security"] == [{"sessionCookie": [], "csrfToken": []}]
    assert contract["components"]["schemas"]["Patch"]["additionalProperties"] is False


@pytest.mark.asyncio
async def test_browser_can_preflight_patch_but_not_spoof_actor_header():
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await client.options(
            "/api/v1/conversation-library/conv-1",
            headers={
                "Origin": "http://localhost:3000",
                "Access-Control-Request-Method": "PATCH",
                "Access-Control-Request-Headers": "Content-Type,X-Tenant-Id,X-CSRF-Token",
            },
        )
        assert response.status_code == 200
        response = await client.options(
            "/api/v1/conversation-library/conv-1",
            headers={
                "Origin": "http://localhost:3000",
                "Access-Control-Request-Method": "PATCH",
                "Access-Control-Request-Headers": "X-User-Id",
            },
        )
        assert response.status_code == 400
