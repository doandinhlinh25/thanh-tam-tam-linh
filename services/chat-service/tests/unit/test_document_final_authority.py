"""Runtime verifier protocol, live proof lifecycle and fail-closed fault checks."""

import asyncio
import hashlib
import json
import time
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock, Mock

import httpx
import pytest

from app.core.config import Settings
from app.domain.value_objects.tenant_context import TenantContext
from app.integrations.auth_actor_delegation.context import (
    DelegationIssueContext,
    OpaqueActorDelegation,
)
from app.integrations.document_final_authority import DocumentFinalAuthorityVerifier
from app.integrations.final_authority import ExposedSourceRef
from app.services.errors import FinalAuthorityUnavailableError

TENANT, COURSE, USER = "1" * 24, "2" * 24, "3" * 24
CONTEXT = TenantContext(TENANT, USER, COURSE, "request-final")
ISSUE = DelegationIssueContext(
    TENANT, COURSE, USER, "request-final", "tokenAdmin=private", "private-csrf"
)


def source():
    identity = {
        "schema_version": "evidence-id-v1",
        "request_id": ISSUE.request_id,
        "tenant_id": TENANT,
        "course_id": COURSE,
        "document_id": "document-1",
        "document_version": 2,
        "chunk_id": "chunk-1",
        "page_from": 1,
        "page_to": 2,
        "index_version": "idx-v1",
    }
    digest = hashlib.sha256(
        json.dumps(identity, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()
    return ExposedSourceRef(
        "document-1", 2, "ev1_" + digest, "chunk-1", 1, 2, "idx-v1", "a" * 64
    )


def make_verifier(handler, timeout=1):
    auth = AsyncMock()
    auth.issue.return_value = (
        OpaqueActorDelegation("ad1_" + "A" * 43),
        datetime.now(UTC) + timedelta(seconds=90),
    )
    client = httpx.AsyncClient(
        transport=httpx.MockTransport(handler), follow_redirects=False
    )
    verifier = DocumentFinalAuthorityVerifier(
        base_url="https://document.internal",
        service_token="d" * 40,
        auth_client=auth,
        timeout=timeout,
        client=client,
    )
    return verifier, auth


async def verify(verifier, **kwargs):
    return await verifier.verify_current_sources(
        context=CONTEXT,
        delegation_context=ISSUE,
        sources=[source()],
        deadline=time.monotonic() + 2,
        **kwargs,
    )


@pytest.mark.asyncio
async def test_exact_sources_and_fresh_proof_without_browser_cookie():
    calls = []

    def handle(request):
        calls.append(request)
        assert request.url.path == DocumentFinalAuthorityVerifier.PATH
        assert request.headers["Authorization"] == "Bearer " + "d" * 40
        assert request.headers["X-Actor-Delegation"] == "ad1_" + "A" * 43
        assert "cookie" not in request.headers and "x-csrf-token" not in request.headers
        body = json.loads(request.content)
        assert "text" not in body["sources"][0]
        return httpx.Response(
            200,
            json={"successful": True, "data": {**body, "allowed": True}, "error": None},
        )

    verifier, auth = make_verifier(handle)
    try:
        assert await verify(verifier) is True
        assert await verify(verifier) is True
        assert (
            len(calls) == 2 and auth.issue.await_count == auth.revoke.await_count == 2
        )
        auth.issue.assert_awaited_with(ISSUE)
    finally:
        await verifier.close()
    assert verifier._client.is_closed


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "fault",
    [
        "actor",
        "version",
        "source",
        "count",
        "allowed-int",
        "version-bool",
        "envelope",
        "redirect",
        "credential",
        "timeout",
        "oversize",
        "json",
    ],
)
async def test_response_faults_never_allow_and_revoke_proof(fault):
    def handle(request):
        body = json.loads(request.content)
        data = {**body, "allowed": True}
        if fault == "actor":
            data["actorUserId"] = "4" * 24
        if fault == "version":
            data["sources"][0]["documentVersion"] = 3
        if fault == "source":
            data["sources"][0]["chunkId"] = "other"
        if fault == "count":
            data["sources"] = []
        if fault == "allowed-int":
            data["allowed"] = 1
        if fault == "version-bool":
            data["sources"][0]["pageFrom"] = True
        if fault == "envelope":
            return httpx.Response(200, json={"data": data})
        if fault == "redirect":
            return httpx.Response(
                307, headers={"Location": "https://elsewhere.invalid"}
            )
        if fault == "credential":
            return httpx.Response(
                401,
                json={
                    "successful": False,
                    "data": None,
                    "error": {"errorCode": "SERVICE_CREDENTIAL_INVALID"},
                },
            )
        if fault == "timeout":
            raise httpx.ReadTimeout("private upstream secret", request=request)
        if fault == "oversize":
            return httpx.Response(200, content=b"x" * 40000)
        if fault == "json":
            return httpx.Response(200, content="invalid private body")
        return httpx.Response(
            200, json={"successful": True, "data": data, "error": None}
        )

    verifier, auth = make_verifier(handle)
    try:
        with pytest.raises(FinalAuthorityUnavailableError) as exc:
            await verify(verifier)
        assert "private" not in str(exc.value)
        auth.revoke.assert_awaited_once()
    finally:
        await verifier.close()


@pytest.mark.asyncio
async def test_current_source_denial_is_false_and_not_dependency_success():
    verifier, auth = make_verifier(
        lambda _: httpx.Response(
            403,
            json={
                "successful": False,
                "data": None,
                "error": {"errorCode": "SOURCE_ACCESS_DENIED"},
            },
        )
    )
    try:
        assert await verify(verifier) is False
        auth.revoke.assert_awaited_once()
    finally:
        await verifier.close()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "field,value",
    [
        ("document_version", True),
        ("evidence_id", "ev1_" + "0" * 64),
        ("chunk_id", ""),
        ("text_sha256", ""),
        ("index_version", "other"),
    ],
)
async def test_incomplete_or_unbound_source_never_requests(field, value):
    verifier, auth = make_verifier(lambda _: pytest.fail("must not request"))
    try:
        with pytest.raises(FinalAuthorityUnavailableError):
            await verifier.verify_current_sources(
                context=CONTEXT,
                delegation_context=ISSUE,
                sources=[replace(source(), **{field: value})],
                deadline=time.monotonic() + 2,
            )
        auth.issue.assert_not_awaited()
    finally:
        await verifier.close()


@pytest.mark.asyncio
async def test_cancellation_during_document_call_revokes_and_propagates():
    entered = asyncio.Event()

    async def handle(_):
        entered.set()
        await asyncio.Event().wait()

    verifier, auth = make_verifier(handle)
    task = asyncio.create_task(verify(verifier))
    await entered.wait()
    task.cancel()
    try:
        with pytest.raises(asyncio.CancelledError):
            await task
        auth.revoke.assert_awaited_once()
    finally:
        await verifier.close()


@pytest.mark.asyncio
async def test_slow_response_obeys_total_deadline_and_revokes():
    async def handle(_):
        await asyncio.Event().wait()

    verifier, auth = make_verifier(handle, timeout=0.02)
    try:
        with pytest.raises(FinalAuthorityUnavailableError):
            await verify(verifier)
        auth.revoke.assert_awaited_once()
    finally:
        await verifier.close()


@pytest.mark.parametrize(
    "url,token",
    [
        ("", "d" * 40),
        ("https://document.internal/path", "d" * 40),
        ("https://secret@document.internal", "d" * 40),
        ("https://document.internal", "t" * 40),
        ("https://document.internal", "short"),
    ],
)
def test_enabled_configuration_requires_dedicated_origin_and_token(url, token):
    settings = Settings(
        _env_file=None,
        TENANT_SERVICE_URL="https://tenant.internal",
        AUTH_SERVICE_URL="https://auth.internal",
        CHAT_SERVICE_TOKEN="t" * 40,
        CHAT_TO_RETRIEVAL_SERVICE_TOKEN="r" * 40,
        CHAT_REQUIRE_FINAL_AUTHORITY=True,
        DOCUMENT_SERVICE_URL=url,
        CHAT_TO_DOCUMENT_SERVICE_TOKEN=token,
    )
    with pytest.raises(ValueError):
        settings.validate_chat_authorization()


@pytest.mark.asyncio
@pytest.mark.parametrize("cleanup_fails", [False, True])
async def test_enabled_lifespan_owns_runtime_verifier_and_closes_other_resources(
    monkeypatch, cleanup_fails
):
    from app import main

    verifier, auth, retrieval, provider = (
        AsyncMock(),
        AsyncMock(),
        AsyncMock(),
        AsyncMock(),
    )
    verifier_factory = Mock(return_value=verifier)
    monkeypatch.setattr(main, "DocumentFinalAuthorityVerifier", verifier_factory)
    monkeypatch.setattr(main, "AuthActorDelegationClient", lambda **_: auth)
    monkeypatch.setattr(main, "RetrievalClient", lambda **_: retrieval)
    monkeypatch.setattr(main.LLMFactory, "get_chat_provider", lambda _: provider)
    monkeypatch.setattr(main, "initialize_database", AsyncMock())
    close_mongo = AsyncMock()
    monkeypatch.setattr(main, "close_database", close_mongo)
    settings = Settings(
        _env_file=None,
        TENANT_SERVICE_URL="https://tenant.internal",
        AUTH_SERVICE_URL="https://auth.internal",
        CHAT_SERVICE_TOKEN="t" * 40,
        CHAT_TO_RETRIEVAL_SERVICE_TOKEN="r" * 40,
        CHAT_REQUIRE_FINAL_AUTHORITY=True,
        DOCUMENT_SERVICE_URL="https://document.internal",
        CHAT_TO_DOCUMENT_SERVICE_TOKEN="d" * 40,
    )
    app = main.create_app(settings)
    if cleanup_fails:
        verifier.close.side_effect = RuntimeError("cleanup failed")
        with pytest.raises(RuntimeError, match="cleanup failed"):
            async with app.router.lifespan_context(app):
                assert app.state.final_authority_verifier is verifier
    else:
        async with app.router.lifespan_context(app):
            assert app.state.final_authority_verifier is verifier
    assert verifier_factory.call_args.kwargs["auth_client"] is auth
    verifier.close.assert_awaited_once()
    auth.close.assert_awaited_once()
    retrieval.close.assert_awaited_once()
    provider.aclose.assert_awaited_once()
    close_mongo.assert_awaited_once()
    assert app.state.final_authority_verifier is None


@pytest.mark.asyncio
@pytest.mark.parametrize("allowed", [True, False])
async def test_real_adapter_gates_pipeline_after_inference_and_usage(allowed):
    from app.ai.llm.schemas import LLMResponse
    from app.ai.pipeline import AIPipeline
    from app.ai.retrieval.result import RetrievalBatch
    from app.domain.value_objects.evidence import Evidence
    from app.services.errors import FinalAuthorityDeniedError

    events = []
    text = "Course deadline is December 20."

    def handle(request):
        events.append("document-check")
        body = json.loads(request.content)
        assert (
            body["sources"][0]["textSha256"]
            == hashlib.sha256(text.encode()).hexdigest()
        )
        if not allowed:
            return httpx.Response(
                403,
                json={
                    "successful": False,
                    "data": None,
                    "error": {"errorCode": "SOURCE_ACCESS_DENIED"},
                },
            )
        return httpx.Response(
            200,
            json={"successful": True, "data": {**body, "allowed": True}, "error": None},
        )

    verifier, auth = make_verifier(handle)
    ref = source()
    evidence = Evidence(
        evidence_id=ref.evidence_id,
        document_id=ref.document_id,
        document_version=ref.document_version,
        chunk_id=ref.chunk_id,
        page_from=ref.page_from,
        page_to=ref.page_to,
        text=text,
        document_name="Deadline",
        retrieval_score=0.99,
        rank=1,
    )
    retrieval = AsyncMock()
    retrieval.retrieve.return_value = RetrievalBatch(
        ISSUE.request_id, "A", "retriever", ref.index_version, "model", (evidence,)
    )
    llm = AsyncMock()

    async def infer(_):
        events.append("llm")
        return LLMResponse(
            content="Course deadline is December 20 [1].", model="synthetic"
        )

    llm.generate.side_effect = infer

    async def usage(_):
        events.append("usage")

    pipeline = AIPipeline(
        retrieval_client=retrieval,
        llm_provider=llm,
        auth_delegation_client=auth,
        final_authority_verifier=verifier,
        require_final_authority=True,
    )
    try:
        if allowed:
            result = await pipeline.run(
                "When is the deadline?", CONTEXT, ISSUE, usage_recorded=usage
            )
            assert result.result_state == "answered"
        else:
            with pytest.raises(FinalAuthorityDeniedError):
                await pipeline.run(
                    "When is the deadline?", CONTEXT, ISSUE, usage_recorded=usage
                )
        assert events == ["llm", "usage", "document-check"]
        assert auth.issue.await_count == auth.revoke.await_count == 2
    finally:
        await verifier.close()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "code,denied",
    [
        ("SESSION_INVALID", True),
        ("COURSE_ACCESS_DENIED", True),
        ("SERVICE_CREDENTIAL_INVALID", False),
    ],
)
async def test_auth_session_denial_differs_from_service_credential_failure(
    code, denied
):
    from app.integrations.auth_actor_delegation.errors import mapped_auth_error

    verifier, auth = make_verifier(lambda _: pytest.fail("must not request"))
    auth.issue.side_effect = mapped_auth_error(401, code)
    try:
        if denied:
            assert await verify(verifier) is False
        else:
            with pytest.raises(FinalAuthorityUnavailableError):
                await verify(verifier)
        auth.revoke.assert_not_awaited()
    finally:
        await verifier.close()


@pytest.mark.asyncio
async def test_slow_revoke_cannot_extend_the_verification_deadline():
    def handle(request):
        body = json.loads(request.content)
        return httpx.Response(
            200,
            json={"successful": True, "data": {**body, "allowed": True}, "error": None},
        )

    verifier, auth = make_verifier(handle, timeout=0.02)

    async def revoke(_):
        await asyncio.Event().wait()

    auth.revoke.side_effect = revoke
    started = time.monotonic()
    try:
        with pytest.raises(FinalAuthorityUnavailableError):
            await verify(verifier)
        assert time.monotonic() - started < 0.5
        auth.revoke.assert_awaited_once()
    finally:
        await verifier.close()


@pytest.mark.asyncio
async def test_contract_example_is_accepted_and_response_schema_allows_real_envelope():
    from pathlib import Path

    import yaml

    root = Path(__file__).resolve().parents[4]
    examples = json.loads(
        (root / "contracts/examples/document-source-verification.v1.json").read_text(
            encoding="utf-8"
        )
    )
    spec = yaml.safe_load(
        (root / "contracts/openapi/document-source-verification.v1.yaml").read_text(
            encoding="utf-8"
        )
    )
    schema = spec["paths"][DocumentFinalAuthorityVerifier.PATH]["post"]["responses"][
        "200"
    ]["content"]["application/json"]["schema"]["properties"]["data"]
    assert schema["additionalProperties"] is False
    assert set(schema["properties"]) == set(examples["success"]["data"])
    row = examples["request"]["sources"][0]
    ref = ExposedSourceRef(
        row["documentId"],
        row["documentVersion"],
        row["evidenceId"],
        row["chunkId"],
        row["pageFrom"],
        row["pageTo"],
        row["indexVersion"],
        row["textSha256"],
    )
    verifier, _ = make_verifier(lambda _: httpx.Response(200, json=examples["success"]))
    try:
        assert (
            await verifier.verify_current_sources(
                context=CONTEXT,
                delegation_context=ISSUE,
                sources=[ref],
                deadline=time.monotonic() + 2,
            )
            is True
        )
    finally:
        await verifier.close()
