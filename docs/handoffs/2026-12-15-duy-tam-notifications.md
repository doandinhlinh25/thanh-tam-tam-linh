# Duy Tâm — notification inbox

Branch: `feat/duy-tam-notifications-20261215`. Base: explicit fresh main `1631873`.
Published in [PR #48](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/48)
into main after subsequent user authorization. Initial commit: `8479275`.
Worktree:
`C:\Users\ASUS\.codex\worktrees\duy-tam-notify-20261215\thanh-tam-tam-linh`.
Desktop worktree attachment returned Invalid app tool request; checkout is present
at this path. Existing PR #47 and other worktrees were preserved.

## Scope and implementation

User directly requested backend notifications. Implemented document completed/
failed events (course and private, including lease expiry), recipient-bound tenant
invitation alerts, owner inbox list/detail and read/unread toggles. Durable
source outbox, majority-confirmed deduped inbox and ack/retry avoid duplicate
alerts or lost read state after delivery interruption.

Frontend unchanged. No new Auth policy, membership or course authorization engine.
Reuses Tenant's Auth context/CSRF and CourseService.canAccessCourse. Pending
invites authorize before membership, without exposing invite acceptance tokens.

Code spans Notification's DTO/repository/service/routes/runtime, dedicated Tenant
and Document source adapters/lifecycle hooks, local env examples/compose/gateway,
contracts, additive migration and tests. No broker/dependency upgrade was needed;
Notification now declares existing workspace Express/CORS/dotenv/Mongoose deps.

- [Implementation scope](../plans/2026-12-15-notifications.md)
- [Runtime/API/rollout guide](../../services/notification-service/README.md)
- [OpenAPI](../../contracts/openapi/notifications.v1.yaml)
- [Examples](../../contracts/examples/notifications.v1.json)
- [Test evidence](../reports/2026-12-15/notifications-test.md)
- [Discovery/self-review](../reports/2026-12-15/notifications-scout-and-review.md)

## Validation and review

Full npm regression/build and typecheck pass. Native Mongo/API suites verify
retry/dedup/owner/tenant/course/invitation/CSRF/revocation/read state; native Java
tests verify actual source transaction behavior. Self-review corrected inferred
type portability, coercion and safe error semantics. No independent approval or
GitHub CI result claimed. Deployment conditions and remaining external-service
limitations are documented in the runtime guide and review report.

## Publication and operations

User subsequently authorized commit, push, PR, review and same-branch fixes.
PR #48 remains unmerged; no deployment or real-data migration performed.
Flags default false. Configure paired Notification-to-Tenant and Notification-to-
Document credentials outside Git; apply the additive owner/source indexes before
enabling source events, worker, then public inbox. No real migration was run.
Rollback disables flags and preserves durable data. No historical backfill.

## PR review follow-up

Three confirmed defects were reproduced and fixed: explicit database preflight
for every migration URI, nonzero dry-run exit when migration is required, and
strict string type for cursor IDs. Full Node/build regression after fix:144 passed;
Notification suite:12 passed; typecheck passed. Java source remains unchanged
from the verified 92-test native run (1 existing Redis-dependent skip).
See [PR review report](../reports/2026-12-15/pr48-notifications-review-fix.md).
Initial-head Auth CI also failed an unchanged Tenant/Course timeout assertion
owned by Thanh-xyz; it is reported rather than edited outside the feature scope.
Latest-head CI is recorded separately on the PR body.


## Main conflict repair (2026-12-19)

User requested checking PR48 after PR47 repair. Fresh main ea67fa8 reproduced seven
shared conflicts against own head 5170026. Both activity and notification routes,
flags, test suites, CI triggers and membership imports are retained. Added a real
invitation create/resend regression proving both audit and notification behavior.
Full Node/typecheck, notification 12/12, operations 10/10, Python and Java checks
passed. Independent review found no blocker. See the test/review reports under
docs/reports/2026-12-19/pr48-main-conflict-*.md. Push updates existing PR48 only;
remote candidate CI remains a separate check. No main merge or production action.


## Refresh after PR47 entered main (2026-12-19)

Main advanced externally from ea67fa8 to cbfc1ff through PR47 after the prior
PR48 verification. Renewed user conflict report reproduced four shared Kong/CI
conflicts. Combined both feature scopes and preserved all source parent blobs;
no business logic or frontend edits. Fresh full Node/typecheck, native operations,
631 Python cases and Java checks passed; independent review found no blocker.
See docs/reports/2026-12-19/pr48-after-pr47-{test,review}.md. Push updates PR48
only; fresh candidate CI and final current-main check follow. No main merge.
