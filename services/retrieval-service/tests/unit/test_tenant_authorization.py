import asyncio
import json
from datetime import UTC, datetime

import httpx
import pytest

from app.clients.tenant_authorization import (
    FailureKind,
    TenantAuthorizationConfig,
    TenantAuthorizationError,
    TenantAuthorizationHttpClient,
    TenantAuthorizationScope,
)
from app.clients.tenant_httpx_factory import create_tenant_httpx_client
from app.core.actor_delegation import OpaqueActorDelegation, ServiceBearerCredential

TENANT = "507f1f77bcf86cd799439011"
COURSE = "507f1f77bcf86cd799439012"
ACTOR = "507f1f77bcf86cd799439013"
TOKEN = "S" * 40
REF = "ad1_" + "A" * 43
NOW = datetime(2026, 1, 1, 0, 0, 10, tzinfo=UTC)


def config(**overrides):
    values = dict(
        base_url="https://tenant.internal",
        service_credential=ServiceBearerCredential(TOKEN),
        connect_timeout=0.3,
        read_timeout=0.7,
        write_timeout=0.4,
        pool_timeout=0.2,
        total_timeout=2.0,
        max_response_bytes=16384,
        max_connections=10,
        max_keepalive_connections=5,
        max_checked_at_age=10.0,
        max_future_clock_skew=1.0,
    )
    values.update(overrides)
    return TenantAuthorizationConfig(**values)


def success_data(**overrides):
    data = dict(
        allowed=True,
        actorId=ACTOR,
        tenantId=TENANT,
        courseId=COURSE,
        action="chat:ask",
        audience="retrieval",
        expiresAt="2026-01-01T00:00:40Z",
        checkedAt="2026-01-01T00:00:09Z",
    )
    data.update(overrides)
    return data


def success_body(**overrides):
    value = dict(successful=True, data=success_data(), error=None)
    value.update(overrides)
    return value


def failure_body(code):
    return {
        "successful": False,
        "data": None,
        "error": {
            "errorCode": code,
            "errorMessage": "SENSITIVE_UPSTREAM_SENTINEL",
            "fieldErrors": {},
        },
    }


class ByteStream(httpx.AsyncByteStream):
    def __init__(self, chunks):
        self.chunks = chunks
        self.started = asyncio.Event()
        self.closed = False

    async def __aiter__(self):
        self.started.set()
        for chunk in self.chunks:
            if isinstance(chunk, asyncio.Event):
                await chunk.wait()
            else:
                yield chunk

    async def aclose(self):
        self.closed = True


def make_response(status=200, body=None, headers=None, stream=None):
    if stream is None:
        raw = (
            body
            if isinstance(body, bytes)
            else json.dumps(
                success_body() if body is None else body, separators=(",", ":")
            ).encode()
        )
        stream = ByteStream([raw])
    return httpx.Response(
        status, headers=[("content-type", "application/json"), *(headers or [])], stream=stream
    )


async def invoke(
    response,
    *,
    cfg=None,
    now=NOW,
    client_headers=None,
    client_cookies=None,
    client_auth=None,
    monotonic=lambda: 5.0,
    deadline=None,
):
    async def handler(_request):
        return response

    async with httpx.AsyncClient(
        transport=httpx.MockTransport(handler),
        trust_env=False,
        headers=client_headers or {},
        cookies=client_cookies or {},
        auth=client_auth,
    ) as raw_client:
        adapter = TenantAuthorizationHttpClient(
            cfg or config(), client=raw_client, utc_now=lambda: now, monotonic=monotonic
        )
        return await adapter.authorize(
            TenantAuthorizationScope(TENANT, COURSE), OpaqueActorDelegation(REF), deadline=deadline
        )


def run(awaitable):
    return asyncio.run(awaitable)


def test_request_matches_pinned_tenant_wire_contract_and_ignores_client_defaults():
    seen = []

    async def scenario():
        def handler(request):
            seen.append(request)
            return make_response()

        async with httpx.AsyncClient(
            transport=httpx.MockTransport(handler),
            trust_env=False,
            headers={
                "Authorization": "Bearer unrelated",
                "Cookie": "browser=secret",
                "X-Actor-Delegation": "wrong",
            },
            cookies={"session": "cookie-secret"},
            auth=httpx.BasicAuth("default-user", "default-password"),
        ) as client:
            adapter = TenantAuthorizationHttpClient(config(), client=client, utc_now=lambda: NOW)
            result = await adapter.authorize(
                TenantAuthorizationScope(TENANT.upper(), COURSE.upper()), OpaqueActorDelegation(REF)
            )
            assert result.actor_id == ACTOR
            assert not client.is_closed

    run(scenario())
    request = seen[0]
    assert request.method == "POST"
    assert str(request.url) == "https://tenant.internal/internal/authorization/actor-delegation"
    assert request.headers.get_list("authorization") == [f"Bearer {TOKEN}"]
    assert request.headers.get_list("x-actor-delegation") == [REF]
    assert request.headers["content-type"] == "application/json"
    assert request.headers["accept"] == "application/json"
    assert request.headers["accept-encoding"] == "identity"
    assert "cookie" not in request.headers
    assert json.loads(request.content) == {
        "tenantId": TENANT,
        "courseId": COURSE,
        "action": "chat:ask",
    }


@pytest.mark.parametrize(
    "scope",
    [
        ("", COURSE, "chat:ask"),
        ("x" * 24, COURSE, "chat:ask"),
        (TENANT, COURSE, "document:read"),
        (1, COURSE, "chat:ask"),
    ],
)
def test_invalid_scope_fails_before_transport(scope):
    with pytest.raises((TenantAuthorizationError, ValueError)):
        TenantAuthorizationScope(*scope)


def test_valid_response_normalizes_authority_ids_and_returns_component_result():
    result = run(
        invoke(
            make_response(
                body=success_body(
                    data=success_data(
                        actorId=ACTOR.upper(), tenantId=TENANT.upper(), courseId=COURSE.upper()
                    )
                )
            )
        )
    )
    assert result.actor_id == ACTOR and result.tenant_id == TENANT
    assert result.action == "chat:ask" and result.audience == "retrieval"
    assert result.checked_at == datetime(2026, 1, 1, 0, 0, 9, tzinfo=UTC)


@pytest.mark.parametrize(
    "bad",
    [
        {"successful": "true"},
        {"successful": False},
        {"error": {}},
        {"successful": True, "data": success_data(), "error": {"x": 1}},
        {"successful": True, "data": {**success_data(), "allowed": False}, "error": None},
        {"successful": True, "data": {**success_data(), "unknown": "x"}, "error": None},
        {
            "successful": True,
            "data": {k: v for k, v in success_data().items() if k != "checkedAt"},
            "error": None,
        },
        {"successful": True, "data": {**success_data(), "actorId": "not-an-id"}, "error": None},
        {
            "successful": True,
            "data": {**success_data(), "tenantId": "507f1f77bcf86cd799439099"},
            "error": None,
        },
        {
            "successful": True,
            "data": {**success_data(), "courseId": "507f1f77bcf86cd799439099"},
            "error": None,
        },
        {"successful": True, "data": {**success_data(), "action": "document:read"}, "error": None},
        {"successful": True, "data": {**success_data(), "audience": "document"}, "error": None},
        {"successful": True, "data": {**success_data(), "allowed": 1}, "error": None},
    ],
)
def test_invalid_success_envelope_or_scope_fails_closed(bad):
    with pytest.raises(TenantAuthorizationError) as caught:
        run(invoke(make_response(body=bad)))
    assert caught.value.kind == FailureKind.UPSTREAM_INVALID_RESPONSE


@pytest.mark.parametrize(
    "expiry,checked,kind",
    [
        ("2026-01-01T00:00:10Z", "2026-01-01T00:00:09Z", FailureKind.AUTHORITY_EXPIRED),
        ("2026-01-01T00:00:40Z", "2026-01-01T00:00:40Z", FailureKind.UPSTREAM_INVALID_RESPONSE),
        ("2026-01-01T00:00:40Z", "2025-12-31T23:59:00Z", FailureKind.UPSTREAM_INVALID_RESPONSE),
        ("2026-01-01T00:00:40Z", "2026-01-01T00:00:12Z", FailureKind.UPSTREAM_INVALID_RESPONSE),
        ("2026-01-01T00:00:40", "2026-01-01T00:00:09Z", FailureKind.UPSTREAM_INVALID_RESPONSE),
    ],
)
def test_expiry_staleness_and_timestamp_profile(expiry, checked, kind):
    with pytest.raises(TenantAuthorizationError) as caught:
        run(
            invoke(
                make_response(
                    body=success_body(data=success_data(expiresAt=expiry, checkedAt=checked))
                )
            )
        )
    assert caught.value.kind == kind


@pytest.mark.parametrize(
    "status,code,kind",
    [
        (403, "ACTOR_DELEGATION_INVALID", FailureKind.ACTOR_DENIED),
        (403, "ACTOR_SESSION_INVALID", FailureKind.ACTOR_DENIED),
        (403, "ACTOR_DELEGATION_SCOPE_MISMATCH", FailureKind.ACTOR_DENIED),
        (403, "COURSE_ACCESS_DENIED", FailureKind.ACTOR_DENIED),
        (401, "SERVICE_CREDENTIAL_INVALID", FailureKind.SERVICE_AUTH_REJECTED),
        (503, "ACTOR_DELEGATION_UNAVAILABLE", FailureKind.DEPENDENCY_UNAVAILABLE),
        (503, "AUTH_SERVICE_CREDENTIAL_INVALID", FailureKind.DEPENDENCY_UNAVAILABLE),
        (503, "AUTH_DEPENDENCY_UNAVAILABLE", FailureKind.DEPENDENCY_UNAVAILABLE),
        (503, "AUTH_RESPONSE_INVALID", FailureKind.DEPENDENCY_UNAVAILABLE),
    ],
)
def test_known_failure_status_and_codes(status, code, kind):
    with pytest.raises(TenantAuthorizationError) as caught:
        run(invoke(make_response(status, failure_body(code))))
    assert caught.value.kind == kind
    assert "SENSITIVE_UPSTREAM_SENTINEL" not in str(caught.value)


@pytest.mark.parametrize(
    "status,kind",
    [
        (400, FailureKind.UPSTREAM_INVALID_RESPONSE),
        (404, FailureKind.UPSTREAM_INVALID_RESPONSE),
        (405, FailureKind.UPSTREAM_INVALID_RESPONSE),
        (413, FailureKind.UPSTREAM_INVALID_RESPONSE),
        (429, FailureKind.DEPENDENCY_UNAVAILABLE),
        (500, FailureKind.DEPENDENCY_UNAVAILABLE),
        (502, FailureKind.DEPENDENCY_UNAVAILABLE),
        (408, FailureKind.UPSTREAM_TIMEOUT),
        (504, FailureKind.UPSTREAM_TIMEOUT),
        (302, FailureKind.UPSTREAM_INVALID_RESPONSE),
    ],
)
def test_other_statuses_are_not_success(status, kind):
    with pytest.raises(TenantAuthorizationError) as caught:
        run(invoke(make_response(status, b"upstream details")))
    assert caught.value.kind == kind


@pytest.mark.parametrize("code", ["OTHER"])
def test_unknown_or_status_mismatched_403_is_invalid_response(code):
    with pytest.raises(TenantAuthorizationError) as caught:
        run(invoke(make_response(403, failure_body(code))))
    assert caught.value.kind == FailureKind.UPSTREAM_INVALID_RESPONSE


def test_duplicate_json_keys_and_nonfinite_constants_are_rejected():
    for raw in (b'{"successful":true,"successful":true}', b'{"x":NaN}'):
        with pytest.raises(TenantAuthorizationError) as caught:
            run(invoke(make_response(body=raw)))
        assert caught.value.kind == FailureKind.UPSTREAM_INVALID_RESPONSE


def test_content_type_encoding_and_duplicate_length_are_rejected():
    cases = [
        make_response(headers=[("content-type", "text/html")]),
        make_response(headers=[("content-encoding", "gzip")]),
        make_response(headers=[("content-length", "1"), ("Content-Length", "1")]),
        make_response(headers=[("content-length", "-1")]),
    ]
    for response in cases:
        with pytest.raises(TenantAuthorizationError):
            run(invoke(response))


def test_response_cap_enforced_for_streamed_body_and_stream_closed():
    body = json.dumps(success_body(), separators=(",", ":")).encode()
    stream = ByteStream([body[:20], body[20:]])
    cfg = config(max_response_bytes=len(body) - 1)
    with pytest.raises(TenantAuthorizationError):
        run(invoke(make_response(stream=stream), cfg=cfg))
    assert stream.closed


def test_exact_response_cap_is_accepted():
    body = json.dumps(success_body(), separators=(",", ":")).encode()
    stream = ByteStream([body])
    result = run(invoke(make_response(stream=stream), cfg=config(max_response_bytes=len(body))))
    assert result.actor_id == ACTOR and stream.closed


def test_deadline_expired_before_transport_and_bounded_remaining_budget():
    calls = 0

    async def handler(_request):
        nonlocal calls
        calls += 1
        return make_response()

    async def scenario():
        async with httpx.AsyncClient(
            transport=httpx.MockTransport(handler), trust_env=False
        ) as client:
            adapter = TenantAuthorizationHttpClient(
                config(), client=client, utc_now=lambda: NOW, monotonic=lambda: 5.0
            )
            with pytest.raises(TenantAuthorizationError) as caught:
                await adapter.authorize(
                    TenantAuthorizationScope(TENANT, COURSE),
                    OpaqueActorDelegation(REF),
                    deadline=4.0,
                )
            assert caught.value.kind == FailureKind.UPSTREAM_TIMEOUT

    run(scenario())
    assert calls == 0


@pytest.mark.parametrize(
    "exc,kind",
    [
        (httpx.ConnectError("secret-ish"), FailureKind.DEPENDENCY_UNAVAILABLE),
        (httpx.ConnectTimeout("timeout"), FailureKind.UPSTREAM_TIMEOUT),
        (httpx.ReadTimeout("timeout"), FailureKind.UPSTREAM_TIMEOUT),
        (httpx.WriteTimeout("timeout"), FailureKind.UPSTREAM_TIMEOUT),
        (httpx.PoolTimeout("pool"), FailureKind.DEPENDENCY_UNAVAILABLE),
    ],
)
def test_transport_failure_categories(exc, kind):
    async def scenario():
        async def handler(_request):
            raise exc

        async with httpx.AsyncClient(
            transport=httpx.MockTransport(handler), trust_env=False
        ) as client:
            adapter = TenantAuthorizationHttpClient(config(), client=client, utc_now=lambda: NOW)
            with pytest.raises(TenantAuthorizationError) as caught:
                await adapter.authorize(
                    TenantAuthorizationScope(TENANT, COURSE), OpaqueActorDelegation(REF)
                )
            assert caught.value.kind == kind
            assert "secret-ish" not in str(caught.value)

    run(scenario())


def test_injected_client_configuration_sets_safe_factory_defaults():
    client = create_tenant_httpx_client(
        config(), transport=httpx.MockTransport(lambda _: make_response())
    )
    try:
        assert client._trust_env is False and client.follow_redirects is False
        assert client.headers.get("authorization") is None
        assert client.timeout.connect == 0.3 and client.timeout.pool == 0.2
    finally:
        run(client.aclose())


def test_nonfinite_or_invalid_config_is_rejected():
    for override in (
        {"total_timeout": float("inf")},
        {"connect_timeout": True},
        {"max_connections": True},
        {"max_keepalive_connections": 11},
        {"base_url": "https://user:pass@tenant.internal"},
        {"base_url": "https://tenant.internal/path"},
        {"base_url": "https://tenant.internal?x=1"},
    ):
        with pytest.raises(ValueError):
            config(**override)


def test_status_code_mismatch_is_invalid_response():
    with pytest.raises(TenantAuthorizationError) as caught:
        run(invoke(make_response(401, failure_body("COURSE_ACCESS_DENIED"))))
    assert caught.value.kind == FailureKind.UPSTREAM_INVALID_RESPONSE


def test_response_content_length_mismatch_is_rejected_and_stream_closed():
    stream = ByteStream([b"{}"])
    response = make_response(stream=stream, headers=[("content-length", "3")])
    with pytest.raises(TenantAuthorizationError) as caught:
        run(invoke(response))
    assert caught.value.kind == FailureKind.UPSTREAM_INVALID_RESPONSE
    assert stream.closed


def test_total_deadline_cancels_stalled_body_and_closes_response():
    async def scenario():
        started = asyncio.Event()
        stream = ByteStream([started, b"never"])
        response = make_response(stream=stream)

        async def handler(_request):
            return response

        async with httpx.AsyncClient(
            transport=httpx.MockTransport(handler), trust_env=False
        ) as client:
            adapter = TenantAuthorizationHttpClient(
                config(total_timeout=0.02), client=client, utc_now=lambda: NOW
            )
            with pytest.raises(TenantAuthorizationError) as caught:
                await adapter.authorize(
                    TenantAuthorizationScope(TENANT, COURSE), OpaqueActorDelegation(REF)
                )
            assert caught.value.kind == FailureKind.UPSTREAM_TIMEOUT
            assert stream.started.is_set() and stream.closed

    run(scenario())


def test_external_cancellation_propagates_and_closes_response():
    async def scenario():
        stream = ByteStream([asyncio.Event(), b"never"])
        response = make_response(stream=stream)

        async def handler(_request):
            return response

        async with httpx.AsyncClient(
            transport=httpx.MockTransport(handler), trust_env=False
        ) as client:
            adapter = TenantAuthorizationHttpClient(config(), client=client, utc_now=lambda: NOW)
            task = asyncio.create_task(
                adapter.authorize(
                    TenantAuthorizationScope(TENANT, COURSE), OpaqueActorDelegation(REF)
                )
            )
            await stream.started.wait()
            task.cancel()
            with pytest.raises(asyncio.CancelledError):
                await task
            assert stream.closed

    run(scenario())


def test_adapter_rejects_injected_client_with_event_hooks():
    async def scenario():
        async def handler(_request):
            return make_response()

        async def hook(_request):
            return None

        async with httpx.AsyncClient(
            transport=httpx.MockTransport(handler),
            trust_env=False,
            event_hooks={"request": [hook]},
        ) as client:
            with pytest.raises(ValueError):
                TenantAuthorizationHttpClient(config(), client=client)

    run(scenario())


def test_parallel_calls_keep_delegation_references_isolated_without_cache():
    refs = ["ad1_" + "A" * 43, "ad1_" + "B" * 43]
    seen = []

    async def scenario():
        async def handler(request):
            seen.append(request.headers["x-actor-delegation"])
            await asyncio.sleep(0)
            return make_response()

        async with httpx.AsyncClient(
            transport=httpx.MockTransport(handler), trust_env=False
        ) as client:
            adapter = TenantAuthorizationHttpClient(config(), client=client, utc_now=lambda: NOW)
            await asyncio.gather(
                *(
                    adapter.authorize(
                        TenantAuthorizationScope(TENANT, COURSE), OpaqueActorDelegation(ref)
                    )
                    for ref in refs
                )
            )
            await adapter.authorize(
                TenantAuthorizationScope(TENANT, COURSE), OpaqueActorDelegation(refs[0])
            )

    run(scenario())
    assert seen.count(refs[0]) == 2
    assert seen.count(refs[1]) == 1
