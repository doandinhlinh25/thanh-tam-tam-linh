# Frontend screen-to-operation map

This map describes the current React demo and checked-in contracts. “Mock-only” means the visible behavior is backed by in-memory fixtures, not a browser request. “Blocked” means a production operation needs a versioned contract and a working public gateway route.

[`contracts/openapi/common.yaml`](../../contracts/openapi/common.yaml) defines shared envelopes with no paths. Resource contracts now also exist, including [`auth-account.v1.yaml`](../../contracts/openapi/auth-account.v1.yaml), [`dashboard.v1.yaml`](../../contracts/openapi/dashboard.v1.yaml) and [`document-operations.v1.yaml`](../../contracts/openapi/document-operations.v1.yaml). Real Auth and the document workspace have separate opt-in rollout flags. Role demo screens still use fixtures.

PR 2A adds [`tenant-course.v1.yaml`](../../contracts/openapi/tenant-course.v1.yaml)
and direct Tenant handlers with real Auth/Tenant/Mongo HTTP evidence. Kong HTTPS
PR 2B configures the Tenant/course paths and verifies them through the isolated
real-service HTTPS fixture; no live FE Tenant/course adapter exists yet.

| Screen / flow | Current implementation | Production operation | Status / owner dependency |
| --- | --- | --- | --- |
| `/login`, `/account` | Auth adapter, in-memory server-session owner, password/MFA/bootstrap/logout; live disabled by default | `POST /api/v1/auth/login`, `/login/2fa`, `/logout`; `GET /me`, `/csrf` | FE preparation; Auth/Platform public route + versioned `/csrf` + browser cookie/CSRF evidence required |
| `/forgot-password`, `/reset-password` | Not built yet; the invitation and reset emails link to `{APP_URL}/reset-password#token=` | `POST /api/v1/auth/password/forgot`, `POST /api/v1/auth/password/reset` (body-only token) | Kong route configured; FE page pending |
| `/signup` | Ordinary-account registration form/decoder; `201` returns to separate login without a session; live disabled by default | `POST /api/v1/auth/register` | Contract-backed FE preparation; backend registration gate and real gateway smoke required; no role picker, membership or auto-login |
| `/workspace` scope | Server role and paged organization/course selectors; no inferred demo role | `GET /api/v1/tenants`; `GET /api/v1/tenants/{tenantId}/courses?page&limit` | Depends on reviewed tenant-course v1 in PRs #38/#40 (`9ca4023`), absent from this slice's main baseline |
| `/workspace/dashboard` | Nullable/partial metrics, actual document statuses, recent-document links; evaluation unavailable | `GET /api/v1/tenants/{tenantId}/dashboard?courseId&recentLimit` | Reporting `{code,data}` decoder; `DASHBOARD_ENABLED`, service/deployment and live browser evidence required |
| `/workspace/documents` | Server q/status/course/page filters, details/excerpts and bounded polling | `GET /api/v1/tenants/{tenantId}/documents`; `GET /api/v1/courses/{courseId}/documents/{documentId}` and `/processing` | Shared envelope, matching `X-Tenant-Id`, null artifacts/progress, server 0/5-second hint; `DOCUMENT_OPERATIONS_ENABLED` and live gateway smoke required |
| `/demo/login`, `/demo/signup` | Seeded personas and temporary in-memory demo identity, separate from real signup | None; quick-entry never authenticates a backend account | Demo-only; workspace role routes remain demo-only |
| Tenant selector / workspace context | Demo tenant/persona state; no live Tenant adapter | `GET /api/v1/tenants`, `GET /api/v1/tenants/{tenantId}` | Direct handlers (PR 2A) and configured Kong HTTPS/real fixture (PR 2B); FE adapter/browser verification pending |
| Student home and course list | Seeded courses filtered by the demo persona | `GET /api/v1/tenants/{tenantId}/courses`, `GET /api/v1/tenants/{tenantId}/courses/{courseId}` | UI mock-only; authorized course metadata contract/handlers + configured gateway HTTPS verified; FE adapter/browser session integration pending |
| Student personal library | PDF/DOCX metadata is held in page state; file bytes are not sent or read | Course-scoped upload, validation, storage ownership, ingestion status, retry/cancel, list and delete | Mock-only; Document contract must resolve supported file formats, limits and state model |
| Teacher course and documents | Seeded assigned courses and shared course documents | Assigned course metadata via Tenant/course v1; documents, upload and processing need separate operations | UI mock-only; course reads have configured gateway/fixture evidence; FE and Document integration remain separate |
| Student assistant and history | Fixed answers and multi-citation fixtures, refusal, non-retryable permission-error and recoverable technical/dependency-error fixtures, per-course drafts and pending/history state; source drawer has no download URL | Chat request/answer, history, refusal/error and verified citation metadata | Mock-only; Chat contract and Document citation linkage required |
| Answer feedback | Rating updates local chat message state; opt-in one-attempt simulated failure and retry preserve the previous rating | Create feedback against a server answer | Mock-only; Chat/feedback contract required |
| Teacher/admin feedback | Seeded feedback with local filters and details | List, paginate and filter feedback | Mock-only; feedback contract and role permissions required |
| Admin overview | Seeded metrics and feedback/evaluation summaries | Tenant-scoped operational metrics | Mock-only; metrics contract and Tenant authorization required |
| Admin AI evaluation | Fixed sample scores, deterministic local run, local question set and CSV/JSON export | Manage evaluation sets, run evaluation, retrieve result history and export | Mock-only; evaluation contract and evaluation service required |
| Admin courses and settings | Demo fixtures and local component state | Course management and tenant AI configuration | UI mock-only; read metadata available directly in Tenant/course v1, writes/configuration and gateway/FE remain pending |

## Required contract details before connecting screens

- **Auth:** registration201, login200/MFA202→200, `/me` and logout follow Auth account v1. Registration returns an ordinary active, email-unverified account and requires a separate login; it grants no tenant/course role. `/csrf` is source-derived from its handler pending a versioned operation. Platform must publish the public gateway path and prove registration policy, Origin/CORS/cookie/CSRF, MFA startup, session restore and revocation with browser evidence. Production flag stays false before those gates.
- **Tenant:** [v1 contract](../../contracts/openapi/tenant-course.v1.yaml) and [examples](../../contracts/examples/tenant-course.v1.json) now define active membership/tenant scope, owner/admin/lecturer/student read policy, strict pagination/filtering and minimal metadata DTOs. PR 2B configures four Kong HTTPS paths and passes real Auth/Tenant fixture checks; production/browser cookie verification and a contract-specific FE decoder/selector lifecycle are still required. These reads do not grant Chat/upload/write capability or expose demo metrics.
- **Document:** accepted formats, size and quota constraints, server content validation, ownership, upload response, ingestion lifecycle, retry/cancel/delete, and polling or event semantics.
- **Chat and feedback:** request/answer/refusal/error shapes, validated citation metadata and protected source access, history, and feedback operations.
- **Evaluation/admin:** set/question DTOs, run semantics, deterministic versus model-backed output, metric definitions, history/export, and permission boundary.

Chat fixtures attach `demoContext` (`tenantId`, `userId`, `courseId`) and `demoOnly: true` to seeded/submitted messages and adapter results. The tenant ID is synthetic, and the user/course come from the current demo persona and selection. This metadata traces fixture state; it is not a production DTO, session identity or authorization check. The permission case is explicitly simulated, emits no citations/feedback or retry action, and does not perform a live `403` request. The dependency case can retry locally; recovery without matching fixture evidence remains insufficient evidence.

All future browser requests must use the shared public-gateway transport. A UI route, selected tenant/course, or mock role does not grant authorization. Cross-tenant denial and cookie/CSRF enforcement need service-level integration tests after the contracts and isolated fixtures exist.

## Tenant/course read handoff

The four GET operations also support HEAD with the same enforcement and no body;
OPTIONS is anonymous configured-origin preflight. New responses use the shared
`successful/data/error` envelope. Tenant DTO adds the current membership `role`;
course DTO contains `tenantId`. Neither payload contains operational metrics,
quota, raw Mongo metadata, assignments or other users. Pagination total is a filtered result count.
Do not infer document/Chat permissions from a course appearing in a list.

Use only documented scalar query keys. Page/limit default to 1/20, maximum
1,000,000/100; course search is trimmed literal text (100 characters maximum),
status intersects current rights. Duplicate/unknown/operator keys are errors.
Missing/denied scoped resources share 404 `RESOURCE_NOT_FOUND`; 401
`SESSION_INVALID` is distinct from Auth/datastore 503 and sanitized 500. Dependency
failure must not clear the account session or become a successful empty list.

Switching tenant/course needs to discard the previous selection's data lifetime
and re-read the selected scope. Auth and Tenant are rechecked on each request;
the last verification is not atomic across services, and offset pages are not a
snapshot across requests. See [Tenant runtime details](../../services/tenant-service/README.md)
and the [Cook evidence](../reports/2026-12-11/2026-12-11-public-tenant-course-contract-cook.md).
Direct HTTP tests alone do not establish gateway readiness. PR 2B verifies configured Kong HTTPS through an isolated real-service fixture; it does not prove browser cookie handling or production deployment.

## Account session boundary

Shared HTTP and shared-envelope decoding stay separate from the operation-specific Auth decoder. A decoded Auth 401 from a session read means anonymous; login/MFA rejections and 403/429/5xx/malformed/proxy failures follow their own UI paths. No automatic POST/factor retry or generic transport auto-logout is installed.

The real account and demo subtrees own separate query/component lifetimes. `/account` displays the verified account only, without fixture tenant/course roles. Demo entry makes no Auth calls; returning to real Auth bootstraps again. Contract fixture tests exercise these frontend boundaries, not server authorization.

Registration projects exactly four request fields, validates name/email and raw-password limits, and decodes only the documented `201` shape. Validation, disabled registration, unavailable email and Retry-After have separate UI handling. An uncertain POST outcome blocks immediate resubmission until an explicit user action; `/me` cannot establish that signup committed. Only the normalized email/notice crosses into login route state, never passwords.

## Gateway configuration and verification

`VITE_PUBLIC_API_BASE_URL` accepts a public HTTP(S) origin only; unset/empty/whitespace falls back to the browser origin. Both it and `VITE_REAL_AUTH_ENABLED` are build-time settings. Same-origin development can use the server-only `DEV_GATEWAY_UPSTREAM` proxy and optional paired local TLS files. The container exposes runtime `GATEWAY_UPSTREAM`, `GATEWAY_TLS_SERVER_NAME` and `GATEWAY_TLS_CA_FILE`; upstream changes in same-origin mode do not require a JS rebuild. Both proxies preserve contract paths, browser Origin, cookies and CSRF; upstream TLS verification is enabled.

See [`apps/web/README.md`](../../apps/web/README.md) for exact dev/container/live commands and topology prerequisites. Unit/component/Chromium contract fixtures and disposable HTTP/HTTPS proxy tests establish FE/config behavior only. `playwright.live.config.ts` requires explicit real-target credentials, collects no secret traces and makes registration separately opt-in. Real gateway smoke, native zoom and screen-reader checks remain BLOCKED until their environment/evidence is available; no backend/workflow/ruleset changes are implied.
