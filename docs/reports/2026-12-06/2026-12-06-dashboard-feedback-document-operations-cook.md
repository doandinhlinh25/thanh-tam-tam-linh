# Cook: dashboard, feedback review and document operations

- Task: `2026-12-06-dashboard-feedback-document-operations`.
- User approved implementation on 2026-12-06: backend only, frontend unchanged,
  new duy-tam branch, no push.
- Branch: `feat/duy-tam-dashboard-feedback-document-20261206`.
- Base HEAD: `176cd0e7909d5379106f6a6b2efb768d6c55794b`; fetched origin/main
  was `365ca45a34c609962f05836fb3ecd0b0118258b4`. Gateway PR #26 remained open.
- Delivery: local uncommitted implementation. No push, PR, merge, deployment or
  migration on a real database. Pre-existing Scout/Plan/handoff files preserved.
  This describes Cook completion; the user subsequently authorized commit/push/PR.

## Result and plan mapping

| Tasks | Changed files / purpose | Status |
| --- | --- | --- |
| T1 | `contracts/openapi/{management-actor,reporting-authorization,dashboard,document-operations}.v1.yaml`, additive `chat.yaml` and old Document/Tenant extension links; `contracts/examples/dashboard-feedback-document-operations.v1.json` | Implemented contracts/examples; external owner review pending |
| T2 | Auth `configs/management-actor.config.ts`, `models/management-actor.model.ts`, `services/management-actor.service.ts`, `routes/internal/management-actor.route.ts`, `app.ts`; Tenant `services/reporting-authorization.service.ts`, `helpers/reporting-http.helper.ts`, `routes/reporting.route.ts`, `helpers/auth.helper.ts`, `index.ts`; Chat `services/feedback_review_service.py`; Document `services/authorization/ReportingAuthorizationGateway.java` | Implemented separate management identity plus live scope resolution; old chat:ask contract source unchanged |
| T3 | `scripts/operations-migrate.mjs`, Chat `scripts/mongodb_migrate.py`, Document `DocumentOperationsService.indexReadiness()` | Additive indexes tested on disposable replica set; real migration not run |
| T4 | Chat `api/controllers/feedback_controller.py`, `feedback_review_controller.py`, `api/router.py`, `core/config.py`, `domain/entities/feedback.py`, `schemas/feedback/request.py`, `services/feedback_service.py`, `repositories/mongodb/feedback_repository.py`, review service | Implemented consent snapshot, private legacy default, withdrawal, scoped list/detail/summary and no-store/error handling |
| T5–T6 | Document `controller/DocumentOperationsController.java`, `configuration/DocumentOperationsCors.java`, `services/business/DocumentOperationsService.java`, `exception/DocumentErrorHandler.java`, storage interface + S3 implementation | Implemented scoped metadata/status and durable, version-preserving idempotent retry with rate/CAS/audit/transaction |
| T7 | Document `services/queue/IngestionOutboxDispatcher.java`, `services/business/IngestionLifecycleService.java`, `controller/IngestionWorkerController.java` | Adapter/outbox/lease/fencing implemented; real consumer/vector/S3/Redis E2E outstanding; retry gate closed |
| T8 | Tenant reporting route/service + HTTP helper | Implemented scoped composition, strict summary projection, partial/null/evaluation-unavailable, final revocation check |
| T9 | `infrastructure/gateway/kong/kong.yml`, `infrastructure/operations/compose.yaml`, `test/operations-config.test.js` | Exact route configuration/static checks done; Docker gateway operations E2E not run |
| T10 | `test/operations.integration.ts`, Chat `tests/integration/test_feedback_review.py`, Document `services/business/DocumentOperationsMongoTest.java` | Native Auth/Tenant/Mongo and language suites done; full infrastructure/real PDF worker E2E BLOCKED |
| T11 | `.github/workflows/backend-operations.yml`, existing Auth workflow narrow scope extensions, root `package.json`; existing test fixture corrections listed below | Local regression/build/typecheck done; remote CI unverified because no push |
| T12 | Four service `.env.example` and READMEs; Document `application.properties`; gateway README; `docs/architecture/backend-operations-v1.md`; approved Plan/handoff/this report | Config/contracts/recovery documented; independent review and production approval outstanding |

All new operational settings default closed. Feedback management is read-only;
no moderator workflow. Excerpts/counts/progress are only real committed metadata
or null. No evaluation engine, DOCX, personal library, original download or delete
feature was added. Frontend integration and opt-in UI were intentionally excluded.

## Verification

Local evidence is stored under ignored `.test-data/`, not uploaded or committed:

| Command / evidence | Result |
| --- | --- |
| `npm test` → `operations-node-regression.log` | PASS: build plus 87 tests across root/shared/platform/Auth/Actor suites (18+4+1+15+41+8); 0 failures |
| `npm run typecheck` → `operations-typecheck.log` | PASS |
| `npm run test:operations` → `operations-native-tests.log` | PASS: 4/4 integration groups, 0 failures |
| Nested pytest `tests/unit tests/contract tests/integration -q` → `operations-python-native.log` | PASS: 455 passed, 2 skipped; one existing dependency deprecation warning from FastAPI/Starlette TestClient |
| Nested Maven JDK21 tests → `operations-java-native.log` | 57 run, 0 failures/errors, 1 skipped; five new Mongo attempt/lease/rollback tests exercised |
| Migration dry-run → apply → repeated dry-run inside native fixture | PASS; only disposable replica-set DB, missing indexes detected and additive apply idempotent |
| Parse 11 changed/new YAML configs/contracts, resolve local `$ref` JSON pointers, parse example JSON; `node --check scripts/operations-migrate.mjs` | PASS |
| `git diff --check`, frontend diff and secret/path scope review | PASS: no frontend difference against HEAD or origin/main; no real .env/private key/test tooling staged |

Security coverage includes student denial, owner vs assigned lecturer scope,
spoofed service/actor rejection, reference membership revocation then restoration,
logout invalidation, unknown proof rejection, partial dashboard, explicit opt-in,
withdrawal, personal isolation, deleted parent exclusion, literal search, retry
concurrency, rollback on failed audit insert, stale/expired lease, and rejecting
completion without actual manifest existence. Java object store is a fixture;
dashboard downstream summaries are explicitly labelled adapters, not real Chat/
Document HTTP E2E. Existing Actor suite also tests session/membership revocation.

Python's two skips require `MONGODB_AUTH_TEST_URI` with separate database users;
native replica-set tests do not prove principal ACL isolation. Java's skipped
Redis integration requires `DOCUMENT_TEST_REDIS_URL`. No skipped test is counted
as passed. Docker and WSL are absent locally. No remote CI run was triggered.

## Failures and necessary deviations

- First Node regression hit an existing MFA replay fixture crossing a TOTP
  interval. `test/auth-features.integration.ts` now replays the exact accepted
  code; rerun passed. No MFA implementation was changed.
- Existing Python Actor contract pin was stale for the current, unchanged v1.0.1
  source. `tests/contract/test_actor_delegation_contract.py` now pins the actual
  baseline SHA256 `e2d673338f7363422db55b295582304b5abd1cfeac9a785a60a901437154c7f8`
  and normalizes CRLF. Old Actor contract file was not modified.
- `tests/contract/test_chat_routes_contract.py` adds the approved routes and
  consent field. `tests/integration/test_mongodb_repository.py` permits an
  explicitly configured expected replica-set host, preserving its Docker default,
  so the native fixture can safely use a random loopback port.
- Native transaction tests caught conflicting Mongo `$set`/`$unset` on leaseUntil
  in terminal worker events. Fixed the update; subsequent native runs passed.
- Initial sandbox Python invocation stalled and was stopped; native test reruns
  used reviewed escalation. Portable JDK21 (official release + SHA256 validation)
  and a local Python venv with existing Chat dev dependencies are ignored test
  tooling only. No new project package/dependency or system Docker install.
- New modules combine small controller/service concerns rather than every
  proposed illustrative filename in Plan. Data is still owned by each service;
  no cross-database reads or rewritten CourseService membership implementation.
- Auth management prerequisites were implemented within the user-approved plan;
  external contract-owner review remains a rollout prerequisite, not claimed done.

## Outstanding acceptance and next work

T7/T9/T10/T11/T12 have external verification gaps. AC1–AC6 and AC9–AC10 have
local API/adapter evidence. AC7–AC8, AC11–AC12 have only partial evidence until
real Redis/S3/Kong/vector/worker E2E, principal ACL tests, remote CI and independent
review. Do not mark all plan acceptance boxes complete.

The ingestion owner must provide a compatible v2 consumer, generation-safe vector
writer/search path and real PDF outcome evidence before DOCUMENT_WORKER_V2_READY
or reprocess is enabled. Metadata fencing alone does not secure an external
writer. Operational rollout and recovery are in `docs/architecture/backend-operations-v1.md`.
Recommended next stage is independently requested Test/Review with real Docker
dependencies; no independent reviewer was launched in this Cook stage.
