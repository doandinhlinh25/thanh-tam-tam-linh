# AI evaluation management backend

## Request and state

User: “Bộ đánh giá AI và xuất kết quả … chỉ làm backend, các phần khác giữ nguyên”.
Implementation requested directly; bounded decisions recorded in
`docs/plans/2026-12-11/ai-evaluation-api.md`. Worktree:
`C:/Users/ASUS/.codex/worktrees/duy-tam-ai-evaluation-20261211/thanh-tam-tam-linh`.
Branch `feat/duy-tam-ai-evaluation-api-20261211`, main baseline `a5002d2`.
No commit, push, PR, merge, deployment or real-data migration performed.
Existing uncommitted review docs in the old checkout remain untouched.

## Cook completed

- Chat-owned Mongo evaluation sets, revision CAS, question replacement CRUD,
  source labels, immutable run snapshots, history and per-case state/progress.
- Current Tenant owner/admin or assigned lecturer scope, service credentials,
  Origin/CSRF mutations and extra chat:ask before executing live pipeline.
  Existing CourseService reused; no Auth service/membership reimplementation.
- Request-driven advance executes one real AIPipeline case, with borrowed actual
  app clients; no synthetic CLI imports, no persisted browser/delegation proof.
- Idempotency, per-course active guard, transaction reservations, daily tenant
  case budget, lease/cancel/expired-attempt fencing and technical error reporting.
- Actual returned candidate recall, expected citation agreement, explicit lexical
  reference F1 and refusal correctness. Unmeasurable values stay null/reasoned.
- Current-ACL CSV/JSON exports, bounded bodies and spreadsheet formula protection;
  revision/run status/provenance retained so partial exports are not full results.
- Exact gateway routes, additive migration command, feature default-off settings,
  OpenAPI/examples and operating guide. Existing CLI/frontend unchanged.

## Verification

- Initial focused API/pipeline/Mongo + metric/export checks:17 passed.
- Initial broad Python run:542 passed,1 failed,2 skipped. The failure was the old
  Chat contract test's exact route set, which did not include the newly registered
  management contract. Updated only its composition with the new contract;
  preserved the original PUBLIC_ROUTES checks and added separate exact evaluation
  path/ref/input-schema tests. Rerun:544 passed,2 skipped,1 dependency warning.
- Final focused suite after CSV metadata additions:19 passed (native replica set,
  actual ASGI controllers and actual AIPipeline; only external authority/model
  I/O faked). HTTP Tenant/Auth policy fixture:1 passed, including lecturer
  assignment revocation, student/service denial and CSRF.
- `npm test`:95 passed across root/shared/platform/Auth/Actor suites, build included.
  `npm run build` and `npm run typecheck`:passed.
- Gateway/operations static checks:14 passed; include evaluation exact methods,
  prefix/suffix denial and retries=0 for model-triggering requests.
- Ruff initially identified12 import/unused-import issues in new files; fixed
  those and formatted only11 new Python files. Final lint and format checks pass.
- Diff whitespace check and CI scope allowlist check pass. Frontend, offline
  evaluation CLI, Auth/Retrieval/Document services and real `.env` files unchanged.

## Boundaries and next action

- Start returns202 with a snapshot; callers must POST advance with nextIndex until
  terminal. GET polling never runs a model, and no cookie-backed background worker
  is implied. This is documented for a future frontend adapter.
- Actual provider and gateway Docker E2E were not run; no provider key supplied or
  paid inference executed. CLI/provider output limits remain applicable; the daily
  budget counts reserved cases rather than provider-internal HTTP retry attempts.
- Two Python skips are the existing separate-principal Mongo checks, not passes.
  Existing Linux Python3.11 contract/cancellation issues previously attributed to
  Lavie were not changed by this feature. No new remote CI run exists before push.
- Rollout requires additive indexes/collection permissions and real dependency
  verification before enabling EVALUATION_MANAGEMENT_ENABLED. Existing dashboard
  and frontend adapters remain as they were, per user scope.
- Self-review and full file mapping in
  `docs/reports/2026-12-11/2026-12-11-ai-evaluation-api.md`.

## PR review follow-up

User authorized commit/push and a PR into main, with review/fix iterations and no
merge. Fixed reproduced Mongo history facet overflow through database projection,
and synchronized Tenant reporting OpenAPI evaluation actions. Full Python after
projection:545 passed/2 skipped; final focused after both fixes:21 passed.
Frontend remains unchanged; known unrelated Lavie baseline issues remain outside
the authorized fix scope. Remote CI must be reported separately from local tests.
