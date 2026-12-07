# Handoff: chat-observability-readiness

- Plan: `docs/plans/2026-12-07/chat-observability-readiness.md` (APPROVED by user, 2026-12-07)
- Branch: `feat/chat-observability-readiness`, created from `origin/main` (`7792d1e`). Changes are **uncommitted** (no commit, push or PR without approval).

## Cook (2026-12-07)

### Summary

- Chat now exposes real Prometheus metrics with bounded labels.
- `/health/ready` checks MongoDB (bounded and cached).
- The quota 429 contract documents `CHAT_QUOTA_EXCEEDED`.

### Tasks

| Task | Status | Evidence |
| --- | --- | --- |
| M0 baseline | DONE | Branch from `origin/main`; Mongo `rs0` and auth Mongo up; baseline 454 passed, 1 failed (pre-existing contract-hash pin). |
| M1 metrics definitions | DONE | `app/observability/metrics.py`: `course_id` label removed; 5 metrics, one bounded label each; `record_*` helpers collapse unknown values to `other`/`OTHER`; latency buckets up to 60 s. |
| M2 instrumentation | DONE | `ChatService.answer_question` is now a thin wrapper around the unchanged `_answer_question`: it records outcome, refusal reason, technical-error code, tokens and total latency. Answers are counted only after commit. `AIPipeline.run` times the `retrieval` and `llm` steps. Public `metadata` is unchanged. |
| M3 `/metrics` | DONE | `app/api/controllers/metrics_controller.py`; root path; hidden from OpenAPI; not under `/api/v1`. |
| M4 readiness | DONE | `MongoReadinessProbe` (2 s timeout, 5 s cache of success and failure, one shared ping for concurrent probes) behind an overridable dependency. 200 body unchanged; 503 lists the failing checks only. `READINESS_*` settings with bounds. `/health/live` unchanged. |
| M5 contract | DONE | `chat.yaml` TooManyRequests: description and example with `CHAT_QUOTA_EXCEEDED`; contract test ties it to `QuotaExceededException`. |
| M6 docs | DONE | Runbook section 3 (readiness semantics, emergency switch, metrics table, gateway warning, alert starting points, multi-worker caveat); `.env.example`; this file. |
| M7 verification | DONE | See "Final checks". |

### Final checks

- Full chat-service suite with real Mongo (`MONGODB_TEST_URI`, `MONGODB_AUTH_TEST_URI`): **484 passed, 1 failed**. The failure is the pre-existing contract-hash pin.
- After lint-only test refactors: focused suites (health, metrics, contract routes) 38 passed, including a real `rs0` ping.
- `ruff check app scripts <changed tests>`: all checks passed.
- Side effect to know: after PR #31 merges, the evaluation runner also drives `AIPipeline`, so step latencies are recorded in that process too. This is harmless (per-process registry, not served in production).

### Tests added or changed

- `tests/unit/test_observability_metrics.py` (21): label policy, fallback buckets, classification, every outcome, quota, persistence failure, step latency, `/metrics` exposure, and no identifiers in the exposition.
- `tests/unit/test_health.py`: rewritten around an overridable probe. Existing behaviour is kept (body `{"status":"ready"}`, 503 on missing config, liveness independent). New tests cover Mongo down, the emergency switch, cache window, timeout, concurrency, uninitialized client, a real `rs0` ping and a dead server.
- `tests/contract/test_chat_routes_contract.py`: quota 429 test.
- Mutation check: removing the instrumentation makes 8 of the 21 metrics tests fail (the other 13 test the metrics module and endpoint themselves).

### Deviations

1. Instrumentation is a wrapper method instead of edits inside the persistence flow, which is lower risk and gives the same accounting.
2. Readiness reports both checks even when the config check fails (the plan did not specify an order).
3. `ActorDelegation` and `RetrievalAccessDenied` errors below HTTP 500 count as `client_error` by design of the classifier.

### Open items

- Multi-worker aggregation (Prometheus multiprocess mode) is not configured; documented.
- Dashboards and alert rules belong to DevOps.
- Same CI scope rule (`Enforce Auth-only scope`) will block a PR touching `services/chat-service/` and `contracts/openapi/chat.yaml`.
- Pre-existing failure: `tests/contract/test_actor_delegation_contract.py` (hash pin is stale after PR #25).
