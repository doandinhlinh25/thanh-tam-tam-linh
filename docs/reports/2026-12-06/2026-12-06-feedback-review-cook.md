# Cook: admin and lecturer feedback review

User requested backend-only feedback list/detail on 2026-12-06. Existing APIs from
approved operations Plan T4 were reused; this change completes their source,
reason/explanation and typed read contract, preserving the plan's consent policy.
Branch `feat/duy-tam-feedback-review-20261206`, base
`8f61a20f2a4991a9e6d280266100647eebb3c45f` (PR #29 and previous dependencies).

## File/task mapping

| Tasks | Changed files | Purpose |
| --- | --- | --- |
| T2/T4 | Chat `services/feedback_review_service.py` | Strict trusted scope validation, source projection/display, reason/comment/timestamps, parent course/scope binding and count-only summary |
| T4 | Chat `api/controllers/feedback_review_controller.py` | Typed list/detail/summary models and no-item summary calls |
| T4 | Chat `repositories/mongodb/feedback_repository.py` | Prove official citation provenance and bounded sharing rather than silently truncating sources |
| T11 | Chat `tests/integration/test_feedback_review.py` | Real Mongo + FastAPI list/detail, projection, reasons, scope change, withdrawal, parent privacy, malformed upstream and unknown/excessive citations |
| T11 | `test/operations.integration.ts` | Real Auth/Tenant tenant_admin, lecturer scope, other-course denial and assignment revocation |
| T1/T12 | `contracts/openapi/chat.yaml`, existing operations JSON example | Complete response shapes aligned with the modal and runtime models |
| T11/T12 | `.github/workflows/backend-operations.yml`, Chat README, guide/handoff/report | Branch CI trigger and privacy/integration documentation |

## Scope and decisions

No duplicate public API, membership algorithm or moderation workflow. Source is
an additive display field; existing sources/category fields remain. Public DTOs
exclude raw citation snippets/storage/identity fields. Student remains pseudonymous.
Unknown/non-official source provenance now prevents a new sharing opt-in; active
parent must match original course_only tenant/owner/course. Nothing backfills
legacy private records or changes real deployment gates.

Summaries use the same eligible/filtered set while avoiding Q/A materialization.
Bad service credentials or malformed upstream response are dependency errors,
not SESSION_INVALID. Scope is checked again before returning content.
Response schemas are generated from the runtime DTO definitions and normalized
to OpenAPI 3.0 nullability; only review schemas/operations are changed.

## Verification

- `npm run test:operations`: temporary real Mongo replica set, actual Auth/Tenant
  HTTP role checks, Python suites and Java regression.
- Initial run: 4/4 groups, Python 463 passed/2 skipped; final rerun adds malformed
  role/assignment revocation and in-flight scope change assertions.
- `node --test test/operations-config.test.js`; contract/JSON/local-ref parsing,
  diff whitespace and frontend/source/dependency scope checks.
- Final results recorded below after completion. No failed test counted as pass.

Java storage/dashboard adapters and Chat Tenant MockTransport are labelled test
boundaries. A deployed Chat/Auth/Tenant/Kong/browser E2E, remote CI and independent
review are not claimed. Existing optional Mongo principal/Redis tests require
separate runtime credentials; skips are not passes.

Frontend, Auth/Tenant/Document implementation, lockfile, real .env and other
branches remain unchanged. No new dependency, migration, commit/push/PR/merge or
deployment was performed. Existing previous PR branches remain intact.

## Final evidence

- Final native operations run PASS: 4/4 groups, 0 failures, 67.5 seconds.
- Python: 464 passed, 2 skipped (separate Mongo principal credentials unavailable),
  one pre-existing TestClient dependency deprecation warning.
- Java regression: 64 run, 0 failures/errors, 1 skipped Redis runtime case; 63
  passed. No Document production change in this follow-up.
- Static gateway checks: 2/2 passed. OpenAPI/config YAML, all local refs, JSON
  examples and normal repository `git diff --check` passed.
- Verified source diff excludes frontend/Auth/Tenant/Document and lockfile;
  no actual .env, secret, package installation or production gate change.
- Initial and final runs passed; no independent review or deployed E2E claimed.
- Completed the bounded read feature; all changes are local/uncommitted on the
  new duy-tam branch. No push/PR/merge/deployment performed.
