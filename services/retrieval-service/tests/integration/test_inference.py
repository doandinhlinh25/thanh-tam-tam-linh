"""Exercise the inference-only HTTP boundary with a deterministic scorer."""

import httpx
import pytest

from app.core.config import get_settings
from app.inference import ROUTE, create_inference_app
from app.retrieval.reranker import RERANKER_TIMEOUT, RerankerError
from tests.integration.test_reranked_search_flow import LengthScorer, reranker

TOKEN = "synthetic-inference-credential-for-tests"
HEADERS = {"Authorization": f"Bearer {TOKEN}"}
ROW = {"passage_id": "first", "text": "private example"}
BODY = {
    "query": "private question",
    "passages": [ROW, {"passage_id": "second", "text": "longer private example"}],
}


@pytest.fixture
async def worker(monkeypatch):
    """Create a private endpoint without network or weight downloads."""
    for key, value in dict(
        ENABLED="true", TOKEN=TOKEN, BASE="base", CHECKPOINT="head", SHA256="b" * 64
    ).items():
        monkeypatch.setenv("RETRIEVAL_C_" + key, value)
    get_settings.cache_clear()
    scorer = LengthScorer()
    engine = reranker(scorer)
    app = create_inference_app(engine)
    try:
        async with app.router.lifespan_context(app):
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="http://test"
            ) as client:
                yield client, scorer
    finally:
        engine.close()
        get_settings.cache_clear()


async def test_service_auth_and_validation(worker):
    """No invalid request can invoke the model or echo private content."""
    client, scorer = worker
    assert (await client.post(ROUTE, json=BODY)).status_code == 401
    assert (
        await client.post(ROUTE, json=BODY, headers=list(HEADERS.items()) * 2)
    ).status_code == 401
    for payload in (
        BODY | {"passages": [ROW, ROW]},
        BODY | {"query": "  "},
        BODY | {"extra": True},
    ):
        response = await client.post(ROUTE, json=payload, headers=HEADERS)
        assert response.status_code == 422 and "private" not in response.text
    assert not scorer.calls


async def test_ranking_and_timeout(worker):
    """Preserve candidate IDs, return version and report timeouts explicitly."""
    client, scorer = worker
    response = await client.post(ROUTE, json=BODY, headers=HEADERS)
    assert response.status_code == 200 and "private" not in response.text
    assert response.json()["reranker_version"] == "rerank-test-v1"
    assert [row["passage_id"] for row in response.json()["ranked"]] == ["second", "first"]
    scorer.error = RerankerError(RERANKER_TIMEOUT)
    assert (await client.post(ROUTE, json=BODY, headers=HEADERS)).status_code == 504
