from prometheus_client import CollectorRegistry, Counter, Gauge, Histogram

CANDIDATE_COUNT_BUCKETS = (0, 1, 2, 4, 8, 10, 16, 20, 32, 50, 64, 100)

_ALLOWED_METHODS = frozenset({"GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"})
_ALLOWED_ROUTES = frozenset(
    {
        "/health/live",
        "/health/ready",
        "/internal/v1/retrieval/search",
        "/internal/metrics",
    }
)
_ALLOWED_ERROR_CODES = frozenset(
    {
        "INVALID_JSON",
        "INVALID_CONTENT_LENGTH",
        "REQUEST_BODY_TOO_LARGE",
        "REQUEST_VALIDATION_FAILED",
        "SERVICE_UNAUTHENTICATED",
        "SERVICE_AUTH_UNAVAILABLE",
        "ACCESS_DENIED",
        "ACTOR_VERIFICATION_UNAVAILABLE",
        "DEPENDENCY_UNAVAILABLE",
        "INDEX_VERSION_MISMATCH",
        "UPSTREAM_TIMEOUT",
        "UPSTREAM_INVALID_RESPONSE",
        "INTERNAL_ERROR",
        "NOT_FOUND",
        "HTTP_ERROR",
    }
)
_ALLOWED_DEPENDENCIES = frozenset({"tenant", "document"})
_ALLOWED_OUTCOMES = frozenset({"success", "failure", "timeout", "denied", "unavailable"})
_ALLOWED_RERANKER_OUTCOMES = frozenset({"applied", "degraded"})
_ALLOWED_RERANKER_ERRORS = frozenset(
    {
        "RERANKER_TIMEOUT",
        "RERANKER_UNAVAILABLE",
        "RERANKER_INVALID_OUTPUT",
        "RERANKER_INPUT_REJECTED",
    }
)


class RetrievalMetrics:
    """Per-app, bounded-cardinality Prometheus instruments."""

    def __init__(self) -> None:
        self.registry = CollectorRegistry(auto_describe=True)
        self.http_requests = Counter(
            "retrieval_http_requests",
            "HTTP requests completed by the Retrieval service.",
            ("method", "route", "status_class"),
            registry=self.registry,
        )
        self.http_duration = Histogram(
            "retrieval_http_request_duration_seconds",
            "Retrieval HTTP request duration.",
            ("method", "route"),
            registry=self.registry,
        )
        self.http_in_flight = Gauge(
            "retrieval_http_requests_in_flight",
            "HTTP requests currently being processed.",
            registry=self.registry,
        )
        self.body_rejected = Counter(
            "retrieval_request_body_rejected",
            "Requests rejected by body framing or size enforcement.",
            ("error_code",),
            registry=self.registry,
        )
        self.auth_failures = Counter(
            "retrieval_authentication_failures",
            "Service authentication failures.",
            ("error_code",),
            registry=self.registry,
        )
        self.actor_failures = Counter(
            "retrieval_actor_verification_failures",
            "Actor verification failures.",
            ("error_code",),
            registry=self.registry,
        )
        self.upstream_requests = Counter(
            "retrieval_upstream_requests",
            "Requests to configured upstream dependencies.",
            ("dependency", "outcome"),
            registry=self.registry,
        )
        self.upstream_errors = Counter(
            "retrieval_upstream_errors",
            "Upstream failures by bounded dependency and error code.",
            ("dependency", "error_code"),
            registry=self.registry,
        )
        self.upstream_duration = Histogram(
            "retrieval_upstream_duration_seconds",
            "Upstream request duration.",
            ("dependency",),
            registry=self.registry,
        )
        self.candidates_received = Histogram(
            "retrieval_candidates_received",
            "Candidate count returned by the Document provider.",
            buckets=CANDIDATE_COUNT_BUCKETS,
            registry=self.registry,
        )
        self.reranker_requests = Counter(
            "retrieval_reranker_requests",
            "Variant B rerank attempts by outcome; degraded means Variant A order was kept.",
            ("outcome", "error_code"),
            registry=self.registry,
        )
        self.reranker_duration = Histogram(
            "retrieval_reranker_duration_seconds",
            "Variant B rerank duration, including failed attempts.",
            registry=self.registry,
        )
        self.candidates_selected = Histogram(
            "retrieval_candidates_selected",
            "Candidate count selected for retrieval evidence.",
            buckets=CANDIDATE_COUNT_BUCKETS,
            registry=self.registry,
        )

    @staticmethod
    def bounded_method(method: str) -> str:
        return method if method in _ALLOWED_METHODS else "OTHER"

    @staticmethod
    def bounded_route(route: str) -> str:
        return route if route in _ALLOWED_ROUTES else "unmatched"

    @staticmethod
    def bounded_error(error_code: str | None) -> str:
        return error_code if error_code in _ALLOWED_ERROR_CODES else "other"

    def observe_http(
        self,
        method: str,
        route: str,
        status_code: int,
        duration_seconds: float,
        error_code: str | None,
    ) -> None:
        bounded_method = self.bounded_method(method)
        bounded_route = self.bounded_route(route)
        status_class = f"{status_code // 100}xx"
        self.http_requests.labels(bounded_method, bounded_route, status_class).inc()
        self.http_duration.labels(bounded_method, bounded_route).observe(duration_seconds)
        if error_code in {"INVALID_CONTENT_LENGTH", "REQUEST_BODY_TOO_LARGE"}:
            self.body_rejected.labels(error_code).inc()
        if error_code in {"SERVICE_UNAUTHENTICATED", "SERVICE_AUTH_UNAVAILABLE"}:
            self.auth_failures.labels(error_code).inc()
        if (
            route == "/internal/v1/retrieval/search"
            and error_code == "ACTOR_VERIFICATION_UNAVAILABLE"
        ):
            self.actor_failures.labels(error_code).inc()

    def observe_upstream(
        self, dependency: str, outcome: str, duration_seconds: float, error_code: str | None = None
    ) -> None:
        bounded_dependency = dependency if dependency in _ALLOWED_DEPENDENCIES else "other"
        bounded_outcome = outcome if outcome in _ALLOWED_OUTCOMES else "failure"
        self.upstream_requests.labels(bounded_dependency, bounded_outcome).inc()
        self.upstream_duration.labels(bounded_dependency).observe(duration_seconds)
        if bounded_outcome != "success":
            self.upstream_errors.labels(bounded_dependency, self.bounded_error(error_code)).inc()

    def observe_candidate_counts(self, received: int, selected: int) -> None:
        self.candidates_received.observe(max(0, received))
        self.candidates_selected.observe(max(0, selected))

    def observe_reranker(
        self, outcome: str, duration_seconds: float, error_code: str | None = None
    ) -> None:
        bounded_outcome = outcome if outcome in _ALLOWED_RERANKER_OUTCOMES else "degraded"
        bounded_error = (
            "none"
            if error_code is None
            else error_code
            if error_code in _ALLOWED_RERANKER_ERRORS
            else "other"
        )
        self.reranker_requests.labels(bounded_outcome, bounded_error).inc()
        self.reranker_duration.observe(max(0.0, duration_seconds))
