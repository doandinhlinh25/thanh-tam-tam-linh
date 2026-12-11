# Backend evaluation management — implementation and self-review

## Result

Implemented the backend requested for EvaluationPage: course-scoped question sets,
real pipeline execution, persisted run history/progress/cancellation and CSV/JSON
exports. No frontend integration or unrelated feature changes. Local branch:
`feat/duy-tam-ai-evaluation-api-20261211`, base main `a5002d2`. Uncommitted/unpushed.

The old checkout and its pending review documents were preserved by using a new
linked Git worktree. App attachment was attempted but the app returned an invalid
request; the filesystem worktree and branch are present and usable.

## Feature mapping

| Requirement | Files and behavior |
| --- | --- |
| Create/manage question sets | `app/schemas/evaluation.py`, `app/repositories/mongodb/evaluation_repository.py`, `app/api/controllers/evaluation_controller.py`: bounded inputs, server IDs, revision CAS, literal name search and pagination, soft delete |
| Trusted admin/lecturer tenant/course scope | `app/services/evaluation_authorization.py`; minimal action extension in Tenant `routes/reporting.route.ts` and `services/reporting-authorization.service.ts`; existing canAccessCourse reused |
| Real execution | `app/services/evaluation_runtime.py`: real AIPipeline, app-owned Retrieval/Auth/LLM clients, request-local proof, bounded case timeout; no offline/synthetic adapter in runtime |
| Durable progress/history | Mongo evaluation_sets/runs/guards/budgets, immutable input snapshots, idempotent start/replay, per-course guard, daily reserved-case budget, claim/finish transaction fencing |
| Meaningful metrics | `app/services/evaluation_metrics.py`: actual returned candidate recall, expected citation agreement, refusal correctness, reference token F1; explicit methods/version, unknown values/null reasons, measured counts |
| Export | `app/services/evaluation_export.py`:4MiB CSV/JSON, current scope recheck, formula-safe cells, no-store/nosniff, run state/revision/metric version and source metadata |
| Integration | Chat router/config additions, `.env.example`, `scripts/evaluation_migrate.py`, exact Kong routes, scope allowlist and new branch trigger in CI |
| Contracts/docs | `contracts/openapi/evaluation-management.v1.yaml`, examples JSON, `docs/architecture/evaluation-management-v1.md`, plan and handoff |

The API has11 operations across8 paths. GETs list/read/export. POST create set,
start run, advance one case and cancel. PUT replaces name/questions under a
revision. DELETE soft-deletes a set without erasing historical run inputs.

## Architecture decisions and limits

Execution is explicitly request-driven. POST start returns202/queued without a
model call; an authenticated POST advance executes at most one pending case.
Clients repeat with returned nextIndex until terminal. This allows durable resume
without saving a browser cookie in a worker queue. GET polling cannot drive a job.
No automatic retry of an ambiguous or expired-lease model call is performed.

Auth and selected tenant are resolved before resource access, writes require
Origin/CSRF, and runtime also checks chat:ask. Membership/assignment changes are
rechecked after generation, and a denied recheck stores only a safe technical
error, not the new answer. Cancel/stale/expired claims cannot publish late results.
The management dataset is shared within its authorized course, not private chat.

answerQuality is explicitly lexical reference token F1, not semantic faithfulness
or an LLM judge. Missing expected-source annotations yield null Recall/citation
metrics. Technical failures do not become refusal or quality successes. Per-case
metadata identifies actual model/index/provenance, including across restarts.
The old CLI, dashboard and frontend evaluation demo remain unchanged.

The feature is off by default. New Mongo indexes/permissions and real provider/
Retrieval verification are required for rollout. There is no new paid dependency,
real-data migration, provider inference or production deployment. The user has
since authorized commit, push, PR creation and iterative review; no merge.

## Validation and actual outcomes

| Check | Outcome |
| --- | --- |
| Full Python unit/contract/integration on isolated Mongo7 replica set |544 passed,2 skipped,1 dependency deprecation warning |
| Focused final metrics/schema/API/pipeline/Mongo after export metadata addition |19 passed |
| Native Auth/Tenant HTTP evaluation policy |1 passed; real session/role/assignment/service/CSRF checks |
| Full root Node/backend test/build |95 passed |
| Backend build and typecheck |Passed |
| Gateway/operations static |14 passed |
| Ruff on11 new Python modules/tests, plus format check |Passed |
| Diff scope/whitespace |Passed; no frontend/offline CLI/Auth/Retrieval/Document source diff |

The first broad Python run failed one exact-route audit because this feature adds
new public paths. The fix preserved the original Chat route set checks and added
the separate evaluation contract to the exact runtime comparison; new tests also
verify all11 operations, local refs and input-schema equality with Pydantic. The
rerun passed. Initial12 import/unused-import lint findings were fixed in new files.
No failed/skipped run was counted as passed.

Native tests use actual Mongo transactions, actual HTTP/ASGI controllers and the
real pipeline with fixture I/O at authority/model/retrieval boundaries. Cases cover
snapshot immutability, revision and idempotency conflicts, concurrent claims,
lease expiry/replay, budget exhaustion, cancellation during generation, revocation
after generation, source/metric null semantics, model errors and safe exports.

No live-provider/gateway Docker E2E was run. Separate-principal Mongo checks remain
skipped. Existing Linux Python3.11 baseline test issues associated with Lavie were
not edited. No remote CI results are claimed for an unpushed branch.

## Self-review

No confirmed blocker found in the implemented local scope after the fixes above.
**APPROVE WITH CONDITIONS for rollout**: verify real dependency/DB permissions and
gateway integration, then obtain independent review before deployment. This same
chat implementation self-review does not replace an independent reviewer.
Keep feature disabled until those operational conditions are satisfied.

Raw local evidence is ignored under `.test-data/`: evaluation-native.log,
evaluation-python-final-command.log, evaluation-final-focused-command.log,
evaluation-node-full.log, evaluation-typecheck.log, evaluation-node-build.log,
evaluation-tenant-policy.log and evaluation-routing.log. No secrets are recorded.

## PR preparation review and fixes

- Medium, confirmed: history pagination fetched complete snapshots into a Mongo
  `$facet` result. Sixteen legitimate 50-question runs reproduced BSONObjectTooLarge.
  Project summary fields inside the items facet before it emits its BSON document;
  keep metric values/statuses so summary and progress remain accurate. Added a
  real Mongo regression with large answers; the same full suite now passes
  545 tests, with the existing two skips.
- Medium, confirmed: Tenant reporting OpenAPI omitted the newly accepted
  evaluation:read/write actions. Added both to the existing enum and a contract
  regression, preserving all previous actions.
- Final focused regression after both fixes:21 passed. No remaining confirmed
  defect identified in the new implementation during this self-review. This is
  not an independent review and does not prove live-provider deployment readiness.
