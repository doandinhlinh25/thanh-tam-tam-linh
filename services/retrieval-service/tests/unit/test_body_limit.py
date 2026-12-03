import asyncio
import json

import pytest

from app.middleware.body_limit import RequestBodyLimitMiddleware


async def invoke(messages, headers=(), limit=8, scope_type="http"):
    pending = list(messages)
    received = 0
    called = 0
    body = bytearray()
    seen = []
    sent = []

    async def receive():
        nonlocal received
        received += 1
        return pending.pop(0) if pending else {"type": "http.disconnect"}

    async def endpoint(scope, app_receive, send):
        nonlocal called
        called += 1
        while True:
            message = await app_receive()
            seen.append(message["type"])
            if message["type"] == "http.disconnect":
                break
            body.extend(message.get("body", b""))
            if not message.get("more_body", False):
                break
        payload = json.dumps({"bytes": len(body)}).encode()
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": payload})

    async def send(message):
        sent.append(message)

    await RequestBodyLimitMiddleware(endpoint, limit)(
        {"type": scope_type, "headers": list(headers)}, receive, send
    )
    start = next((m for m in sent if m["type"] == "http.response.start"), None)
    response = next((m for m in sent if m["type"] == "http.response.body"), None)
    return {
        "status": start["status"] if start else None,
        "payload": json.loads(response["body"]) if response else None,
        "received": received,
        "called": called,
        "body": bytes(body),
        "seen": seen,
    }


def req(body=b"", more=False):
    return {"type": "http.request", "body": body, "more_body": more}


@pytest.mark.asyncio
async def test_exact_default_65536_bytes_are_replayed():
    body = b"x" * 65536
    result = await invoke([req(body)], limit=65536)
    assert result["status"] == 200
    assert result["payload"] == {"bytes": 65536}
    assert result["body"] == body


@pytest.mark.asyncio
async def test_one_byte_over_default_and_multichunk_over_are_rejected_before_app():
    for messages, limit in (
        ([req(b"x" * 65537)], 65536),
        ([req(b"1234", True), req(b"56789")], 8),
    ):
        result = await invoke(messages, limit=limit)
        assert result["status"] == 413
        assert result["payload"] == {
            "successful": False,
            "data": None,
            "error": {
                "errorCode": "REQUEST_BODY_TOO_LARGE",
                "errorMessage": "Request body exceeds the allowed size.",
                "fieldErrors": {},
            },
        }
        assert result["called"] == 0
        assert result["body"] == b""


@pytest.mark.asyncio
async def test_missing_underreported_and_multichunk_lengths_count_actual_bytes():
    valid = await invoke([req(b"1234", True), req(b"5678")], limit=8)
    assert valid["status"] == 200
    assert valid["body"] == b"12345678"
    underreported = await invoke([req(b"123456789")], [(b"content-length", b"1")], limit=8)
    assert underreported["status"] == 413
    assert underreported["called"] == 0


@pytest.mark.asyncio
async def test_declared_oversize_rejected_without_reading():
    result = await invoke([req(b"x")], [(b"content-length", b"9")], limit=8)
    assert result["status"] == 413
    assert result["received"] == 0
    assert result["called"] == 0


@pytest.mark.parametrize(
    "headers",
    [
        [(b"content-length", b"abc")],
        [(b"content-length", b"-1")],
        [(b"content-length", b"1, 1")],
        [(b"content-length", b"1"), (b"Content-Length", b"1")],
        [(b"content-length", b"1"), (b"transfer-encoding", b"chunked")],
    ],
)
@pytest.mark.asyncio
async def test_bad_or_ambiguous_length_gets_sanitized_400(headers):
    result = await invoke([req(b"x")], headers, limit=8)
    assert result["status"] == 400
    assert result["payload"]["error"]["errorCode"] == "INVALID_CONTENT_LENGTH"
    assert result["payload"]["error"]["fieldErrors"] == {}
    assert result["received"] == 0
    assert result["called"] == 0


@pytest.mark.asyncio
async def test_utf8_is_counted_as_bytes_and_empty_chunks_are_allowed():
    empty = await invoke([req(b"")], limit=8)
    assert empty["status"] == 200
    assert empty["body"] == b""
    result = await invoke([req("é".encode() * 5)], limit=9)
    assert result["status"] == 413
    okay = await invoke([req(b"", True), req(b"abc", True), req(b"")], limit=8)
    assert okay["status"] == 200
    assert okay["body"] == b"abc"


@pytest.mark.asyncio
async def test_client_disconnect_is_replayed_and_cancellation_propagates():
    result = await invoke([req(b"abc", True), {"type": "http.disconnect"}], limit=8)
    assert result["seen"] == ["http.request", "http.disconnect"]

    async def cancelled():
        raise asyncio.CancelledError

    middleware = RequestBodyLimitMiddleware(lambda *_: None, 8)
    with pytest.raises(asyncio.CancelledError):
        await middleware({"type": "http", "headers": []}, cancelled, lambda _: None)


@pytest.mark.asyncio
async def test_non_http_scope_passes_through():
    called = []

    async def endpoint(scope, receive, send):
        called.append(scope["type"])

    await RequestBodyLimitMiddleware(endpoint, 8)(
        {"type": "lifespan", "headers": []}, lambda: None, lambda _: None
    )
    assert called == ["lifespan"]


@pytest.mark.asyncio
@pytest.mark.parametrize("authenticated", [False, True])
async def test_app_413_precedes_auth_and_actor_verification(
    monkeypatch, valid_request, authenticated
):
    from httpx import ASGITransport, AsyncClient

    from app.core.config import get_settings
    from app.main import create_app

    class CountingVerifier:
        def __init__(self):
            self.calls = 0

        @property
        def is_available(self):
            return True

        async def verify(self, claims):
            self.calls += 1
            raise AssertionError("oversized request reached verifier")

    monkeypatch.setenv("RETRIEVAL_MAX_REQUEST_BODY_BYTES", "64")
    get_settings.cache_clear()
    verifier = CountingVerifier()
    headers = (
        {"Authorization": "Bearer local-test-chat-to-retrieval-token-0001"} if authenticated else {}
    )
    async with AsyncClient(
        transport=ASGITransport(app=create_app(verifier)), base_url="http://test"
    ) as client:
        response = await client.post(
            "/internal/v1/retrieval/search", content=b"x" * 65, headers=headers
        )
    get_settings.cache_clear()
    assert response.status_code == 413
    assert response.json()["error"]["errorCode"] == "REQUEST_BODY_TOO_LARGE"
    assert verifier.calls == 0
