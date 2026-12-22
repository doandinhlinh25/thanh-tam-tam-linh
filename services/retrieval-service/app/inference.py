"""Internal inference endpoint for previously authorized query/passage pairs."""

import secrets
from contextlib import asynccontextmanager
from dataclasses import asdict
from typing import Annotated

from fastapi import FastAPI, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError

from app.core.config import get_settings
from app.middleware.body_limit import RequestBodyLimitMiddleware
from app.retrieval.reranker import RERANKER_TIMEOUT, Reranker, RerankerError, RerankPassage
from app.retrieval.tuned import build_tuned

ROUTE = "/internal/v1/rerank"
MAX_BYTES = 1048576
MAX_ITEMS = 100
Text = Annotated[
    str, StringConstraints(strict=True, strip_whitespace=True, min_length=1, max_length=8192)
]


class Passage(BaseModel):
    """Opaque identifier and candidate content already filtered by Retrieval."""

    model_config = ConfigDict(extra="forbid", strict=True)
    passage_id: str = Field(min_length=1, max_length=512, pattern=r"^\S+$")
    text: Text


class InferenceInput(BaseModel):
    """Bound the set before submitting work to the single model executor."""

    model_config = ConfigDict(extra="forbid", strict=True)
    query: Text
    passages: list[Passage] = Field(min_length=1, max_length=MAX_ITEMS)


def create_inference_app(reranker: Reranker | None = None) -> FastAPI:
    """Start a private HTTP worker with an independent service credential."""
    config = get_settings()
    if not config.retrieval_c_enabled or not config.retrieval_c_token:
        raise ValueError("Enable C and configure its dedicated credential")
    expected = ("Bearer " + config.retrieval_c_token.get_secret_value()).encode()

    @asynccontextmanager
    async def lifespan(app):
        engine = reranker or build_tuned(config, preload=True)
        app.state.engine = engine
        try:
            yield
        finally:
            if reranker is None:
                engine.close()

    app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.add_middleware(RequestBodyLimitMiddleware, max_body_bytes=MAX_BYTES)

    @app.post(ROUTE)
    async def infer(request: Request, response: Response):
        """Authenticate before parsing content and return only IDs, ranks and logits."""
        credentials = request.headers.getlist("authorization")
        if len(credentials) != 1 or not secrets.compare_digest(credentials[0].encode(), expected):
            raise HTTPException(401, "Invalid service credential")
        if (
            request.headers.get("content-type", "").partition(";")[0].strip().lower()
            != "application/json"
        ):
            raise HTTPException(415, "Expected JSON")
        try:
            body = InferenceInput.model_validate_json(await request.body())
        except ValidationError:
            raise HTTPException(422, "Invalid inference request") from None
        items = [RerankPassage(p.passage_id, p.text) for p in body.passages]
        if len(items) > config.retrieval_reranker_max_candidates or len(
            {p.passage_id for p in items}
        ) != len(items):
            raise HTTPException(422, "Invalid candidate set")
        try:
            outcome = await request.app.state.engine.rerank(body.query, items)
        except RerankerError as error:
            raise HTTPException(
                504 if error.code == RERANKER_TIMEOUT else 503, error.code
            ) from None
        response.headers["Cache-Control"] = "no-store"
        return asdict(outcome)

    return app
