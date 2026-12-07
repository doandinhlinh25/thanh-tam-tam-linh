"""Health check controller."""

from __future__ import annotations

import asyncio
import time
from collections.abc import Awaitable, Callable
from typing import Any

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse

from app.core.config import Settings, get_settings
from app.integrations.database.session import get_client

router = APIRouter()
_SETTINGS_DEPENDENCY = Depends(get_settings)


async def _ping_mongodb() -> None:
    await get_client().admin.command("ping")


class MongoReadinessProbe:
    """Bounded, cached MongoDB reachability check for readiness.

    Both success and failure are cached for ``cache_seconds`` so a burst of
    readiness probes cannot turn into a burst of database pings.
    """

    def __init__(
        self,
        *,
        timeout_seconds: float,
        cache_seconds: float,
        ping: Callable[[], Awaitable[Any]] = _ping_mongodb,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.timeout_seconds = timeout_seconds
        self.cache_seconds = cache_seconds
        self._ping = ping
        self._clock = clock
        self._cached: tuple[float, bool] | None = None
        self._lock = asyncio.Lock()
        self.pings = 0

    async def check(self) -> bool:
        async with self._lock:
            now = self._clock()
            if self._cached is not None and now - self._cached[0] < self.cache_seconds:
                return self._cached[1]
            self.pings += 1
            try:
                await asyncio.wait_for(self._ping(), timeout=self.timeout_seconds)
                healthy = True
            except Exception:  # noqa: BLE001 - any failure means "not ready"
                healthy = False
            self._cached = (self._clock(), healthy)
            return healthy


def get_mongo_readiness_probe(request: Request) -> MongoReadinessProbe:
    """One probe per application, built from the application's settings."""
    probe = getattr(request.app.state, "mongo_readiness_probe", None)
    if probe is None:
        settings = getattr(request.app.state, "settings", None) or get_settings()
        probe = MongoReadinessProbe(
            timeout_seconds=settings.READINESS_MONGO_TIMEOUT_SECONDS,
            cache_seconds=settings.READINESS_CACHE_SECONDS,
        )
        request.app.state.mongo_readiness_probe = probe
    return probe


_PROBE_DEPENDENCY = Depends(get_mongo_readiness_probe)


@router.get("")
async def get_health():
    return {"status": "ok", "service": "chat-service"}


@router.get("/live", summary="Liveness")
async def live() -> dict[str, str]:
    """Trả về alive khi tiến trình đang phục vụ HTTP (không phụ thuộc database)."""
    return {"status": "alive"}


@router.get("/ready", summary="Readiness")
async def ready(
    settings: Settings = _SETTINGS_DEPENDENCY,
    probe: MongoReadinessProbe = _PROBE_DEPENDENCY,
) -> JSONResponse:
    """Kiểm tra cấu hình và khả năng kết nối MongoDB (có giới hạn thời gian, có cache).

    Không gọi Tenant, Auth hay Retrieval để tránh lỗi dây chuyền. Phản hồi 503
    chỉ nêu tên kiểm tra thất bại, không chứa URI hay chi tiết lỗi.
    """
    config_ok = settings.is_ready()
    if settings.READINESS_CHECK_MONGODB:
        mongo_state = "ok" if await probe.check() else "fail"
    else:
        mongo_state = "skipped"
    if config_ok and mongo_state != "fail":
        return JSONResponse(status_code=200, content={"status": "ready"})
    return JSONResponse(
        status_code=503,
        content={
            "status": "not_ready",
            "checks": {"config": "ok" if config_ok else "fail", "mongodb": mongo_state},
        },
    )
