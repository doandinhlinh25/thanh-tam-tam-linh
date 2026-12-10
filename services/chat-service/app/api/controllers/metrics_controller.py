"""Prometheus exposition endpoint (internal; not part of the public API)."""

from fastapi import APIRouter
from fastapi.responses import Response
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest

router = APIRouter()


@router.get("/metrics", include_in_schema=False)
async def metrics() -> Response:
    """Serve the process metrics in the Prometheus text format.

    Must not be routed through the public gateway (see the runbook). Values are
    per process: with several uvicorn workers each worker reports its own.
    """
    return Response(content=generate_latest(), media_type=CONTENT_TYPE_LATEST)
