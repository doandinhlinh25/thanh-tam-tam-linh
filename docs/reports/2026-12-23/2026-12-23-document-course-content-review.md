# Review: API tệp gốc tài liệu môn học (mục 11)

- Task ID: `2026-12-23-document-course-content`
- Reviewer: independent agent (read-only), 2026-12-23
- Branch: `feat/document-course-content` @ `33b36e9`, base `origin/main` @ `40e37cc`
- Inputs: plan `docs/plans/2026-12-23/document-course-content.md`, test report `docs/reports/2026-12-23/2026-12-23-document-course-content-test.md`, handoff `docs/handoffs/2026-12-23-document-course-content.md`, `git diff origin/main...HEAD` (read directly)
- Not run: Maven, Docker, npm (not allowed for this review). Run: `git diff --no-renames --name-only origin/main...HEAD | bash .github/scripts/check-auth-scope.sh` → exit 0.

## Summary
The change adds `GET|HEAD /api/v1/courses/{courseId}/documents/{documentId}/content` in `DocumentOperationsController`. It uses the same authorization path as detail: `authorize(..., false)` sends the action `document:read`, Tenant checks it, and `unchanged()` checks the scope fingerprint again. The query is scoped by tenant, course and tombstone. The object read requires the exact size, the SHA-256 is verified, and the row is read again after the object read (404 if deleted, 409 if `storageKey` or `documentVersion` changed). The response is inline PDF with no-store, nosniff and CSP sandbox, plus an exact Kong route, an OpenAPI path and tests. The design matches the plan and the sibling `/personal-documents/{id}/content`. I found no Critical or High defects. The main risk is merge order with the sibling branches that change the same constructor.

## Findings (sorted by severity)

### F1 — Medium — Concern (merge order): constructor signature collides with sibling PRs
- **Location**: `DocumentOperationsController.java:30-36`; `DocumentOperationsMongoTest.java:284` and `:222`.
- **Finding**: `origin/fix/document-dashboard-exclude-deleted` (#109/#110 family) removes `MongoTemplate` from the same constructor and changes the test call to `(operations, gateway, "")`. `origin/fix/document-detail-excerpt` adds a **new** test call `new DocumentOperationsController(operations, gateway, mongo, "")`. That call is in a different hunk, so git will not report a textual conflict.
- **Impact**: Whichever of these PRs merges second, the result will not compile (test-compile fails): either a textual conflict in the constructor, or a silent semantic break in the new 4-arg test call.
- **Evidence**: `git diff 40e37cc...origin/fix/document-dashboard-exclude-deleted` and `...origin/fix/document-detail-excerpt` for the controller and the test.
- **Recommendation**: Merge one at a time. After each sibling merges, rebase this branch, update every `new DocumentOperationsController(...)` call, and re-run `mvn -f services/document-service/pom.xml test-compile` plus `-Dtest=DocumentOperationsMongoTest` before merging.

### F2 — Low — Confirmed gap: `Content-Disposition` is not exposed to cross-origin FE
- **Location**: `configuration/DocumentOperationsCors.java` (mapping `/api/v1/courses/*/documents/**`).
- **Finding**: The personal-document CORS mapping sets `.exposedHeaders("Content-Disposition")`. The course-document mapping that now covers `/content` does not.
- **Impact**: When the FE origin differs from the API origin (sandbox `ALLOWED_ORIGINS: http://localhost:3000`), `fetch` cannot read the filename header. The FE can work around it with `fileName` from the detail endpoint.
- **Recommendation**: Add `.exposedHeaders("Content-Disposition")` to the `/api/v1/courses/*/documents/**` mapping. Alternatively, record in the contract or handoff that the FE should take the name from detail.

### F3 — Low — Concern: endpoint needs the `X-Tenant-Id` header, so a browser cannot open it directly
- **Location**: controller `content`; contract parameter `*id004` (header required).
- **Finding**: Because a custom header is required, `<a href>`, `<iframe src>` and `window.open` cannot call it. The FE must `fetch` with credentials and the header, then show a `blob:` URL.
- **Impact**: This affects how the FE is built, not security (it also acts as an implicit CSRF and cross-site embedding barrier).
- **Recommendation**: State this in the contract description or the FE handoff so the FE builds the blob flow.

### F4 — Low — Concern: delegated reporting actors can now read original bytes
- **Location**: Tenant `routes/reporting.route.ts:27-35` (accepts `x-actor-delegation` with purpose `reporting:read` for `document:read`); Document gateway forwards `x-actor-delegation`.
- **Finding**: Before this change, a delegation used for `document:read` gave metadata only. Now the same delegation returns the full PDF. The scope is still the delegated actor's own membership and course check (managers, assigned lecturers, enrolled students), so this is not a privilege escalation. I found no Kong rule that strips this header at the edge.
- **Recommendation**: Confirm the product intent. If content should be session-only, reject requests carrying `x-actor-delegation` in `content`.

### F5 — Low — Contract precision
- **Location**: `contracts/openapi/document-operations.v1.yaml` new path, response `400`.
- **Finding**: The 400 response is described as "query parameters supplied" only. The gateway also returns `VALIDATION_FAILED` for a missing or invalid `X-Tenant-Id` or a malformed `courseId`. Error bodies are JSON; a client that sends only `Accept: application/pdf` may get bad content negotiation on errors (same as personal content, not verified).
- **Recommendation**: Widen the 400 description. Advise the FE to send `Accept: application/pdf, application/json` (or the default `*/*`).

### F6 — Low — Suggestion: test gaps
- No test for HEAD (it relies on Spring's GET→HEAD handling), for an object missing from storage (503 from the store), or for Spring wiring of the new `@Value` placeholders. The wiring risk is low: `DocumentOperationsService` already injects the single `IDocumentObjectStore` bean (`S3DocumentObjectStoreImpl`), and both placeholders have defaults; `document.versions.max-bytes` is also defined in `application.properties`.
- `documentId` is not pattern-checked in the controller (only in Kong). This is harmless because the Mongo `_id` query is parameterized and scoped by tenant and course. Optional defence in depth.

## Checks with no finding
- **Authorization / IDOR**: `authorize(request, tenant, courseId, false)` maps to `document:read`. Tenant's `canAccessCourse` allows tenant managers, assigned lecturers and actively enrolled students, and refuses inactive courses. This matches detail, list and processing. Tenant and course are validated with `[a-f0-9]{24}` in the gateway before any use. Tenant checks the active membership and returns the course only if it is allowed. The Mongo filter adds `tenantId`, `courseId` and `deletedAt:null`, and the test covers another tenant and another course returning 404.
- **CSRF**: GET is read-only. Tenant needs Origin/CSRF only for upload, delete and evaluation-write, which matches the other GET routes. CORS has no wildcard and allows credentials only for configured origins.
- **Headers**: `ContentDisposition.inline().filename(name, UTF_8)` emits RFC 5987 `filename*` with percent-encoding, so CR/LF cannot inject headers. The filename has its path stripped at upload. Content-Type is fixed to `application/pdf`; only PDFs are accepted at upload and versioning. no-store, nosniff and CSP `sandbox; default-src 'none'` match personal content.
- **Correctness**: The limit is `max(MAX_UPLOAD_BYTES, document.versions.max-bytes)`. The S3 `get` enforces the exact size and the limit. The checksum comparison works for lowercase hex. The post-read recheck and `unchanged()` are both present. Statuses are not filtered, so UPLOADED, QUEUED and FAILED are all served; this is intended and documented. During deletion, `CourseDocumentDeletion` sets `deletedAt` together with `DELETING`, so a document being deleted gets 404. At upload the object is stored before the row is created, so there is no window where a row points at a missing object. `DocumentException` flows to `DocumentErrorHandler`, which returns a JSON error with no-store.
- **Kong**: The regex `~/api/v1/courses/[a-f0-9]{24}/documents/[A-Za-z0-9_-]{1,128}/content$` is exact. `document-read-operations` (`[^/]+(/processing)?`) cannot match `/content`. There is no OPA plugin, consistent with the sibling read and deletion-status routes. HTTPS only. A `read_timeout` of 10 s is adequate for 10 MiB on the internal network. The test checks that exactly one route owns the path across all services, and that wrong variants and methods do not match.
- **Scope**: The changed files match plan §5 plus the plan, test and handoff docs. No debug leftovers. The `mongo` field is still used by `summary`. `check-auth-scope.sh` exits 0.

## Acceptance criteria
| AC | Status | Basis |
| - | - | - |
| AC1 | Verified (code + test) | bytes, PDF, inline UTF-8 filename, no-store, nosniff, CSP, `authorize` called twice |
| AC2 | Verified | unknown id, other course and other tenant → `RESOURCE_NOT_FOUND` |
| AC3 | Verified | tampered bytes → `DOCUMENT_STORAGE_UNAVAILABLE` |
| AC4 | Verified | hook during read: version change → 409, tombstone → 404 (the recheck code exists; the test report shows mutation evidence) |
| AC5 | Verified | scope change → 403, query → 400, oversize or missing checksum → `DOCUMENT_SOURCE_MISSING` |
| AC6 | Verified (read test + regex analysis) | exact route, methods, HTTPS |
| AC7 | Claimed by test report (243 Maven tests, 54 Node tests); not re-run here | Maven/npm not allowed for the reviewer |

## Test evidence assessment
The Mongo test uses a real replica set and covers the important negative paths with hooks inside the read window. The test report claims mutations (removing the recheck, removing the checksum) and that they fail. Reading the asserts, I agree they would fail if those steps were removed. Gaps are listed in F6. I could not independently confirm the claimed Maven and Node results.

## Remaining risks
- The whole file is held in memory (up to the limit, default 10 MiB), the same as personal content. HEAD also reads the object.
- No end-to-end run through real Kong and S3.

## Decision: APPROVE WITH CONDITIONS
Conditions:
1. (F1) Merge in order with the sibling PRs. After each merge, rebase, fix every `DocumentOperationsController` constructor call, and re-run document-service test-compile and `DocumentOperationsMongoTest`.
2. (F2/F3) Either add `exposedHeaders("Content-Disposition")` to the course-documents CORS mapping, or document in the contract or handoff that the FE should use fetch + blob and take the filename from detail.
Optional: F4 (confirm delegation intent), F5 (contract wording), F6 (HEAD and missing-object tests).

Note: per the caller's write restriction, the Review section was not appended to the handoff.
