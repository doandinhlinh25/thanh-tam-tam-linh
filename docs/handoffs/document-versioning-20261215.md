# Course document versioning handoff

User Duy Tâm requested backend document replacement/history/restore/reprocessing
and related cleanup, and explicitly selected course documents first. Frontend
and personal library unchanged. Initial implementation was local only;
the later follow-up authorizes push, PR and corrective review, without merging.

Branch: `feat/duy-tam-document-versioning-20261215`.
Baseline: freshly fetched main `c33e144b3dcb774f07dba9dcfc4e882692212a61`.
Checkout: `C:/Users/ASUS/.codex/worktrees/duy-tam-doc-versions-20261215/thanh-tam-tam-linh`.
App attach_worktree returned Invalid app tool request; use this checkout path.

## Scout / Brainstorm / Plan

Existing documents already have documentVersion, canonical jobs, outbox and
fenced worker attempts. Existing personal library is a different collection and
API. No vector owner/search implementation exists. Chosen design: stable root,
lazy retired snapshots, new-version restore copies, expectedVersion CAS and
durable reservations. Keep retired sources until explicit purge; actual vector
cleanup is an external worker contract. See
[authorized implementation plan](../plans/2026-12-15-document-versioning.md).

## Cook

- New DocumentVersionService/Controller/Authorization: history/detail, owner
  receipt, PDF replacement, restore and explicit retired purge, safe projections.
- New cleanup service/controller: orphan compensation, bounded S3 deletion,
  private leased vector-owner ACK and exact-version metadata cleanup.
- DocumentVersionConfiguration validates migration readiness and distinct worker
  credentials; existing additive operations migration gains required indexes.
- Tenant reporting authorize supports existing document:delete course action,
  Document caller only, same browser session/Origin/CSRF controls.
- Reporting gateway gains action-specific method, old call behavior preserved;
  storage adds narrow version prefixes and deadlines, no new packages.
- OpenAPI/examples, .env.example names/default-off flags, exact gateway routes,
  CI scope/branch hook, native/HTTP/S3/config/API regression tests and guide.

State machine and its directly coupled source/auth/cleanup contracts form one
atomic business feature; one coherent local commit is required by AGENTS.md.
No production migration, no fake E2E, no changes imported from open quota or
other PRs. External vector worker and search fence are explicitly unimplemented
dependencies; readiness flags protect activation. See
[architecture and recovery](../architecture/document-versions-v1.md).

## Test

[Report](../reports/2026-12-15/document-versioning-test.md): Node/build/typecheck,
real Auth/Tenant/Mongo operations7/7, Python557pass2skip and final Java103pass1skip.
Native S3/vector adapters are simulated. No Docker/full ingestion E2E. Logs live
in ignored .test-data. No credentials should be copied into handoff or logs.

## Review / Commit

[Local review](../reports/2026-12-15/document-versioning-review.md): approved with
activation conditions, independent review still pending. Final diff check,
scope/secret scan and exact local commit evidence recorded under ignored
`.test-data/document-version-commit-evidence.json` after committing. No push,
PR or main merge. Next handoff should use this exact feature branch/commit,
preserve frontend and leave readiness flags false until dependencies are proven.

## Authorized PR follow-up

Initial commit `73fa98f` is pushed; PR
[50](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/50) targets main.
Review reproduced HTTP500 for missing/wrong-name multipart file. Scoped handler
and regression test now return400 VALIDATION_FAILED and never accept a version.
Full Java/native Mongo after fix:104pass1skip (105 total), no failures/errors.
Corrective commit/push evidence is recorded in ignored
`.test-data/document-version-review-fix-evidence.json`; exact-head CI/review
results are recorded on PR #50. No frontend changes, main merge or deployment.
