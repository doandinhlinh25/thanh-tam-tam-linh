"""Variant B through the HTTP route, with synthetic upstreams and an injected reranker."""

import asyncio
import json

import httpx
import pytest
from httpx import ASGITransport, AsyncClient

from app.clients.document_client import DocumentHttpClient
from app.core.config import get_settings
from app.main import create_app
from app.retrieval.reranker import RERANKER_UNAVAILABLE, CrossEncoderReranker, RerankerError
from tests.integration.test_retrieval_app_flow import (
    COURSE_ID,
    DOCUMENT_TOKEN,
    PROOF,
    SERVICE_TOKEN,
    TENANT_ID,
    TENANT_TOKEN,
    document_body,
    request_body,
    tenant_body,
)

A_FIELDS = {
    "request_id",
    "pipeline_variant",
    "retriever_version",
    "index_version",
    "embedding_model_version",
    "candidates",
}


class LengthScorer:
    """Ranks the longest passage first."""

    def __init__(self, error: Exception | None = None) -> None:
        self.error = error
        self.calls: list[tuple[str, list[str]]] = []

    def score(self, query, passages):
        self.calls.append((query, list(passages)))
        if self.error:
            raise self.error
        return [float(len(passage)) for passage in passages]


class StuckReranker:
    version = "rerank-stuck-v1"

    async def rerank(self, query, passages):
        await asyncio.sleep(60)


def candidates() -> list[dict[str, object]]:
    return [
        {
            "tenantId": TENANT_ID,
            "courseId": COURSE_ID,
            "chunkId": f"chunk-{index}",
            "documentId": "document-1",
            "documentVersion": 1,
            "documentName": "lesson.pdf",
            "pageFrom": index,
            "pageTo": index,
            "text": "x" * index,
            "retrievalScore": 1.0 - index / 10,
            "rank": index,
        }
        for index in (1, 2, 3)
    ]


@pytest.fixture
def run(monkeypatch):
    """Post one search and return the response and the Tenant call count."""

    async def post(reranker, *, variant="B", enabled=True, deny_call=None, **env):
        values = {
            "TENANT_BASE_URL": "https://tenant.test",
            "DOCUMENT_BASE_URL": "https://document.test",
            "RETRIEVAL_TO_TENANT_TOKEN": TENANT_TOKEN,
            "RETRIEVAL_TO_DOCUMENT_TOKEN": DOCUMENT_TOKEN,
            "RETRIEVAL_RERANKER_ENABLED": str(enabled).lower(),
            **env,
        }
        for name, value in values.items():
            monkeypatch.setenv(name, value)
        get_settings.cache_clear()
        tenant_calls = []

        async def tenant(request):
            tenant_calls.append(request)
            denied = len(tenant_calls) == deny_call
            return httpx.Response(
                403 if denied else 200,
                stream=httpx.ByteStream(json.dumps(tenant_body(allowed=not denied)).encode()),
                headers={"content-type": "application/json"},
            )

        async def document(request):
            return httpx.Response(
                200,
                stream=httpx.ByteStream(json.dumps(document_body(candidates())).encode()),
                headers={"content-type": "application/json"},
            )

        monkeypatch.setattr(
            "app.main.create_tenant_httpx_client",
            lambda _config: httpx.AsyncClient(
                transport=httpx.MockTransport(tenant), trust_env=False
            ),
        )
        provider = DocumentHttpClient(get_settings(), transport=httpx.MockTransport(document))
        app = create_app(
            document_provider=provider,
            reranker=reranker if variant != "C" else None,
            tuned=reranker if variant == "C" else None,
        )
        async with app.router.lifespan_context(app):
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://r") as client:
                response = await client.post(
                    "/internal/v1/retrieval/search",
                    json={**request_body(), "pipeline_variant": variant},
                    headers={
                        "Authorization": f"Bearer {SERVICE_TOKEN}",
                        "X-Actor-Delegation": PROOF,
                    },
                )
        await provider.aclose()
        return response, len(tenant_calls)

    return post


def reranker(scorer) -> CrossEncoderReranker:
    return CrossEncoderReranker(
        scorer, version="rerank-test-v1", timeout_seconds=2, max_candidates=10
    )


async def test_b_reorders_all_candidates_before_taking_final_k(run):
    scorer = LengthScorer()
    response, tenant_calls = await run(reranker(scorer))

    assert response.status_code == 200, response.text
    data = response.json()["data"]
    # chunk-3 is outside A's top two, so it can only appear if reranking precedes the cut.
    assert [item["chunk_id"] for item in data["candidates"]] == ["chunk-3", "chunk-2"]
    assert [item["rank"] for item in data["candidates"]] == [1, 2]
    assert data["candidates"][0]["retrieval_score"] == pytest.approx(0.7)
    assert data["pipeline_variant"] == "B"
    assert data["reranker_version"] == "rerank-test-v1"
    assert (data["reranker_applied"], data["reranker_degraded"]) == (True, False)
    assert data["degraded_reason"] is None
    assert scorer.calls == [("Find a lesson reference", ["x", "xx", "xxx"])]
    assert tenant_calls == 2


async def test_a_is_untouched_while_the_reranker_is_enabled(run):
    scorer = LengthScorer()
    response, _ = await run(reranker(scorer), variant="A")

    data = response.json()["data"]
    assert set(data) == A_FIELDS
    assert [item["chunk_id"] for item in data["candidates"]] == ["chunk-1", "chunk-2"]
    assert scorer.calls == []


async def test_b_is_rejected_while_disabled(run):
    scorer = LengthScorer()
    response, tenant_calls = await run(reranker(scorer), enabled=False)

    assert response.status_code == 422
    assert response.json()["error"]["fieldErrors"] == {"pipeline_variant": "Invalid value."}
    assert scorer.calls == [] and tenant_calls == 0


async def test_failed_reranker_keeps_document_order_and_says_so(run):
    scorer = LengthScorer(RerankerError(RERANKER_UNAVAILABLE))
    response, _ = await run(reranker(scorer))

    assert response.status_code == 200
    data = response.json()["data"]
    assert [item["chunk_id"] for item in data["candidates"]] == ["chunk-1", "chunk-2"]
    assert data["pipeline_variant"] == "B"
    assert (data["reranker_applied"], data["reranker_degraded"]) == (False, True)
    assert data["degraded_reason"] == RERANKER_UNAVAILABLE


async def test_slow_reranker_is_cut_off_by_the_request_budget_not_failed(run):
    started = asyncio.get_running_loop().time()
    response, tenant_calls = await run(
        StuckReranker(),
        RETRIEVAL_TOTAL_TIMEOUT_SECONDS="2.6",
        RETRIEVAL_TENANT_PHASE_TIMEOUT_SECONDS="0.5",
        RETRIEVAL_DOCUMENT_PHASE_TIMEOUT_SECONDS="0.5",
        RETRIEVAL_PRERELEASE_RESERVE_SECONDS="0.6",
        RETRIEVAL_RERANKER_TIMEOUT_SECONDS="2",
    )

    assert response.status_code == 200, response.text
    assert response.json()["data"]["degraded_reason"] == "RERANKER_TIMEOUT"
    assert tenant_calls == 2
    assert asyncio.get_running_loop().time() - started < 2.6


async def test_access_lost_during_reranking_releases_nothing(run):
    response, tenant_calls = await run(reranker(LengthScorer()), deny_call=2)

    assert response.status_code == 403
    assert response.json()["data"] is None
    assert "chunk-" not in response.text
    assert tenant_calls == 2


async def test_app_builds_and_closes_its_own_reranker_only_when_enabled(monkeypatch):
    closed = []
    monkeypatch.setattr(CrossEncoderReranker, "close", lambda self: closed.append(self.version))
    for enabled in ("false", "true"):
        monkeypatch.setenv("RETRIEVAL_RERANKER_ENABLED", enabled)
        get_settings.cache_clear()
        app = create_app()
        async with app.router.lifespan_context(app):
            assert closed == []
    assert closed == ["rerank-b-baseline-v1"]


async def test_tuned_search_uses_separate_flag_and_rechecks_tenant(run):
    """Allow C independently of B and check the actor again before release."""
    scorer = LengthScorer()
    disabled, _ = await run(reranker(scorer), variant="C")
    assert disabled.status_code == 422 and not scorer.calls
    cfg = dict(
        RETRIEVAL_C_ENABLED="true",
        RETRIEVAL_C_BASE="synthetic",
        RETRIEVAL_C_CHECKPOINT="test",
        RETRIEVAL_C_SHA256="a" * 64,
    )
    response, checks = await run(reranker(scorer), variant="C", enabled=False, **cfg)
    assert response.status_code == 200 and checks == 2
    result = response.json()["data"]
    assert result["pipeline_variant"] == "C" and result["reranker_applied"]
    assert result["candidates"][0]["chunk_id"] == "chunk-3"
    denied, _ = await run(reranker(scorer), variant="C", enabled=False, deny_call=2, **cfg)
    assert denied.status_code == 403 and "candidates" not in denied.text
