# Handoff — duy-tam Actor Delegation

## User scope and Git

User requested refresh from main, implement Auth-aligned signed token or opaque reference, no-cookie
Retrieval actor/tenant/course/chat:ask verification, live Document checks, credentials/errors/contracts,
OpenAPI/JSON examples and implementation branch/commit. Reuse CourseService.canAccessCourse.

Fetched main is `8aaceec1c4d4958e69536c622ad78dc58825ad29`; created new worktree
`D:/SoftwareEngeering/duy-tam-actor-delegation`, branch `feat/duy-tam-actor-delegation-20261129` directly
from it. No history rewrite/rebase of another branch was needed. Original user work and PR branches
were not edited. User's request for an implementation commit authorizes the local commit; no push,
PR, merge, rollout or real migration is inferred.

## Cook — implementation

Read repository Cook skill and Node conventions. Scoped implementation plan:
`docs/plans/2026-11-29/duy-tam-actor-delegation.md`.

| Task | Files/result |
| --- | --- |
|1 Contract/policy | `contracts/openapi/actor-delegation.v1.yaml`, `contracts/examples/actor-delegation.v1.json`, `docs/architecture/actor-delegation-v1.md` |
|2 Auth issuance | New actor-delegation config/DTO/exception/helper/model/service/internal controller/router plus app mount before legacy internal router; trusted original JWT+CSRF, Chat-only credential; hash/reference scope/expiry |
|3 Auth introspection/revoke | Same service/router; Tenant-only introspection reuses live AuthService.getIdentity from trusted stored claim snapshot; Chat-only idempotent revoke; explicit expiry and live identity checks |
|4 Tenant current ACL | New actor-delegation config/DTO/exception/helper/service/internal controller/router plus index mount/parser boundary; derive consumer audience, call Auth with no Cookie, then unchanged CourseService.canAccessCourse |
|5 Document support | `AuthorizedActor`, `IDelegatedCourseAuthorizationGateway`, `HttpDelegatedCourseAuthorizationGatewayImpl`, conditional bean/property config and adapter tests; bounded network/body/redirect/error/scope checks, no browser credential |
|6 Runtime/docs | Three service READMEs, .env.example name additions, Auth additive DBML notes; no actual .env, data backfill, gateway or dependency change |
|7 Verification/commit | Root actor-delegation HTTP integration and npm script; full Node and Document Java regression; report below and clean scope check before local commit |

All seven implementation tasks completed within their bounded scope. Existing authorization implementation,
membership/course models and frontend unchanged. No Retrieval engine or Document search endpoint exists on
main; the implemented adapter is ready for its owner to call before/after search, not an invented search flow.

## Verification

- `npm test`: exit0,31 tests (root8/common4/http1/platform11/delegation7), zero skip/fail/cancel; includes build.
- `npm run typecheck`: exit0; strict standalone tsc for new root integration test also exit0.
- JDK21 Maven Document test: exit0,27 tests, zero skipped; includes10 new delegated-gateway cases.
- OpenAPI parsed:4 paths,26 resolved refs; JSON examples match actual Auth validators and omit cookies downstream.
- git diff --check passed. Existing frontend, CourseService implementation, membership model and package-lock unchanged.
- Full verification report: `docs/reports/2026-11-29/duy-tam-actor-delegation-cook.md`.

## Choices and limitations

- Opaque chosen over signed tokens; no new crypto dependency or JWT key distribution. Reusable only within
  exact scope/audiences and default60s/operator5–120s/JWT-expiry cap; explicit revoke on finish/cancel.
- Stored trusted minimal claim binding lets the existing Auth identity method remain the central check.
  No raw JWT/cookie is persisted or forwarded after minting. Auth source getIdentity itself is unchanged.
- Main cookie-only logout is preserved and cannot imply immediate delegation invalidation. Explicit revoke,
  expiry and current status/authVersion apply now. PR17 session enforcement was not merged or falsely tested.
- Document adapter is opt-in/default off. Search owner must still integrate it and filter actual document
  READY/version/deletion/owner ACLs. No-course/personal-only delegation is not in v1.
- These are Cook self-checks, not independent security review, remote CI or production validation.
- Existing lockfile advisories remain outside this feature; no npm audit fix/major upgrades were applied.
- Next optional task: independent review/staging integration, then push/PR only when requested.
