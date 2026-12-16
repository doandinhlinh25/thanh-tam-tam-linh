# Plan: P08 Sandbox — upload E2E hardening

- Task ID: `2026-11-03-p08-sandbox`
- Status: `DRAFT`
- Inputs: P08 prompt; SCOUT R2/R3/R4; PLAN reviews R1–R3; Git recovery R1
- Remediation target baseline: branch `Linh`, HEAD `3d9ace60300733a500e0c35016b1377706e2fcff`.
- Historical references: `6619a1d444a39ca8099f2b99e54a6ea37339192a` is the earlier P08 planning baseline; `d8f9270` is the commit associated with historical upload E2E evidence. Neither replaces the remediation target baseline.

## 1. Objective and background

Improve evidence quality and repeatability of the existing upload E2E for four confirmed gaps: U1 PDF fixture validity, U6 cross-tenant authorization, S3 list pagination, and Redis event snapshots. Preserve current upload behavior and QUEUED result; do not implement new service behavior.

## 2. Scope and non-goals

In scope: the P08 whitelist only — `scripts/sandbox-upload-e2e.mjs`, `scripts/sandbox-fixtures.mjs`, `scripts/sandbox-smoke.mjs`, `test/sandbox-config.test.js`, `test/platform.integration.ts`, `test/services.test.js`, `infrastructure/sandbox/**`, and only if useful for fixture validation, an existing PDF fixture location within the P08 whitelist.

Out of scope: service/API/auth changes; ingestion, extraction, embeddings, retrieval, publication, or new endpoints; database migrations; changing authorization rules; resetting or deleting shared data; Compose destructive cleanup; commits or remote Git operations.

## 3. Current-state findings

- U1 fixture is a short synthetic byte sequence with Catalog/trailer but no page tree or text: `scripts/sandbox-upload-e2e.mjs:27-30` (SCOUT R2).
- U6 fixture creates one tenant/course; E2E sends a forged all-zero tenant header, not a second real tenant: `scripts/sandbox-fixtures.mjs:50-120`, `scripts/sandbox-upload-e2e.mjs:198-216` (R2).
- S3 `storedObjects()` issues one ListObjectsV2 request and does not follow continuation tokens: `scripts/sandbox-upload-e2e.mjs:50-64` (R2).
- Redis snapshot reads `XRANGE - +` and filters tenant, without cursor/run boundary: `scripts/sandbox-upload-e2e.mjs:68-77` (R2).
- `.gitignore:30` ignores `.test-data/`. Fixture creation writes fixed `.test-data/document-upload-fixture.json` and `document-upload.postman_environment.json`; these contain cookie/JWT/CSRF (SCOUT R2). The latest files are replaced; no cleanup of persistent sandbox records is planned.
- `scripts/sandbox-smoke.mjs:152-176,192-217,224-241` covers anonymous/outsider/allowed upload, retry, QUEUED row, Redis event, private S3 bytes, and logs fixture IDs. `test/services.test.js` is 54 lines and has no upload/course authorization assertions. `test/platform.integration.ts` covers tenant/course ACL and outsider 403 but not Document upload in the inspected test.
- Tenant internal authorization derives tenant from the persisted course and verified user; unauthorized access returns 403 (`services/tenant-service/controllers/internal.controller.ts:9-31`; `services/tenant-service/services/course.service.ts:57-80,164-167`). Document maps Tenant 401/403 and dependency failure to 401/403/503 (`services/document-service/src/main/java/com/linh/document/services/authorization/impl/HttpCourseAuthorizationGatewayImpl.java:65-114`). Upload returns 202 (`UploadController.java:50-64`).
- Git recovery verified branch `Linh`, HEAD above, and no modified/untracked P08 source/test files. Unrelated changes exist and must be preserved. This plan remains untracked; do not stage it. Runtime E2E has not run.

## 4. Proposed design

P08-01: add `infrastructure/sandbox/fixtures/upload-one-page-text.pdf`. Verify it with an independent available PDF parser/tool during PRE-TEST (for example `pdfinfo` plus `pdftotext`); do not add a dependency or write a parser. `test/sandbox-config.test.js` verifies fixture presence/signature; U1 keeps 202 and `QUEUED` assertions.

U5 uses the separate valid fixture `infrastructure/sandbox/fixtures/upload-one-page-text-alternate.pdf`. Both PDFs must independently parse as having at least one page and extractable text. Their file bytes and SHA-256 checksums must differ. U5 uploads the alternate PDF with U1's same idempotency key and expects HTTP `409 Conflict` with error code `DOCUMENT_IDEMPOTENCY_CONFLICT`. Assert no additional document/job/S3 object/Redis event after the post-U1 snapshot. Do not derive U5 by appending comments or arbitrary bytes to the U1 PDF.

P08-02: fixture setup creates run-scoped tenant A/course A and tenant B/course B, retaining a valid user A session. E2E confirms A→A returns 202 and A→B returns 403 (verified Tenant controller and Document gateway mapping), with unchanged document/job/S3/Redis snapshots. Keep forged-header assertions; do not alter service authorization.

P08-03: implement an import-safe helper inside whitelisted `scripts/sandbox-upload-e2e.mjs`, guarded from main execution; paginate existing bucket/prefix. Validate `IsTruncated`/token consistency, reject missing/repeated tokens, and cap pages. Test mocked pages in `test/sandbox-config.test.js`. A separate helper file requires `SCOPE_APPROVAL_REQUIRED`.

P08-04: implement an import-safe cursor/delta helper inside whitelisted `scripts/sandbox-upload-e2e.mjs`, guarded from main execution. Capture stream last ID before operation (`0-0` for absent/empty stream), query exclusive `XRANGE (cursor +`, then filter exact tenant/document IDs. Test old/new entries and empty stream in `test/sandbox-config.test.js`; never flush/reset Redis. A separate helper file requires `SCOPE_APPROVAL_REQUIRED`.

## 5. Files and components affected

| Path | Change | Task |
| --- | --- | --- |
| `scripts/sandbox-upload-e2e.mjs` | PDF fixture/reference, cross-tenant case, paginated S3 listing, bounded Redis delta | P08-01–04 |
| `scripts/sandbox-fixtures.mjs` | Create and record tenant B/course B fixture | P08-02 |
| `test/sandbox-config.test.js` | Add focused source/config regression checks where suitable | P08-01/03/04 if practical |
| `test/services.test.js` | Only if an existing sandbox helper is covered here; otherwise unchanged | As justified by verified baseline |
| `test/platform.integration.ts` | No planned service changes; only touch if approved test ownership requires a sandbox assertion and scope is verified | Conditional, not presumed |
| `scripts/sandbox-smoke.mjs` | No change planned absent a direct requirement | None |
| `infrastructure/sandbox/**` | No change planned absent a demonstrated fixture/integration need | None |

## 6. Ordered implementation tasks

| ID | Task | Files | Verify with | Expected | Depends on |
|---|---|---|---|---|---|
| P08-01 | Add valid one-page/text PDF fixture and validity regression check; preserve QUEUED and upload metadata assertions | `scripts/sandbox-upload-e2e.mjs`, optionally a fixture/test file in whitelist | Focused Node test plus PDF structure/content check; then sandbox E2E if environment available | Fixture has page/text; U1 still checks metadata/S3/Redis and QUEUED | Contract and baseline verification |
| P08-02 | Create tenant B/course B and verify cross-tenant denial with no side effects | `scripts/sandbox-fixtures.mjs`, `scripts/sandbox-upload-e2e.mjs` | Fixture assertions and sandbox E2E snapshots | A→A accepted; A→B denied; zero unauthorized writes | Contract confirms denial/status; safe isolated sandbox |
| P08-03 | Add bounded ListObjectsV2 pagination and token-loop protection | `scripts/sandbox-upload-e2e.mjs`; focused test file only if suitable | Unit/regression test with multiple pages and repeated token | All keys included once; repeated token fails rather than loops | None |
| P08-04 | Bound Redis snapshot/delta by stream cursor or run/document IDs | `scripts/sandbox-upload-e2e.mjs`; focused test file only if suitable | Regression checks with preexisting events and exact new IDs/count | Prior events ignored; no reset; exact expected new events | None |

Tasks P08-03 and P08-04 can be developed independently of P08-01/02, but all share the E2E script; one file owner should implement them sequentially. No parallel editing is planned.

## 7. Dependencies and prerequisites

Before COOK:

1. Verify Auth/Tenant/Document request/response contracts used by U1–U7 against current source, including cross-tenant denial status and identity derivation.
2. Verify `.gitignore` coverage and fixture handling; ensure no secret values enter logs. No secret values should be included in artifacts.
3. Finish reading the remaining baseline files from SCOUT: `test/services.test.js`, `scripts/sandbox-smoke.mjs`, and the unreviewed portions of `test/platform.integration.ts`.
4. Resolve safe Git access without changing global/system config; record branch, HEAD and working tree. Confirm no concurrent P08 edits and preserve them.
5. Confirm the sandbox is isolated and safe to run; do not use production or shared service data.
6. Confirm P01/P02/P03 contract compatibility at source level. Git history/commit relationship remains unverified until Git access is resolved.

Any failed prerequisite blocks dependent implementation or E2E verification; report it rather than treating it as PASS.

## 8. Testing and verification strategy

| Acceptance criterion | Check | Level |
|---|---|---|
| AC1 PDF is a valid one-page PDF with text and upload remains QUEUED | Focused fixture assertion and U1 E2E metadata/status checks | Unit + E2E |
| AC2 Real cross-tenant request is denied with no persistence side effects | U6 E2E snapshots for documents/jobs/S3/Redis | E2E |
| AC3 S3 listing includes keys across pages and terminates on repeated token | Focused pagination tests using mocked page responses | Unit |
| AC4 Redis delta excludes prior stream entries and asserts exact new events | Focused cursor/delta test plus U1–U7 snapshots | Unit + E2E |
| AC5 Existing U2–U5/U7 behavior remains intact | Existing upload E2E assertions; run only against isolated sandbox | E2E |

No commands are run in PLAN. At COOK/TEST, discover exact package scripts and available local test harness before selecting commands; Docker E2E is conditional on safe sandbox availability.

## 9. Risks and mitigations

- Tenant B fixture increases persistent test data: use distinct run-scoped names/IDs; do not introduce automatic destructive cleanup without an approved safe design.
- Concurrent E2E runs may share the fixed Compose project/stream: ensure exclusive sandbox use for E2E and scope assertions by cursor/run/document.
- S3 pagination token bugs can hang: detect repeated token and bound page iterations.
- Cross-tenant expected status is contract-dependent: verify current Tenant/Document contract before encoding assertion.
- PDF validity checker may require a dependency: prefer existing tooling or deterministic fixture checks; any new dependency requires separate approval.

## 10. Acceptance criteria

- [ ] AC1: U1 uses a real one-page PDF containing text; upload still reaches `QUEUED` and existing metadata/S3/Redis checks remain meaningful.
- [ ] AC2: U6 uses two real tenants/courses and proves A→B denial with zero unauthorized side effects.
- [ ] AC3: S3 object listing handles multiple pages and fails boundedly on malformed/repeated continuation tokens.
- [ ] AC4: Redis event assertions are scoped to the tested delta and count the exact expected events without resetting the stream.
- [ ] AC5: U2–U5 and U7 assertions remain present and compatible with verified contracts.

## 11. Rollback or recovery

Revert only the P08-owned diff for the affected task after confirming the exact diff and preserving concurrent/user changes. Do not remove fixture data, volumes, or Redis entries as rollback. If a sandbox run is interrupted, inspect status/logs and restore only the service intentionally stopped by that run; do not run `down`, `down -v`, reset, or broad cleanup.

## 12. Completion checklist

- [ ] All four tasks implemented or explicitly deferred with approval
- [ ] Acceptance criteria verified by TEST with evidence
- [ ] REVIEW decision recorded
- [ ] No service/API behavior changed
- [ ] Handoff updated

## Proposed priority table

| ID | File owner | Proposed change | Acceptance criteria | Test | Rollback |
|---|---|---|---|---|---|
| P08-01 | P08 sandbox | Replace malformed/minimal PDF bytes with valid one-page text fixture | AC1 | Fixture validity + U1 | Revert only fixture/test diff |
| P08-02 | P08 sandbox | Add real tenant B/course B and cross-tenant U6 case | AC2 | U6 before/after snapshots | Revert fixture/E2E diff; preserve created data |
| P08-03 | P08 sandbox | Paginate S3 listing with continuation guard | AC3 | Mocked multi-page and repeated-token regression | Revert listing helper/test diff |
| P08-04 | P08 sandbox | Scope Redis events by cursor/run/document | AC4 | Prior-event and exact-delta regression | Revert event snapshot/test diff |

## Execution matrix

| ID | Files | Changes | AC | Test command | Rollback | Dependencies | Gates |
|---|---|---|---|---|---|---|---|
| P08-01 | `infrastructure/sandbox/fixtures/upload-one-page-text.pdf`; `scripts/sandbox-upload-e2e.mjs`; `test/sandbox-config.test.js` | Add deterministic PDF with at least one page and text; use it for U1. Verify independently with an installed PDF parser (`pdfinfo` and `pdftotext`); do not add dependencies. | AC1: parser reports ≥1 page and extracts non-empty text; U1 remains 202 and `QUEUED`. | PLANNED: `node --test test/sandbox-config.test.js`; independent `pdfinfo` + `pdftotext` verification; isolated `npm run sandbox:upload-e2e`. | Revert only P08-01 diff; preserve generated fixture records. | Existing PDF parser/tool must be available; isolated sandbox. | PRE-TEST parser gate. |
| P08-02 | `scripts/sandbox-fixtures.mjs`; `scripts/sandbox-upload-e2e.mjs` | Create two real tenant/course pairs and valid user A session; A→A upload; A→B expected 403; snapshot document/job/S3/Redis state; retain forged-header test. | AC2: A→A 202; A→B 403; no unauthorized DB/job/object/event side effects. | PLANNED: `npm run sandbox:fixtures`; `npm run sandbox:upload-e2e` (U6). | Revert P08-02 code diff only; do not delete persistent tenant/course data. | Verified Tenant/Document 403 mapping; isolated sandbox and session A. | PRE-COOK contract; PRE-TEST isolation. |
| P08-03 | `scripts/sandbox-upload-e2e.mjs`; `test/sandbox-config.test.js` | Add import-safe listing helper in the E2E file; mock at least two S3 pages; detect missing/repeated tokens and bound page count. Do not add helper files. | AC3: union includes all page keys/metadata; malformed pagination terminates with error within cap. | PLANNED: `node --test test/sandbox-config.test.js` (mocked two-page, missing-token, repeated-token, cap cases). | Revert only listing logic and its regression tests. | Node test runner; no S3 runtime needed for helper tests. | Whitelist only. |
| P08-04 | `scripts/sandbox-upload-e2e.mjs`; `test/sandbox-config.test.js` | Add import-safe Redis delta helper in E2E file; capture cursor before operation; exclusive range; support absent/empty stream; filter tenant/document; no reset. | AC4: old events excluded; exact new event set/count; empty stream supported; stream unchanged except normal writes. | PLANNED: `node --test test/sandbox-config.test.js` (empty, old-before-cursor, matching and non-matching new events). | Revert only cursor logic and its regression tests; never reset/delete Redis. | Node test runner; deterministic fixtures model Redis replies. | Whitelist only. |

## PRE-COOK gates

1. Project owner explicitly approves this plan by changing status to `APPROVED`.
2. Recheck Git branch, HEAD, and working tree.
3. Confirm no new changes or conflicts in the P08 whitelist.
4. Do not modify files outside the P08 whitelist.
5. Use a dedicated worktree or another approved method to preserve the existing working tree.
6. Do not commit, push, merge, or rebase without separate authorization.

## PRE-TEST gates

1. Verify sandbox isolation and the exact Compose project before any E2E action.
2. Do not use production credentials or data.
3. Verify raw cookie/JWT/CSRF values are not logged.
4. Replace only the named sandbox fixture files; do not overwrite unrelated or pre-existing fixture files outside the current run scope.
5. Independently verify the PDF has a page and extractable text with a trusted parser/tool.
6. Do not delete volumes or persistent data.
7. Verify U7 stop/restart targets only the sandbox project; if Docker/runtime is unavailable, report `NOT RUN`.

## P08 Remediation handoff: commit-scoped evidence

### Git baseline and conflict assessment

At this PLAN R9 preparation, `Linh` is at full HEAD `3d9ace60300733a500e0c35016b1377706e2fcff`. Remote `origin` is configured as `https://github.com/doandinhlinh25/thanh-tam-tam-linh.git`; no fetch was performed, so remote HEAD is unknown. Working tree contains unrelated modified files and untracked artifacts, including P05/P06/P09 work. No P08 source/test files were modified. This plan is untracked; preserve it. Worktrees for P01–P07 exist; their presence does not establish ownership of files. Recheck status and ownership before COOK and TEST.

### Prior review and test evidence

The 2026-10-27 Test report records U1–U7 and baseline test success on `d8f9270` plus then-current uncommitted changes. The 2026-10-27 Review subsequently requested changes because the PDF bytes lack a valid page/text structure and U6 tests a fabricated tenant ID instead of a second real tenant. Therefore those historical results are not PASS for `3d9ace60300733a500e0c35016b1377706e2fcff`; all U1–U7 must run again after COOK on the exact tested tree. Current status for that commit is `NOT RUN`.

### U1/U6 remediation detail

- **U1:** Add `infrastructure/sandbox/fixtures/upload-one-page-text.pdf`, at least one page with extractable text. Validate independently with installed `pdfinfo` and `pdftotext` (or another trusted existing parser); no parser implementation or new dependency. U1 still checks HTTP 202, `QUEUED`, metadata, checksum and exact S3 bytes. U5 uses a second valid PDF with changed bytes and the same idempotency key; expected 409 and unchanged post-U1 state. If a trusted parser is unavailable, PDF validation is PRE-TEST `NOT RUN` and U1 cannot be claimed complete.
- **U6:** Fixture creates real tenant/course A and B and retains lecturer A session. U6-A A→A expects 202 and normal side effects. U6-B A→B expects 403 per current Tenant controller / Document gateway mapping; compare snapshots for source and destination scopes across PostgreSQL document/job rows, S3 keys and Redis events. U6-C retains forged `X-Tenant-Id`/`X-User-Id` checks. No authorization service changes; persistent test records are retained unless separately approved for cleanup.

### U1–U7 execution matrix

| Case | Scenario | Input/fixture | Expected HTTP | Expected DB | Expected S3 | Expected Redis | Test command | Evidence | Status |
|---|---|---|---|---|---|---|---|---|---|
| U1 | Valid authorized upload | One-page text PDF; lecturer A; new key | 202 | One row/job, `QUEUED`, checksum matches | Private object and bytes match | One event for document | PLANNED `npm run sandbox:upload-e2e`; parser validation in PRE-TEST | Historical Test report on d8f9270; later Review rejects PDF fixture | NOT RUN on 3d9ace6 |
| U2 | Anonymous upload | No session cookie | 401 | No change | No object | No event | PLANNED `npm run sandbox:upload-e2e` | Historical report only | NOT RUN on 3d9ace6 |
| U3 | Student without upload right | Student session, course A | 403 | No change | No object | No event | PLANNED `npm run sandbox:upload-e2e` | Historical report only | NOT RUN on 3d9ace6 |
| U4 | Same key and bytes retry | Lecturer A, identical bytes/key | 202; same ID | No duplicate row/job | No duplicate object | No duplicate event | PLANNED `npm run sandbox:upload-e2e` | Current E2E assertion + historical report | NOT RUN on 3d9ace6 |
| U5 | Same key, different valid PDF | `upload-one-page-text-alternate.pdf`; Lecturer A; U1 key | `409 Conflict`; `DOCUMENT_IDEMPOTENCY_CONFLICT` | No additional document/job from post-U1 snapshot | No additional/changed object | No additional event | PLANNED `npm run sandbox:upload-e2e`; parser checks for both PDFs | Current E2E assertion + historical report; original PDF invalid per Review | NOT RUN on 3d9ace6 |
| U6-A | Same-tenant allowed | Real tenant/course A; session A | 202 | One allowed row/job | One allowed object | One allowed event | PLANNED fixture command then upload E2E | Historical fixture tested one tenant only | NOT RUN; add in COOK |
| U6-B | Cross-tenant denied | Real tenant/course B; session A | 403 | No new source or target row/job | No object | No event | PLANNED fixture command then upload E2E | Current source maps denied course authorization to 403; no cross-tenant Document E2E evidence | NOT RUN; add in COOK |
| U6-C | Forged identity headers | Existing forged tenant/user headers | Preserve current expected authorization result | No unauthorized changes | No unauthorized object | No unauthorized event | PLANNED `npm run sandbox:upload-e2e` | Assertions exist in current E2E script | NOT RUN on 3d9ace6 |
| U7 | Tenant authorization dependency unavailable | Valid session while sandbox Tenant is stopped | 503 `DOCUMENT_DEPENDENCY_UNAVAILABLE` | No change | No object | No event | PLANNED `npm run sandbox:upload-e2e` | Historical report; script stops/starts Tenant | NOT RUN on 3d9ace6 |

Commands run only after the approved plan and PRE-TEST gates. Save sanitized output and before/after snapshots; never include credentials. The expected results above are criteria, not test outcomes.

### Whitelist, owners and dependencies

| Path | Owner | Planned change | Dependency | Conflict risk | Approval |
|---|---|---|---|---|---|
| `scripts/sandbox-upload-e2e.mjs` | P08 QA/Integration | U1 fixture reference; U6 snapshots; inline import-safe pagination/cursor helpers | P01/P02/P03 source behavior; isolated sandbox | Shared by all four items; no current P08 diff | Whitelisted |
| `scripts/sandbox-fixtures.mjs` | P08 QA/Integration | Add real tenant/course B and retain session A fixture | Auth/Tenant test APIs and sandbox credentials | Writes fixed `.test-data` fixture files | Whitelisted |
| `infrastructure/sandbox/fixtures/upload-one-page-text.pdf` | P08 QA/Integration | Add valid test PDF | Existing trusted PDF parser for verification | New file | Covered by `infrastructure/sandbox/**` |
| `infrastructure/sandbox/fixtures/upload-one-page-text-alternate.pdf` | P08 QA/Integration | Add independent valid alternate PDF for U5; different bytes/checksum from U1 | Existing trusted PDF parser; same-key U5 case | New file | Covered by `infrastructure/sandbox/**` |
| `test/sandbox-config.test.js` | P08 QA/Integration | Fixture and pure helper regression tests | Node test runner | Shared config test file | Whitelisted |
| Other P08 whitelist files | Existing owner | No planned changes unless separately justified within P08 | N/A | Protect from incidental edits | Whitelisted, not assigned |
| `scripts/sandbox-s3-listing.mjs`, `scripts/sandbox-redis-delta.mjs` | None | Not planned | Would expand scope | Outside original whitelist | `SCOPE_APPROVAL_REQUIRED` |
| `services/**`, `apps/**`, `packages/**`, `contracts/**`, gateway, manifests and other-task artifacts | Other owners | No change | P01/P02/P03 issue report if source defect found | Existing user/task work present | Out of scope |

### P01/P02/P03 dependencies

- **P01 Auth:** fixture needs working login/session and test account creation. Prior test report records successful sandbox login on the older `d8f9270` tree; revalidate on the target tree.
- **P02 Tenant:** U6 needs real tenant/course membership and course authorization. Current source derives tenant from course and returns 403 on denied authorization; do not change service logic.
- **P03 Document:** U1/U4/U5/U7 depend on 202/QUEUED, idempotent replay, 409 conflict and 503 dependency mapping. Source has been inspected; runtime behavior on `3d9ace6` remains NOT VERIFIED.
- If a dependency contract differs at execution, stop and report to the owning P01/P02/P03 task. No service code changes are in P08 scope.

### Sandbox isolation

**CONFIG VERIFIED (source):** Compose project name is fixed `saas-auth-tenant-document-test`; databases use an internal network without published host ports; app and S3 ports bind to loopback; MongoDB/PostgreSQL/Redis/MinIO use Compose-managed volumes; sandbox credentials come from a dedicated `.env`; MinIO bucket is private; `.test-data/` is ignored.

**RUNTIME NOT VERIFIED on 3d9ace6:** actual Docker resources, credential isolation, concurrent use, fixture ACL/log behavior, and whether another task uses the fixed project. S3 E2E prefix is tenant/course scoped; Redis stream name is shared, so cursor and tenant/document filtering are required. PostgreSQL snapshots must scope both tenant and course. U7 stop/start must use the explicit sandbox Compose project and verify Tenant healthy in cleanup/finally. Require exclusive sandbox use; otherwise mark PRE-TEST BLOCKER and do not run E2E. Never run `down -v`, reset DB, delete volumes, flush Redis, or cleanup persistent tenant/course records.
