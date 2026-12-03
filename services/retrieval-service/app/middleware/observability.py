import time

from opentelemetry.trace import SpanKind, Status, StatusCode
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.observability.metrics import RetrievalMetrics
from app.observability.tracing import extract_trace_context


class RequestObservabilityMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        app = scope["app"]
        metrics: RetrievalMetrics = app.state.metrics
        tracer = app.state.tracing.tracer
        state = scope.setdefault("state", {})
        started = time.perf_counter()
        status_code = 500
        is_metrics_scrape = scope.get("path") == "/internal/metrics"
        if not is_metrics_scrape:
            metrics.http_in_flight.inc()

        async def capture_send(message: Message) -> None:
            nonlocal status_code
            if message.get("type") == "http.response.start":
                status_code = int(message.get("status", 500))
            await send(message)

        method = scope.get("method", "OTHER")
        parent = extract_trace_context(scope.get("headers", []))
        with tracer.start_as_current_span(
            "retrieval.http.request",
            context=parent,
            kind=SpanKind.SERVER,
            attributes={"http.request.method": RetrievalMetrics.bounded_method(method)},
            record_exception=False,
            set_status_on_exception=False,
        ) as span:
            span_context = span.get_span_context()
            if span_context.is_valid:
                state["retrieval_trace_id"] = f"{span_context.trace_id:032x}"
            try:
                await self.app(scope, receive, capture_send)
            finally:
                route = self._route_template(scope)
                duration = time.perf_counter() - started
                error_code = state.get("retrieval_error_code")
                span.set_attribute("http.route", route)
                span.set_attribute("http.response.status_code", status_code)
                if status_code >= 500:
                    span.set_status(Status(StatusCode.ERROR))
                if not is_metrics_scrape:
                    metrics.observe_http(method, route, status_code, duration, error_code)
                    metrics.http_in_flight.dec()

    @staticmethod
    def _route_template(scope: Scope) -> str:
        route = scope.get("route")
        template = getattr(route, "path", None)
        return template if isinstance(template, str) and template.startswith("/") else "unmatched"
