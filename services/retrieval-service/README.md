# Retrieval Service

Internal Python/FastAPI service for authorized course retrieval (RET-01). Chat calls it; it verifies the actor with Tenant, asks Document for ACL-filtered candidates, and returns evidence for Chat's evidence gate.

## Current implementation status

Implemented:

- Typed environment configuration with validated retrieval defaults and hard limits.
- Chat-to-Retrieval service bearer authentication using a dedicated credential.
- Actor verification through Tenant (`/internal/authorization/actor-delegation`) using the opaque `X-Actor-Delegation` reference. It runs before the Document call and again before the response is released; a changed or revoked authority is denied. Without Tenant configuration the verifier fails closed.
- `POST /internal/v1/retrieval/search` wired end to end: service auth, Tenant pre-check, Document search, Tenant post-check, with a 9-second total budget split into Tenant and Document phases.
- Dense Retrieval Variant A orchestration: full candidate validation, provider-order deduplication, final Top-K selection, and deterministic evidence IDs.
- A provisional HTTPX adapter tested with MockTransport and loopback HTTP fixtures.
- Sanitized error envelopes, liveness/readiness probes, request logs, low-cardinality metrics, and W3C tracing.
- Offline evaluation runner for Variant A on a synthetic dataset (see `evaluation/`).

Not implemented, waiting on other owners:

- Chat integration for fine-tuned C. Retrieval supports both B and C behind separate switches.
- Human-labelled evaluation data. The current evaluation set is synthetic.

The internal route must not be exposed by the public gateway. Swagger, ReDoc, and runtime OpenAPI routes are disabled in every environment; contracts/openapi/retrieval.v1.yaml is the single published contract source.

### Variant A integration

The production entry point supplies a live `document_index_probe`. With a configured
Chat bearer, Tenant verifier and both `DOCUMENT_BASE_URL` and
`RETRIEVAL_TO_DOCUMENT_TOKEN`, lifespan constructs and owns one Document HTTP
client. Readiness and each authorized search require the probe to return true.
Search charges the check to its existing Document phase. Startup failure and
shutdown close owned clients. Explicitly injected providers remain caller-owned.
Set `CHAT_TO_RETRIEVAL_SERVICE_TOKEN`, `TENANT_BASE_URL`, `RETRIEVAL_TO_TENANT_TOKEN`
and the Document settings above. Configure independent secrets through the runtime.
`GET /internal/v1/documents/index-status` uses only the Document service bearer.
The expected Qwen profile is configured with

```dotenv
RETRIEVAL_EXPECTED_INDEX_VERSION=qwen3e-0.6b-1024-v1
RETRIEVAL_EXPECTED_EMBEDDING_MODEL_VERSION=Qwen/Qwen3-Embedding-0.6B@97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3
RETRIEVAL_EXPECTED_EMBEDDING_DIMENSION=1024
```

Both `aclBeforeTopK` and `ready` must be true. A mismatch, timeout or missing
generation yields 503 on `/health/ready`. Keep B disabled. See the
[operations guide](../../docs/runbooks/linh-index.md).

Run `uv run --locked --no-sync pytest tests/integration/test_retrieval_app_flow.py -q`
to exercise the configured clients against synthetic loopback servers, including
revocation, timeout and cleanup. This does not verify a deployed Document endpoint.

## Shutdown budget

The isolated Compose profile defaults to a 30-second container stop grace. Its application settings declare that same grace value and validate it against the configured Uvicorn graceful timeout, telemetry force-flush timeout, telemetry shutdown timeout, and safety margin:

`container stop grace >= Uvicorn graceful timeout + force-flush budget + telemetry shutdown budget + safety margin`.

Defaults are 15 + 2.5 + 3.5 + 5 = 26 seconds, leaving 4 seconds within the 30-second container grace. For standalone local execution, `RETRIEVAL_CONTAINER_STOP_GRACE_SECONDS` may be omitted; configured component timeouts and safety margin still require valid positive/finite values. Compose passes one stop-grace variable to both Docker's stop period and the application declaration. A larger Uvicorn timeout requires increasing the container grace to satisfy the invariant.

The configured shutdown budget is a planning and fail-fast validation budget, not a hard wall-clock guarantee. In the installed OpenTelemetry SDK, TracerProvider shutdown has no timeout argument; BatchSpanProcessor's worker join uses a fixed 30-second default, and BatchProcessor force-flush performs blocking export without enforcing its timeout argument. The outer asyncio waits can stop awaiting a worker thread but cannot terminate an already-running call. The OTLP exporter has an HTTP timeout, but it does not provide a universal hard bound for SDK/provider cleanup. Default idle SIGTERM verification does not prove active-request draining, exporter worker termination, or a worst-case process deadline. Current Compose uses 30 seconds by default.

## Application lifecycle events

Lifecycle records use the existing retrieval_service JSON logger and fixed event names. Common bounded fields are duration_ms, outcome, telemetry_mode (disabled or otlp), operation (force_flush or provider_shutdown), reason_code, and cleanup_status (not_required, completed, incomplete, or unknown). Logs do not include exception messages, queries, actor/tenant identifiers, credentials, OTLP endpoint values, or configuration dumps.

Startup emits application_startup_started followed by application_startup_completed at the FastAPI lifespan startup boundary. These events describe application initialization only; they do not mean the actor verifier or Document provider is available and do not change readiness.

Shutdown emits application_shutdown_started before the owned tracing cleanup. With the NoOp provider, telemetry emits telemetry_shutdown_started then telemetry_shutdown_skipped with reason_code=noop_provider and cleanup_status=not_required. It does not claim exporter work occurred. With an SDK provider, each force_flush/provider_shutdown call has an operation event. force_flush=True is succeeded; False is returned_unsuccessful. A normal provider shutdown return means only that the call returned, not that every span was delivered or every worker terminated. Timeout means the outer wait stopped waiting and underlying thread state is unknown. Exceptions are reported using bounded reason codes without exception text. Cancellation is logged and re-raised.

application_shutdown_completed is emitted only after the application-owned tracing shutdown call returns. Its cleanup_status can be incomplete or unknown when suppressed telemetry failures/timeouts occurred; it does not claim ASGI server completion, process exit, queue drain, or export delivery. Cleanup exceptions and cancellation emit failure/cancelled events without a successful completion event.

Uvicorn retains native signal handling. It may finish the application lifespan and then re-raise SIGTERM, so a container exit code of 143 is expected only when lifecycle evidence and post-stop state support that interpretation. Exit 143 alone does not prove graceful shutdown.

### Default idle shutdown verification

Build the current service image under a task-owned image tag and run the canonical service-local Compose file with a unique project, synthetic service credential, blank OTLP endpoint, and no real services. Wait for liveness, run the bounded fail-closed smoke, let requests finish, then stop Retrieval with the configured Compose grace period. Inspect sanitized application JSON lifecycle events and Docker state/events. Expect application startup events in order, then telemetry NoOp skip and application shutdown completion with not_required. Exit 143 is acceptable when completion evidence is present and no OOM/forced-stop indicator appears. This verifies only idle/light completed-request shutdown with OTLP disabled.

On 2026-11-27, two isolated idle SIGTERM runs against the image built from the current source each completed the FastAPI lifespan and NoOp tracing cleanup before exiting 143. Compose stop returned 0 in 643 ms and 498 ms; application shutdown duration was about 0.5 ms, OOMKilled was false, and Docker events recorded signal 15 followed by die/143. Synthetic token and query sentinels were absent from logs. This confirms the expected Uvicorn signal re-raise for this specific idle, OTLP-disabled configuration; it does not verify in-flight draining, timeout paths, SDK exporter shutdown, or a target deployment.

### Conditional OTLP activation gate

OTLP remains disabled by default. Before enabling it in a target environment, obtain approval for the collector and egress policy and verify destination, data minimization, exporter configuration, queue/worker behavior, enabled-exporter shutdown, timeout/failure cases, and the target stop budget. OTLP-enabled container shutdown is not verified by this task; RET-VERIFY-06D requires separate approval. Active request draining, cancellation during stop, graceful-timeout behavior, and worst-case shutdown also remain unverified.

Candidate-count histograms use fixed finite boundaries 0, 1, 2, 4, 8, 10, 16, 20, 32, 50, 64, and 100, plus the Prometheus client's +Inf bucket. The actor verification failure metric counts only unavailable-verifier errors on the retrieval search operation; readiness probes are excluded. Histogram bucket changes may affect dashboard aggregation during rolling deployment.

For coverage runs, isolate both the coverage database and report outputs so ignored diagnostics are not overwritten. In PowerShell, from this directory:

```powershell
$coverageDir = Join-Path ([System.IO.Path]::GetTempPath()) ("retrieval-coverage-" + [guid]::NewGuid().ToString())
New-Item -ItemType Directory -Path $coverageDir | Out-Null
$previousCoverageFile = $env:COVERAGE_FILE
try {
    $env:COVERAGE_FILE = Join-Path $coverageDir ".coverage"
    $coverageJson = Join-Path $coverageDir "coverage.json"
    uv run --locked --no-sync pytest -q --cov=app --cov-branch --cov-report=term-missing "--cov-report=json:$coverageJson"
    if ($LASTEXITCODE -ne 0) { throw "Coverage test execution failed" }
}
finally {
    if ($null -eq $previousCoverageFile) { Remove-Item Env:COVERAGE_FILE -ErrorAction SilentlyContinue }
    else { $env:COVERAGE_FILE = $previousCoverageFile }
}
```

Check any coverage plugin/configuration before running; direct coverage commands can create other output files if configured. This example does not delete its uniquely owned temporary directory.

## Deployment security gate

The service enforces a configurable application-level request-body limit before JSON parsing and authentication. `RETRIEVAL_MAX_REQUEST_BODY_BYTES` defaults to 65536 bytes; query length remains a separate 4000-character limit. Oversized requests receive 413 `REQUEST_BODY_TOO_LARGE`; body bytes are counted as received, including for requests without Content-Length. The app does not decompress inbound request encodings, so ingress should reject unsupported encodings. The application boundary is covered by ASGI tests. RET-REV02-02 remains an OPEN deployment gate until the target ingress/server verifies body limits, connection/concurrency controls, slow-request timeouts, header handling and HTTP framing; this remains a deployment gate for RET-VERIFY-06B.

## Configuration

Use a unique credential for the Chat-to-Retrieval service pair. It must be at least 32 characters. The credential is a service caller credential and does not authorize the actor. Never reuse CHAT_SERVICE_TOKEN, which belongs to a different service integration.

Defaults are candidate K 20, final K 8, configured maximum K 100, maximum query length 4000, and maximum request body size 65536 bytes (`RETRIEVAL_MAX_REQUEST_BODY_BYTES`). The 100 and 4000 limits are provisional operational guardrails. Runtime validation rejects values outside configured limits and rejects explicit null; it does not clamp values.

Copy .env.example to a local .env and set CHAT_TO_RETRIEVAL_SERVICE_TOKEN to a locally generated non-production value. It authenticates the service caller and does not authorize an actor. Search also requires exactly one syntactically valid `X-Actor-Delegation` reference; the configured Tenant verifier independently checks the actor, tenant, course, action, audience, freshness, and expiry before and after Document search. Do not commit the populated file.

Runtime integrations remain default-off. Tenant and Document each require a fixed base URL and a distinct service credential; partial configuration leaves search unavailable. Tenant and Document credentials are never interchangeable, and browser cookies/CSRF values are never forwarded. The 9-second total request budget includes bounded Tenant pre-check, Document search, Tenant post-check, and response reserve. Readiness returns 503 until service auth and the complete verifier/provider graph are configured.

## Document provider adapter

The adapter calls `POST /internal/v1/documents/vector-search`, sends `course_only` / `chat:ask` and actor fields from the request-local Tenant-verified context, and transports the opaque delegation reference in `X-Actor-Delegation`. It never accepts raw actor claims as authorization. It omits `expectedIndexVersion` when no version is requested; explicit null is not sent. The request, response and error contract is `contracts/openapi/document.v1.yaml`; `docs/document-provider-contract-provisional.md` describes how the adapter applies it and which operational limits are still provisional. A Document 409 `INDEX_VERSION_MISMATCH` reaches Chat as 503 with the same code.

MockTransport and ASGI tests exercise the Retrieval component only. They do not verify a live Tenant or Document service, Document-side ACL prefiltering, Chat's ability to issue/forward the delegation reference, production network policy, or cross-service availability. Until the relevant owners approve and provide those capabilities, production search remains fail-closed.

The adapter disables redirects and environment proxy inheritance, sends `Accept-Encoding: identity`, rejects unsupported/ambiguous response encodings before reading, uses raw streamed bytes with a configured cap, applies explicit HTTPX phase timeouts plus an overall deadline, performs no retries, and closes the response stream on errors. Document owner 03 has not approved the encoding policy. An adapter-created HTTPX client is owned/closed by the adapter; an injected client remains caller-owned. The response-size bound protects only Retrieval from upstream Document responses.

Run isolated provider tests with `uv run --locked --no-sync pytest tests/unit/test_document_client.py tests/contract/test_document_provider_contract.py -q`. They use MockTransport and are consumer-side tests, not Document provider verification or runtime E2E.

`uv run --locked --no-sync pytest tests/e2e -q` asks questions through Chat's real pipeline and this service over loopback HTTP. Auth, Tenant, Document and the LLM are simulated, and the Document stub is checked against its OpenAPI contract. It does not verify Document's own permission checks or search quality.

## Local development

From this directory:

- Install the isolated environment: uv sync --extra dev
- Run unit and contract tests: uv run pytest -q
- Run lint: uv run ruff check .
- Check formatting: uv run ruff format --check .
- Start on loopback only: uv run --env-file .env uvicorn app.main:app --host 127.0.0.1 --port 8002

The service supports Python 3.11 or newer. Do not bind this internal service to a public interface.

## Endpoints

- GET /health/live — process liveness; does not inspect external services or credentials.
- GET /health/ready — readiness; returns 503 while service authentication, actor verification, or the Document retrieval backend is unavailable.
- POST /internal/v1/retrieval/search — authorized course search; fails closed with 503 until the Document provider is available.

Malformed JSON maps to 400 INVALID_JSON. Parsed but invalid request fields map to 422 REQUEST_VALIDATION_FAILED. FastAPI parses the request body before resolving route dependencies, so malformed JSON receives 400 before service authentication is evaluated. For parseable JSON, the service-auth dependency runs before Pydantic model validation: a missing caller credential receives 401 even if a field is invalid. Tests pin both observed cases. Error responses never include raw body, query, token, Pydantic input, or exception details.

The application body-size boundary returns 413 before auth for oversized requests. RET-REV02-02 remains an OPEN deployment gate until COOK-06 verifies ingress/server size limits, slow requests, connection/concurrency limits, HTTP framing and preservation of duplicate-Authorization rejection.

## Contract

contracts/openapi/retrieval.v1.yaml is the Chat-facing contract source of truth. The Document provider contract is still provisional. Plain tenant/course/actor JSON fields and service bearer authentication do not prove actor authorization; only the Tenant-verified `X-Actor-Delegation` reference does.

## Checks

The service has a dedicated pyproject.toml and uv.lock. Tests use httpx AsyncClient with ASGITransport for in-process requests; they are unit/contract/security tests, not runtime E2E. The `retrieval-service` GitHub workflow runs lint, the format check, and the full test suite.


## Isolated Dense Retrieval Variant A

The service-local orchestrator validates the complete normalized provider response, rejects provenance conflicts, preserves provider order, deduplicates by tenant/course/document/version/chunk identity, selects final K, and maps deterministic SHA-256 evidence IDs into the existing response DTO. It does not calculate embeddings or similarity, sort on provider score/rank, or apply thresholds. Details and provisional provider assumptions are in docs/dense-retrieval-variant-a.md.

The route calls this orchestrator once a Document provider is configured. The live capability is checked before calling vector search.


## Container and infrastructure reference

Build the isolated Retrieval image with a service-local context:

    docker build -f Dockerfile -t retrieval-service:infra-test .

The service-local Compose reference is compose.infrastructure-test.yaml. It does not publish a host port, joins only an internal network, and includes a test-profile synthetic client. Set CHAT_TO_RETRIEVAL_SERVICE_TOKEN to a throwaway local value before using Compose; do not use a real credential. The Compose project name is retrieval-infra-test. Do not start the root sandbox stack for this isolated service check.

The container runs as UID 10001 with a read-only root filesystem, a bounded temporary filesystem, dropped capabilities, no-new-privileges, and provisional CPU/memory/PID limits. Its Docker health check probes liveness only. A healthy container is not a ready retrieval service: readiness stays 503 while actor verification or the retrieval backend is unavailable.

The Uvicorn entrypoint fixes one worker and uses bounded concurrency, backlog, keep-alive, h11 incomplete-event size, and graceful shutdown settings. These do not provide header/body read deadlines. Configure and verify those at the actual ingress/server boundary before network integration. Docker CLI is present, but if its daemon is unavailable, image and Compose network tests are not verified.

Structured request logs contain an internal correlation ID, validated trace ID when available, route template, method, status, duration and event only. Low-cardinality metrics are available at internal-only /internal/metrics; the service does not publish that path through a public gateway. W3C trace propagation is enabled; OTLP export remains disabled unless an approved internal endpoint is explicitly configured. See docs/infrastructure.md for trust boundaries and deployment checks.

## Baseline reranker (Variant B, disabled by default)

`app/retrieval/reranker.py` holds a baseline cross-encoder reranker behind a `Reranker` interface ([ADR-0002](../../docs/architecture/adr/0002-reranker-variant-b.md)). It only reorders the validated, ACL-filtered candidates it receives and rejects any output that is not an exact permutation. It is disabled by default (`RETRIEVAL_RERANKER_ENABLED=false`), and while it is off the search route rejects `pipeline_variant: B` with 422. When it is on, callers opt in per request and Variant A is unchanged. The ML dependency is optional:

    uv sync --locked --extra dev --extra reranker

Timeout, load failure and invalid output raise `RerankerError` with `RERANKER_TIMEOUT`, `RERANKER_UNAVAILABLE` or `RERANKER_INVALID_OUTPUT`. `rerank_or_fallback` turns any of these into a degraded result: the Variant A order of the same candidates with `reranker_degraded=true`, a `reranker_degraded` log event and the `retrieval_reranker_requests{outcome="degraded"}` metric. It never returns 503 for a reranker failure.

## Fine-tuned reranker C

Use the [L09 runbook](../../docs/runbooks/linh-c.md) for training and deployment.
The existing authenticated search route accepts `pipeline_variant: C` only with
`RETRIEVAL_C_ENABLED=true`. The service scores ACL-filtered passages before final K
and checks the delegated actor again before release. A timeout returns the original
authorized order with `reranker_degraded=true`. Exclude these results from C metrics.
Keep A as the default. Chat must opt in separately.

For direct inference start `python -m uvicorn app.inference:create_inference_app --factory
--host 127.0.0.1 --port 8013 --no-access-log`. Use a dedicated RETRIEVAL_C_TOKEN
and POST JSON to `/internal/v1/rerank` with a Bearer header. Send only previously
authorized passages. This service has no corpus access. Never publish it through Kong.

```json
{"query":"What is a queue?", "passages":[{"passage_id":"p1","text":"Queues use FIFO."}]}
```

Returns reranker_version, ranked entries with passage_id, rank and rerank_score,
and latency_ms. Duplicate IDs, blank content and excess candidates return 422.
Unauthenticated calls return 401, timeouts 504 and model failures 503.
Maximum body size is 1 MiB with at most 100 candidates. Run one process per model
copy. Search can use its own in-process projection without running the standalone API.
