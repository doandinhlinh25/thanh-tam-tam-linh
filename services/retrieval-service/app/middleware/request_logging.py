import asyncio
import contextvars
import logging
import time
import uuid
from typing import Any

from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.observability.logging import get_service_logger

_correlation_id: contextvars.ContextVar[str | None] = contextvars.ContextVar(
    "retrieval_correlation_id", default=None
)
_ALLOWED_METHODS = frozenset({"GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"})


def current_correlation_id() -> str | None:
    return _correlation_id.get()


class RequestLoggingMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app
        self.logger = get_service_logger()

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        correlation_id = uuid.uuid4().hex
        token = _correlation_id.set(correlation_id)
        started = time.perf_counter()
        status_code = 500
        method = scope.get("method", "OTHER")
        if method not in _ALLOWED_METHODS:
            method = "OTHER"

        async def capture_send(message: Message) -> None:
            nonlocal status_code
            if message.get("type") == "http.response.start":
                status_code = int(message.get("status", 500))
            await send(message)

        try:
            await self.app(scope, receive, capture_send)
        except asyncio.CancelledError:
            self._log(
                "http.request.cancelled",
                correlation_id,
                method,
                self._route_template(scope),
                500,
                started,
                logging.INFO,
                self._trace_id(scope),
            )
            raise
        except Exception:
            self._log(
                "http.request.failed",
                correlation_id,
                method,
                self._route_template(scope),
                500,
                started,
                logging.ERROR,
                self._trace_id(scope),
            )
            raise
        else:
            event = "http.request.rejected" if status_code >= 400 else "http.request.completed"
            level = logging.WARNING if status_code >= 400 else logging.INFO
            self._log(
                event,
                correlation_id,
                method,
                self._route_template(scope),
                status_code,
                started,
                level,
                self._trace_id(scope),
            )
        finally:
            _correlation_id.reset(token)

    def _log(
        self,
        event: str,
        correlation_id: str,
        method: str,
        route: str,
        status_code: int,
        started: float,
        level: int,
        trace_id: str | None,
    ) -> None:
        self.logger.log(
            level,
            event,
            extra={
                "retrieval_event": event,
                "retrieval_fields": {
                    "correlation_id": correlation_id,
                    "trace_id": trace_id,
                    "http_method": method,
                    "route": route,
                    "http_status": status_code,
                    "duration_ms": round((time.perf_counter() - started) * 1000, 3),
                },
            },
        )

    @staticmethod
    def _trace_id(scope: Scope) -> str | None:
        value = scope.get("state", {}).get("retrieval_trace_id")
        return value if isinstance(value, str) else None

    @staticmethod
    def _route_template(scope: Scope) -> str:
        route: Any = scope.get("route")
        template = getattr(route, "path", None)
        return template if isinstance(template, str) and template.startswith("/") else "unmatched"
