# Handoff: chat-p04-closure

- Plan: `docs/plans/2026-12-04/chat-p04-closure.md` (APPROVED by user, 2026-12-04)
- Branch: `feat/chat-p04-closure`, created from `origin/integrate/system-final` (`bbf24a4`). The user authorized the commit, push and PR on 2026-12-04. T4 is excluded from this PR.

## Cook (2026-12-04)

### Summary

The Chat/AI owner gaps from the BRD (§25 and §26) were closed except T4. This work:

- added a least-privilege MongoDB isolation proof;
- added a Postgres-to-Mongo backfill and compare tool, tested on disposable data;
- added per-tenant usage recording and an optional daily quota;
- removed `X-User-Id` from CORS and added test evidence;
- wrote a runbook.

### Tasks

| Task | Status | Evidence |
| --- | --- | --- |
| T0 baseline | DONE | Chat: 428 passed, 1 failed (pre-existing; see "Known issue"). Retrieval: 919 passed. Mongo `rs0` was running in Docker. |
| T1 header authority | DONE | `X-User-Id` removed from CORS `allow_headers`. Two new tests: preflight with `x-user-id` returns 400; forged `X-User-Id` and `X-Owner-User-Id` on read routes are ignored. 25/25 tests in `test_chat_authorization.py` pass. |
| T2 DB principal isolation | DONE | New `mongo-auth.compose.yaml` and `test_mongodb_principal_isolation.py`. 2/2 pass on a real auth-enabled Mongo 8.0, with error code 13 for cross-DB reads and writes. `.env.example` now shows the dedicated `tt_chat_app` URI. |
| T3 backfill/compare | DONE (synthetic) | `scripts/postgres_backfill.py`. Unit and integration tests: 6/6. End-to-end run on a disposable `postgres:16` container: 50 conversations, 101 messages, 31 feedback rows. Dry-run planned 50/100/30 with 2 skips (1 orphan message, 1 foreign-user feedback). Apply inserted 50/100/30, re-apply inserted 0, compare returned `ok:true`, and the app repositories read the data back, including Vietnamese UTF-8 text. Postgres counts were unchanged afterwards (50/101/31). The container and the e2e database were removed. |
| T4 evaluation A/B/C | **BLOCKED (needs decision)** | `app/evaluation/` is a stub: `EvaluationRunner.run` and all three metrics raise `NotImplementedError`, there is no CLI entry point, and the dataset has 2 rows. There is nothing to "run". Building it is new scope. |
| T5 insufficient vs retrieval error | DONE (existing evidence) | Already covered by `test_chat_final_component.py` against real Mongo: `empty` returns 200 `insufficient_evidence` with no LLM call; unavailable returns 503, timeout 504, malformed 502. No code change was needed. |
| T6 runbook | DONE | `docs/runbooks/chat-service.md`; pointer added in the README. |
| T7 usage/quota | DONE | Unit tests 12/12; Mongo integration tests 4/4, including a public-route 429 with `Retry-After`. |

### Files changed

| File | Task | Reason |
| --- | --- | --- |
| `services/chat-service/app/main.py` | T1 | Remove `X-User-Id` from CORS |
| `services/chat-service/tests/integration/test_chat_authorization.py` | T1 | Forged-header and preflight tests |
| `services/chat-service/tests/integration/mongo-auth.compose.yaml` (new) | T2 | Disposable auth-enabled Mongo |
| `services/chat-service/tests/integration/test_mongodb_principal_isolation.py` (new) | T2 | Negative permission tests |
| `services/chat-service/.env.example` | T2, T7 | Dedicated principal URI; `CHAT_TENANT_DAILY_REQUEST_LIMIT=0` |
| `services/chat-service/scripts/postgres_backfill.py` (new) | T3 | Backfill, compare and dry-run |
| `services/chat-service/tests/unit/test_postgres_backfill.py`, `tests/integration/test_postgres_backfill_mongo.py` (new) | T3 | Tests |
| `services/chat-service/app/repositories/mongodb/usage_repository.py` (new) | T7 | `model_usage` repository and UTC-day window |
| `services/chat-service/app/integrations/database/unit_of_work.py` | T7 | `uow.usage` |
| `services/chat-service/app/services/chat_service.py` | T7 | Quota check before retrieval and LLM; usage written in the answer transaction |
| `services/chat-service/app/api/controllers/chat_controller.py` | T7 | Wire the usage repository and the limit from settings |
| `services/chat-service/app/core/config.py` | T7 | `CHAT_TENANT_DAILY_REQUEST_LIMIT` (`ge=0`, default 0) |
| `services/chat-service/app/core/exceptions.py` | T7 | `QuotaExceededException` (429, `CHAT_QUOTA_EXCEEDED`) |
| `services/chat-service/app/api/error_handlers.py` | T7 | `Retry-After` header when set |
| `services/chat-service/scripts/mongodb_migrate.py` | T7 | `usage_message` (unique) and `usage_tenant_window` indexes; drop legacy `usage_request` |
| `services/chat-service/tests/unit/test_chat_usage_quota.py`, `tests/integration/test_chat_usage_quota_mongo.py` (new) | T7 | Tests |
| `docs/runbooks/chat-service.md` (new), `services/chat-service/README.md` | T6 | Operations documentation |

### Deviations and decisions

1. **T3 has no Postgres driver.** The tool reads `psql` JSONL exports instead of connecting to Postgres, so no new dependency was added and the source cannot be modified.
2. **T7 usage key.** The pre-existing (never written) unique index on `(tenantId, requestId)` was replaced with `(tenantId, messageId)`. `X-Request-ID` is client-supplied, so the old key would let a client bypass the quota or collide. The legacy index is dropped idempotently by `mongodb_migrate`.
3. **T7 failed requests.** Requests where retrieval or the LLM fails write no usage record. The record is written in the same transaction as the answer, so a usage record exists exactly when an answer exists. The plan had said "incl. failed".
4. **T7 quota is soft under concurrency.** It uses a count-then-answer check, which is documented in the runbook. A strict quota would need an atomic counter document; this is optional future work.
5. **T5 needed no code;** the existing tests already satisfy it.

### Commands and results (final run)

- `uv run --extra dev python -m pytest -q -ra` (chat-service, with `MONGODB_TEST_URI` and `MONGODB_AUTH_TEST_URI` set): **454 passed, 1 failed**. The failure is the same pre-existing one described below.
- `uv run --extra dev ruff check app scripts <new and changed tests>`: **All checks passed**.
- Retrieval suite (T0): **919 passed**. No retrieval files were touched.

### Known issue (pre-existing, not caused by this work)

`tests/contract/test_actor_delegation_contract.py` pins the sha256 of `contracts/openapi/actor-delegation.v1.yaml`. Because `core.autocrlf=true`, this Windows checkout has CRLF line endings, so the working-copy hash is `48f6df…` while the committed LF blob is `8fe22b…`, which matches the pin. Possible fixes, both outside this plan's scope: add `contracts/openapi/*.yaml text eol=lf` to `.gitattributes`, or hash with normalized line endings.

### Outstanding / for `$test`

- T4 needs a decision. Options: (a) build an offline, deterministic chat evaluation (evidence gate, citation and refusal behaviour over the retrieval-service synthetic dataset, no LLM key); (b) build an LLM-backed evaluation, which needs a provider key and a running retrieval service; (c) defer.
- Restore drill on staging and an E2E with two real tenants (§26) are still outstanding; they belong to DevOps/QA.
- The containers `chatp04-mongo-1` (port 27018) and `chatp04auth-mongo-auth-1` (port 27019) are still running for `$test`. To stop them, run `docker compose -p chatp04 -f services/chat-service/tests/integration/mongo-replica-set.compose.yaml down` and `docker compose -p chatp04auth -f services/chat-service/tests/integration/mongo-auth.compose.yaml down`.
