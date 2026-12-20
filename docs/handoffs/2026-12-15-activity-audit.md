# Activity audit backend handoff

User Nguyễn Duy Tâm requested activity list/search/filter/export. Backend only,
frontend unchanged. Branch feat/duy-tam-activity-audit-20261215 from fetched main
1631873. PR44 and its storage-quota branch/worktree preserved. No commit, push,
PR, real-data migration, deployment or merge performed in this task.

Plan: docs/plans/2026-12-15/activity-audit.md.
Contract/examples: contracts/openapi/activity-audit.v1.yaml and examples JSON.
Architecture/enablement: docs/architecture/activity-audit-v1.md.

## Cook

- Added activity DTO/service/router: owner/admin-only current tenant scope,
  exact selected tenant, list/detail/CSV-JSON export, safe metadata projection,
  strict literal/date/ID filters, bounded pagination/export and ACL rechecks.
- Added version/course/resource/target IDs and named indexes to Tenant audit.
  Existing generic logs remain version1/null where attribution is unknown.
- Existing withTenant transactions now emit explicit new action metadata for
  course/member/invitation/Tenant operations; platform controllers pass trusted
  actors, and direct platform writes/invitation acceptance log transactionally.
- Preserved role/course authorization; an audit write failure rolls back its
  business mutation. External mail delivery is not represented as success.
- Added source coverage metadata (Tenant only), exact Gateway reads, isolated
  CORS created after dotenv, default-off read flag and additive migration command.
- Added test:activity to npm test and updated narrowly scoped CI patterns.
  No dependency/lockfile, frontend or other-service source changes.

## Test

- Full final npm test/build:137 passed, zero failures/skips across Node suites.
- npm run typecheck:passed after fixing Express internal-route test typing.
- test:activity:3 unit/contract +3 native HTTP/Mongo tests passed.
- Explicit related operations API regression:8 passed, including the3 activity
  tests; do not add these duplicate cases to the137 unique suite count.
- Actual changed-file CI allowlist and whitespace checks pass; contract parses
  and input/action/path refs are covered by a test. No remote CI before push.
- An exploratory negative-lookahead test filter accidentally selected the
  cross-language check; system Python lacked pytest. That attempt failed and
  was not counted as passing. Correct explicit Node API selection8 passed.
  Python/Java/Document/Chat/Retrieval source is unchanged and no new cross-language
  result or live Gateway E2E is claimed for this task.

## Review

Resolved CORS initialization before dotenv and generic preflight interception by
constructing/mounting an isolated configured router before generic CORS. Added
regressions for post-read membership/session changes, calendar rollovers, exact
contract paths and no data release on revocation. Audit rollback is proven by
rejecting audit inserts via a validator on the disposable Mongo fixture; no
real database validator was changed. Final self-review found no unresolved
confirmed feature defect. Same-session review is not independent approval.

## Limits and rollout

Source Tenant only, not a global Auth/Document/Chat log federation. Actors filter
by IDs, q by action code; no names/emails or request payloads are exported. Legacy
logs have no invented course linkage. Failed attempts and SMTP delivery are not
included; no claim of cryptographic tamper-proof storage. Active tenant managers
can see deleted-course history; inactive/deleted tenants are denied.

Apply additive indexes with an authorized Tenant migration principal, configure
existing Auth settings/allowed origins and enable ACTIVITY_AUDIT_ENABLED after
acceptance. Read flag defaults off and does not stop structured audit writing.
Disable reads for rollback, retain history. See test/review report for evidence.

## Publication request

User subsequently authorized commit/push, PR creation into main, review and
fixes pushed to the same feature branch. Preserve frontend and unrelated work;
no merge, real-data migration or deployment requested.

## PR46 review follow-up

Initial commit92619ff pushed and PR46 opened into main. Native reproduction found
migration accepted hidden/partial indexes as ready. Fixed index option validation;
3 unit/contract +3 native activity checks and typecheck pass. Full npm test/build
rerun137 passed. Initial CI: Gateway passed; Auth Java dependency fetch
hit Maven Central429; Operations failed an unchanged public Tenant/Course timeout
reason test authored by Thanh-xyz. That unrelated boundary was not modified or
bypassed. See docs/reports/2026-12-15/2026-12-15-pr46-review-fix.md. Check new-head
CI after pushing the fix; no merge or frontend change.

Further index review reproduced collection-default collation being inherited
by new indexes, conflicting with the readiness validator. Migration and all
Mongoose index definitions now explicitly select simple collation; apply/dry-run
against a non-simple-collation fixture and all6 activity tests pass. Details:
docs/reports/2026-12-15/2026-12-15-pr46-collation-followup.md. Verify CI on the
final head rather than reusing the previous commit's results.
