"""Central API router aggregating all controller endpoints."""

from fastapi import APIRouter

from app.api.controllers.ai_usage_controller import router as ai_usage_router
from app.api.controllers.chat_controller import router as chat_router
from app.api.controllers.conversation_controller import router as conversation_router
from app.api.controllers.conversation_library_controller import (
    router as conversation_library_router,
)
from app.api.controllers.evaluation_controller import router as evaluation_router
from app.api.controllers.feedback_controller import router as feedback_router
from app.api.controllers.feedback_review_controller import (
    router as feedback_review_router,
)
from app.api.controllers.health_controller import router as health_router
from app.api.controllers.llm_controller import router as llm_router
from app.api.controllers.metrics_controller import router as metrics_router

api_router = APIRouter()

# Health endpoints at /health
api_router.include_router(health_router, prefix="/health", tags=["Health"])

# Internal Prometheus exposition at /metrics (hidden from OpenAPI, never public)
api_router.include_router(metrics_router)

# Internal LLM inference endpoints at /internal/llm/generate
api_router.include_router(llm_router)

# Public v1 API endpoints (/api/v1/...)
v1_router = APIRouter(prefix="/api/v1")
v1_router.include_router(chat_router, tags=["Chat"])
v1_router.include_router(
    conversation_router, prefix="/conversations", tags=["Conversations"]
)
v1_router.include_router(feedback_router, tags=["Feedback"])

api_router.include_router(v1_router)
api_router.include_router(feedback_review_router)
api_router.include_router(evaluation_router)
api_router.include_router(ai_usage_router)
api_router.include_router(conversation_library_router)
