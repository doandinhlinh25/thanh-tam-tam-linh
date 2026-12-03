# Retrieval infrastructure profile

This file documents the service-local reference deployment. It is not the production topology.

## Container and network

Build from this directory with the service Dockerfile and this folder as context. The image uses the pinned Python 3.13.7 Bookworm tag plus the pinned uv 0.11.19 builder image, installs from uv.lock without the dev group, and starts Uvicorn as UID/GID 10001. Tags are version-pinned but not digest-pinned; the image is not bit-for-bit reproducible.

compose.infrastructure-test.yaml is isolated from the root Compose project. The Retrieval service has no published host port and only joins an internal Docker network. The test client joins that same network under the test profile. Docker network membership is reachability only; Chat-to-Retrieval service authentication remains required and neither proves actor authorization.

The Compose profile uses read-only root filesystem, bounded /tmp, no-new-privileges, no Linux capabilities, CPU/memory/PID limits, and a 30 second default stop grace period. The Compose stop grace and the application-declared container budget use the same RETRIEVAL_CONTAINER_STOP_GRACE_SECONDS interpolation value. Startup validation requires container grace to cover the Uvicorn graceful timeout, telemetry force-flush timeout, telemetry shutdown timeout, and safety margin. Defaults require 26 seconds (15 + 2.5 + 3.5 + 5), within the 30-second stop grace. Values are provisional local test guardrails, not capacity planning. The container health check probes liveness only; Docker healthy does not mean Retrieval ready.

No real application service, data store, vector engine, gateway, or observability collector is included. Shared Compose and Gateway are unchanged. A target deployment still needs an approved private ingress/service-mesh boundary.

## HTTP server and limits

app.server configures one Uvicorn worker, h11, concurrency 32, backlog 128, keep-alive 5 seconds, graceful shutdown 15 seconds, 16 KiB maximum incomplete h11 event, proxy headers disabled, and access logs disabled. Telemetry force-flush and shutdown budgets default to 2.5 and 3.5 seconds; safety margin defaults to 5 seconds. A configured container budget below the computed sum fails Settings initialization. Local standalone execution may omit the container-only declared budget. Values are environment-configurable except workers (intentionally fixed at one). The application body cap remains 65,536 bytes. Server limits are provisional.

The installed Uvicorn 0.54.0 exposes no header-read or body-read timeout option. Keep-alive timeout does not stop a slow request body. Do not claim slow-client protection from these settings; the target ingress/server must provide bounded header and body read deadlines, connection limits, and request framing policy. No reference reverse proxy is included because the repository has no internal-proxy convention; target ingress behavior still requires separate validation.

## Logging and observability status

Application request logs use JSON fields from an allowlist: timestamp, level, service, event, internal random correlation ID, route template, method, status, and duration. The middleware never logs raw paths, query strings, request bodies, credentials, actor IDs, candidate text, or exception details. Correlation ID is generated server-side and is not authorization context.

Prometheus-compatible low-cardinality metrics are exposed at /internal/metrics and only on the service listener/private network; there is no Gateway route or host port. Request, auth, actor, body rejection, upstream and candidate-count instruments are defined; upstream/candidate instruments fire only when those components are explicitly called with the metrics object. OpenTelemetry spans cover the HTTP request, authentication and actor verification that actually execute. W3C traceparent is accepted only as propagation context; duplicate/invalid values are ignored and baggage is not propagated. No query, chunk, credentials, actor IDs or exception details are attached. OTLP span export is disabled unless OTEL_EXPORTER_OTLP_TRACES_ENDPOINT is explicitly configured; use an approved internal collector endpoint only. The SDK queue and exporter timeout are bounded. The shutdown budget is conservative configuration validation, not a hard wall-clock guarantee: SDK force-flush is processor-advisory, TracerProvider shutdown has no timeout argument, and cancelling an asyncio wait around a worker thread does not terminate an in-progress blocking call. Structured lifecycle events report whether the NoOp cleanup was not required, SDK calls returned, or an operation failed/timed out/cancelled; timeout leaves underlying worker state unknown. Uvicorn native SIGTERM re-raise can produce exit 143 after cleanup, so exit status alone is not shutdown evidence. On 2026-11-27, two isolated idle SIGTERM runs against an image built from current source logged application shutdown completion after NoOp telemetry cleanup, then exited 143 with OOMKilled=false; Compose stop completed in 643 ms and 498 ms. This confirms only the idle OTLP-disabled local Compose path. Active requests, graceful timeout, OTLP-enabled shutdown, exporter worker termination, and worst-case duration remain unverified. No collector or external telemetry call was configured. OTLP activation requires an approved destination/egress policy and a separate enabled-exporter verification gate.

## HTTPX provider client

The standalone Document client factory uses only the configured origin, explicit phase/overall timeouts and pool bounds, TLS verification, trust_env disabled, redirects disabled, empty default headers, and no default auth/cookies. The adapter adds its dedicated outbound bearer per request and never forwards inbound Authorization. The adapter and factory remain unconnected to FastAPI app startup. Injected AsyncClient remains a trusted test seam, not a production runtime dependency.

## Validation limits

On 2026-11-27, Docker Engine/Compose were available on context desktop-linux. A task-owned image and isolated local Compose project verified container identity/filesystem/resource settings, health behavior, internal-network configuration, HTTP smoke behavior, and two idle SIGTERM shutdowns. These checks do not verify the target deployment boundary, ingress/proxy behavior, actual metrics ACL, actor delegation, Document provider, or real runtime E2E.


## Candidate and actor metrics semantics

Candidate received/selected histograms share fixed buckets at 0, 1, 2, 4, 8, 10, 16, 20, 32, 50, 64, and 100; the Prometheus client adds +Inf. Bucket boundaries are static and do not vary by instance. Dashboard aggregations should account for this schema change during rolling deployments. The actor verification failure counter increments only for ACTOR_VERIFICATION_UNAVAILABLE on the normalized retrieval search route; readiness polling, liveness, metrics scraping, authentication failures and unmatched routes do not contribute. Generic HTTP request metrics continue to include health routes but exclude metrics scraping.
