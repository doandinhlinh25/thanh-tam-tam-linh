import json
import socket
import threading
import time

import pytest
import uvicorn

from app.main import create_app

TOKEN = "local-test-chat-to-retrieval-token-0001"
PROOF = "ad1_" + "A" * 43
VALID_REQUEST = {
    "request_id": "network-smoke",
    "scope": "course_only",
    "tenant_id": "507f1f77bcf86cd799439011",
    "course_id": "507f1f77bcf86cd799439012",
    "actor_user_id": "507f1f77bcf86cd799439013",
    "action": "chat:ask",
    "query": "synthetic",
    "pipeline_variant": "A",
}


@pytest.fixture
def uvicorn_server(monkeypatch):
    monkeypatch.setenv("CHAT_TO_RETRIEVAL_SERVICE_TOKEN", TOKEN)
    monkeypatch.setenv("RETRIEVAL_MAX_REQUEST_BODY_BYTES", "256")
    from app.core.config import get_settings

    get_settings.cache_clear()
    config = uvicorn.Config(
        create_app(),
        host="127.0.0.1",
        port=0,
        http="h11",
        log_config=None,
        access_log=False,
        proxy_headers=False,
        timeout_graceful_shutdown=2,
    )
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    deadline = time.monotonic() + 5
    while not server.started and time.monotonic() < deadline:
        time.sleep(0.01)
    if not server.started:
        server.should_exit = True
        thread.join(timeout=2)
        pytest.fail("Uvicorn did not start on loopback")
    port = server.servers[0].sockets[0].getsockname()[1]
    yield port
    server.should_exit = True
    thread.join(timeout=3)
    get_settings.cache_clear()
    assert not thread.is_alive()


def _exchange(port, request_bytes):
    with socket.create_connection(("127.0.0.1", port), timeout=2) as client:
        client.settimeout(2)
        client.sendall(request_bytes)
        chunks = []
        while True:
            try:
                chunk = client.recv(4096)
            except ConnectionResetError:
                break
            if not chunk:
                break
            chunks.append(chunk)
    return b"".join(chunks)


def _response_status(response):
    return int(response.split(b" ", 2)[1])


def _post(port, headers, body=None):
    payload = json.dumps(VALID_REQUEST).encode() if body is None else body
    lines = [
        b"POST /internal/v1/retrieval/search HTTP/1.1\r\n",
        b"Host: 127.0.0.1\r\n",
        *[header + b"\r\n" for header in headers],
    ]
    if body is not None:
        lines.extend(
            [
                f"Content-Length: {len(payload)}\r\n".encode(),
                b"Content-Type: application/json\r\n",
            ]
        )
    lines.extend([b"Connection: close\r\n\r\n", payload])
    return _exchange(port, b"".join(lines))


def test_uvicorn_loopback_health_and_readiness_keep_fail_closed(uvicorn_server):
    live = _exchange(
        uvicorn_server, b"GET /health/live HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n"
    )
    ready = _exchange(
        uvicorn_server,
        b"GET /health/ready HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n",
    )
    assert _response_status(live) == 200
    assert _response_status(ready) == 503
    assert b"ACTOR_VERIFICATION_UNAVAILABLE" in ready


@pytest.mark.parametrize(
    "authorization",
    [
        [],
        [b"Authorization: Bearer invalid-token-value"],
    ],
)
def test_uvicorn_loopback_missing_or_invalid_service_credential_is_401(
    uvicorn_server, authorization
):
    response = _post(uvicorn_server, authorization)
    assert _response_status(response) == 401
    assert b"SERVICE_UNAUTHENTICATED" in response


@pytest.mark.parametrize(
    "authorization",
    [
        [
            f"Authorization: Bearer {TOKEN}".encode(),
            b"Authorization: Bearer invalid-token-value",
        ],
        [
            b"Authorization: Bearer invalid-token-value",
            f"Authorization: Bearer {TOKEN}".encode(),
        ],
        [
            f"Authorization: Bearer {TOKEN}".encode(),
            f"Authorization: Bearer {TOKEN}".encode(),
        ],
        [
            f"Authorization: Bearer {TOKEN}".encode(),
            b"aUtHoRiZaTiOn: Bearer invalid-token-value",
        ],
    ],
)
def test_uvicorn_loopback_duplicate_authorization_is_rejected(uvicorn_server, authorization):
    response = _post(uvicorn_server, authorization)
    assert _response_status(response) == 401
    assert b"SERVICE_UNAUTHENTICATED" in response
    assert TOKEN.encode() not in response


def test_uvicorn_loopback_single_valid_caller_stays_actor_fail_closed(uvicorn_server):
    response = _post(
        uvicorn_server,
        [
            f"Authorization: Bearer {TOKEN}".encode(),
            f"X-Actor-Delegation: {PROOF}".encode(),
        ],
        json.dumps(VALID_REQUEST).encode(),
    )
    assert _response_status(response) == 503
    assert b"ACTOR_VERIFICATION_UNAVAILABLE" in response


def test_uvicorn_loopback_oversized_declared_body_rejected(uvicorn_server):
    raw = (
        b"POST /internal/v1/retrieval/search HTTP/1.1\r\n"
        b"Host: 127.0.0.1\r\n"
        + f"Authorization: Bearer {TOKEN}\r\n".encode()
        + b"Content-Length: 257\r\nConnection: close\r\n"
        + b"Content-Type: application/json\r\n\r\n"
    )
    response = _exchange(uvicorn_server, raw)
    assert _response_status(response) == 413
    assert b"REQUEST_BODY_TOO_LARGE" in response


def test_uvicorn_loopback_chunked_over_limit_body_rejected(uvicorn_server):
    raw = (
        b"POST /internal/v1/retrieval/search HTTP/1.1\r\n"
        b"Host: 127.0.0.1\r\n"
        + f"Authorization: Bearer {TOKEN}\r\n".encode()
        + b"Transfer-Encoding: chunked\r\nConnection: close\r\n"
        + b"Content-Type: application/json\r\n\r\n"
        + b"101\r\n"
        + b"x" * 257
        + b"\r\n0\r\n\r\n"
    )
    response = _exchange(uvicorn_server, raw)
    assert _response_status(response) == 413
    assert b"REQUEST_BODY_TOO_LARGE" in response


@pytest.mark.parametrize(
    "framing",
    [
        b"Content-Length: 1\r\nContent-Length: 2\r\n",
        b"Content-Length: invalid\r\n",
        b"Content-Length: 1\r\nTransfer-Encoding: chunked\r\n",
    ],
)
def test_uvicorn_loopback_ambiguous_or_invalid_framing_is_rejected(uvicorn_server, framing):
    raw = (
        b"POST /internal/v1/retrieval/search HTTP/1.1\r\n"
        b"Host: 127.0.0.1\r\n"
        + f"Authorization: Bearer {TOKEN}\r\n".encode()
        + framing
        + b"Connection: close\r\n\r\n"
        + b"0\r\n\r\n"
    )
    response = _exchange(uvicorn_server, raw)
    assert response == b"" or _response_status(response) in {400, 413}
    assert b"ACTOR_VERIFICATION_UNAVAILABLE" not in response
