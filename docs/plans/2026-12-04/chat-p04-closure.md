# Plan: Chat/AI owner (P04) closure against BRD Go/No-Go

- Task ID: `chat-p04-closure`
- Status: `APPROVED (by user, 2026-12-04; revised per user answers, cook allowed, no commit/push)`
- Inputs: `docs/architecture/document.pdf` (§25 Phân công, §26 Go/No-Go); `docs/handoffs/2026-11-16-chat-mongo-migration.md`; `docs/reports/2026-11-17/*`; code at baseline
- Baseline: `check_merge_diff` at `322866b` (= `bbf24a4` + merge of `origin/main@716b43e`). `integrate/system-final` is not yet on `main`.

## 1. Objective and background

PDF §25 gives the Chat/AI owner: Mongo repo, verified identity, evaluation A/B/C, evidence/citation, usage/feedback. PDF §26 lists Go/No-Go gates. Mongo repo, verified identity and citation provenance are implemented. This plan closes the remaining gaps and produces evidence for each gate that concerns Chat.

## 2. Scope and non-goals

In scope: chat-service gaps below, evidence collection, docs/runbook.
Non-goals: Document/Tenant/Auth service work, Kong/OPA gateway config, S3/Redis/vector env, frontend, production PostgreSQL data or deletion, and **any git commit, push, merge or PR** (user: cook only for now). Work stays uncommitted on the current branch `check_merge_diff`; no new branch.

## 3. Current-state findings

Verified:
- `X-Tenant-Id` is only a tenant *selector* (`services/chat-service/app/dependencies.py:83`); identity (`user_id`, `tenant_id`) is built from the Tenant authorization response (`:104-118`). `X-User-Id` is not read, but it still appears in the CORS allow-list at `app/main.py:161-162`. Gate "no client-header authority" is therefore **likely met**; needs a negative test as evidence.
- Mongo URI/db come from env (`.env.example:8-9`, `app/core/config.py:27-28`): defaults are a shared local URI, no dedicated chat credential/role documented.
- `scripts/mongodb_migrate.py` only bootstraps indexes; there is no PostgreSQL→Mongo backfill/compare tool.
- `app/evaluation/` exists (runner, 3 metrics, reporters, `dev.jsonl`, `test.jsonl`); no committed result report found.
- No usage/quota accounting in chat (grep of `quota|usage` only hits LLM token schemas).
- No chat runbook/backup/restore/rollback doc found in `docs/`.
- Docker CLI present; earlier reports say Mongo `rs0` tests needed Docker engine.

Confirmed by user (2026-12-04): "Người 04" = Chat/AI owner; T7 (usage/quota) is in scope; T3 uses disposable test data only; Docker Desktop is available.

Assumption: no external usage/quota contract exists, so T7 stays inside chat-service (own `tt_chat_db`), with no new public endpoint.

## 4. Proposed design

Evidence-first: verify gates with tests/commands, then fill only real gaps. No change to public DTOs/routes. New code limited to a backfill/compare script, optional usage recording behind an existing contract, and docs.

## 5. Files and components affected

| Path | Change | Task |
| --- | --- | --- |
| `services/chat-service/tests/` | negative tests: forged `X-User-Id`/mismatched tenant ignored | T1 |
| `services/chat-service/app/main.py` | drop `X-User-Id` from CORS allow-headers (if no client needs it) | T1 |
| `services/chat-service/tests/integration/` | Mongo role test: chat user cannot read other DBs | T2 |
| `services/chat-service/.env.example`, `README.md` | dedicated `tt_chat_app` credential docs | T2 |
| `services/chat-service/scripts/` | backfill/compare PostgreSQL→Mongo (dry-run default) | T3 |
| `services/chat-service/app/evaluation/`, `docs/reports/2026-12-xx/` | run A/B/C eval, commit report | T4 |
| `services/chat-service/tests/` | insufficient-evidence ≠ retrieval-error test at API level | T5 |
| `docs/runbooks/chat-service.md` | readiness, backup/restore, rollback | T6 |
| `services/chat-service/app/` (new usage module + Mongo repo), `app/core/config.py`, `.env.example`, tests | record per-tenant usage events in chat DB; optional configurable limit, default off | T7 |

## 6. Ordered implementation tasks

| ID | Task | Files | Verify with | Expected | Depends on |
| --- | --- | --- | --- | --- | --- |
| T0 | Re-baseline: run chat + retrieval suites on merged tree; start Mongo `rs0` via `tests/integration/mongo-replica-set.compose.yaml` | none | `cd services/chat-service; uv run --extra dev python -m pytest -q -ra` (+ same in retrieval-service) | all pass, 0 Mongo skips | Docker engine up |
| T1 | Prove no client-header authority; remove `X-User-Id` from CORS list | `app/main.py`, new tests | pytest on new tests | forged headers ignored, 401/403/404 | T0 |
| T2 | Dedicated Mongo credential + negative permission test (chat user denied on `tt_document_db`, `tt_tenant_db`) | `.env.example`, README, integration test | pytest w/ `MONGODB_TEST_URI` for role users | access to other DB fails | T0 |
| T3 | Backfill/compare tool, dry-run first; **no Postgres deletion**; tested only on disposable Postgres/Mongo containers with synthetic data | `scripts/`, tests | run against disposable containers | counts + checksums match; idempotent | T0 |
| T4 | Run evaluation datasets A/B/C, record metrics | evaluation, report | `python -m app.evaluation.cli ...` (confirm exact args from `cli.py`) | report with citation accuracy/faithfulness | T0; LLM key |
| T5 | API-level test: no evidence → "insufficient", retrieval 5xx/timeout → technical error | tests | pytest | distinct responses | T0 |
| T6 | Runbook: readiness, index bootstrap, backup/restore drill, rollback | `docs/runbooks/` | review | doc complete | T2, T3 |
| T7 | Usage recording (tenant, user, conversation, tokens in/out, outcome) after each RAG answer, stored in `tt_chat_db`; optional per-tenant limit via env (default disabled, returns existing error style when exceeded); no new public route, DTO unchanged | `app/services/chat_service.py`, new `app/repositories/mongodb/usage_repository.py`, index bootstrap in `scripts/mongodb_migrate.py`, `app/core/config.py`, tests | pytest unit + `rs0` integration | usage written once per answer incl. failed/insufficient, tenant-scoped, limit enforced when on | T0 |

Parallel: T1, T2, T4, T5 touch different files and can run in parallel after T0; T3/T6 are sequential.

## 7. Dependencies and prerequisites

- Docker Desktop Linux engine running.
- Disposable Postgres + Mongo containers for T3 (synthetic data only).
- Gemini/LLM key for T4 (use env, never commit).
- Branch policy: stay on `check_merge_diff`, leave changes uncommitted; no commit/push/merge.

## 8. Testing and verification strategy

| Acceptance criterion | Check | Level |
| --- | --- | --- |
| AC1 | T1 tests | unit/integration |
| AC2 | T2 role test | integration |
| AC3 | T3 dry-run + compare on disposable data | integration |
| AC4 | T4 report | manual |
| AC5 | T5 tests | integration |
| AC6 | T6 doc review | manual |
| AC7 | T0 full suites | unit/integration |
| AC8 | T7 unit + integration | unit/integration |

Cannot run until prerequisites: T0/T2 (Docker), T3 (data), T4 (LLM key).

## 9. Risks and mitigations

- Docker/Mongo unavailable → report as BLOCKED, never claim pass.
- Removing `X-User-Id` from CORS could break a frontend → grep `apps/web` first.
- Backfill on real data → dry-run default, read-only source, rollback = drop target collections.
- Eval results depend on LLM nondeterminism → record model/version, run twice.
- Scope creep into other services → excluded in §2.

## 10. Acceptance criteria

- [ ] AC1: Chat ignores client-supplied user/tenant authority (test evidence).
- [ ] AC2: Chat DB principal cannot read other service DBs (test evidence).
- [ ] AC3: PostgreSQL→Mongo backfill/compare verified on disposable data; Postgres untouched.
- [ ] AC4: Evaluation report committed.
- [ ] AC5: Insufficient evidence vs retrieval failure distinguished at API level.
- [ ] AC6: Chat runbook (readiness, backup/restore, rollback) exists.
- [ ] AC7: Full chat/retrieval suites pass with zero skips.
- [ ] AC8: Usage events recorded per answer, tenant-scoped; optional limit enforced when enabled; public DTOs unchanged.

## 11. Rollback or recovery

Changes are uncommitted: revert with `git restore`/`git clean` of the touched paths only. Backfill writes only to new Mongo collections (drop to undo). No production change, no Postgres deletion.

## 12. Completion checklist

- [ ] All tasks done or explicitly deferred with approval
- [ ] Acceptance criteria verified by `$test` with evidence
- [ ] `$review` decision recorded
- [ ] Docs, config examples, migrations updated where required
- [ ] Handoff updated



