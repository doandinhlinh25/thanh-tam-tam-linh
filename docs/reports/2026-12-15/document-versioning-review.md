# Document versioning — local review

Base `c33e144`, branch `feat/duy-tam-document-versioning-20261215`.
Reviewed actual tracked diff and newly added source, tests and contracts against
[plan](../../plans/2026-12-15-document-versioning.md) and
[test evidence](document-versioning-test.md). This is the implementing agent's
local review, not an independent approval or production acceptance.

## Findings and disposition

No unresolved confirmed Critical/High defect found in the reviewed scope.

- Confirmed Medium (fixed): replacing before processing completion needed a
  strict terminal-status check, and malformed null status must fail closed;
  service now compares explicit COMPLETED/FAILED values and native tests cover
  busy rejection. Expected-version CAS and queue insertion are transactional.
- Confirmed Medium (fixed): pageSize1 must not issue Mongo limit(0), which means
  unlimited; history query is skipped when current fills the page. Native tests
  verify page1/page3/beyond-page sizes after several revisions.
- Confirmed Medium (fixed): compatibility indexes must match compound key order
  and cannot silently be sparse/partial/hidden/TTL. Startup verifies ordered keys
  and options; additive migration rejects incompatible named indexes. Dedicated
  cleanup credential reuse is rejected when readiness is enabled.
- Confirmed Medium (fixed): public OpenAPI initially used the Tenant envelope;
  corrected to existing Document successful/data/error and error.errorCode. HTTP
  regression checks actual responses. Internal cleanup success is code/data.
- Concern Medium (gated): no actual vector deletion/search owner is implemented
  on main. Readiness defaults false; successful purge requires external owner
  live-lease attestation, with no public internal route. Before enabling, prove
  obsolete-version search rejection and absence of stale writers during cleanup.
- Concern Medium (gated): the separate quota feature is outside this baseline.
  Retained sources and restore copies must be charged before combining enabled
  version writes with quota enforcement. Documented as integration rollout gate.

## Requirements and evidence

Course-only root/snapshot isolation, monotonic revisions, restore copy/checksum,
idempotency, stale callbacks, concurrent CAS, acceptance rollback, orphan/purge
recovery, action-specific current authorization and CSRF, bounded safe DTOs,
configuration/contracts/gateway/migrations/CI are implemented and mapped to tests.
Personal library, frontend, other branches and main remain unchanged. No actual
secrets, environment values, production data or artifacts belong in this commit.
No new dependency. S3 read/delete/head deadlines support this recovery path.

Decision: **APPROVE WITH CONDITIONS for local gated backend implementation**.
Independent human review, full real infrastructure E2E and named rollout gates
are outstanding before activation; remote CI is not verified until a separately
authorized push. This review does not authorize push, merge or deployment.
Review-stage writes were limited to reports/handoff; implementation fixes were
completed in Cook and re-tested before this final review.

## PR #50 follow-up review

User subsequently authorized push, PR creation, review and fixing defects on this
branch. Initial head `73fa98f` was pushed and PR #50 targets main. Fresh fetch
confirmed main remains `c33e144`, with no rebase needed.

Confirmed Medium — `DocumentVersionController` multipart argument binding:
missing `file`, or supplying only `attachment`, raises
MissingServletRequestPartException before the method runs. The existing generic
advice converted this invalid client request into HTTP500. Reproduced by the new
missingMultipartFileIsAClientErrorAndNeverAcceptsARevision test: expected400,
actual500. A controller-local exception handler now returns400 VALIDATION_FAILED
with no-store; other controllers' contracts are unchanged. This fix was made in
Cook, then the full Java/native Mongo suite passed (104pass, 1skip). The test
also verifies replacement is never called for either malformed request.

Re-review of the fix, scope and related authorization/receipt/cleanup paths found
no further confirmed defect. Activation conditions above still apply. This is a
local implementation review, not independent human approval. GitHub CI and exact
remote head verification are recorded on the PR after the corrective push.
