import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

from app.core.config import get_settings
from app.main import create_app

SERVICE_TOKEN = "local-test-chat-to-retrieval-token-0001"


@pytest.fixture(autouse=True)
def configured_environment(monkeypatch):
    monkeypatch.setenv("APP_ENV", "test")
    monkeypatch.setenv("CHAT_TO_RETRIEVAL_SERVICE_TOKEN", SERVICE_TOKEN)
    monkeypatch.setenv("RETRIEVAL_DEFAULT_CANDIDATE_K", "20")
    monkeypatch.setenv("RETRIEVAL_DEFAULT_FINAL_K", "8")
    monkeypatch.setenv("RETRIEVAL_MAX_K", "100")
    monkeypatch.setenv("RETRIEVAL_MAX_QUERY_LENGTH", "4000")
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


@pytest_asyncio.fixture
async def client():
    async with AsyncClient(
        transport=ASGITransport(app=create_app()),
        base_url="http://retrieval.test",
    ) as test_client:
        yield test_client


@pytest.fixture
def service_headers():
    return {"Authorization": f"Bearer {SERVICE_TOKEN}"}


@pytest.fixture
def valid_request():
    return {
        "request_id": "req-test-1",
        "scope": "course_only",
        "tenant_id": "507f1f77bcf86cd799439011",
        "course_id": "507f1f77bcf86cd799439012",
        "actor_user_id": "507f1f77bcf86cd799439013",
        "action": "chat:ask",
        "query": "Where is the course outline?",
        "pipeline_variant": "A",
    }
