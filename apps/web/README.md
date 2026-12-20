# Minh Tâm frontend — account, document workspace and demo

## Run from the repository root

```sh
npm install --prefix apps/web
npm run dev
```

## Run from `apps/web`

```sh
npm install
npm run dev
```

`/login` signs in an issued account; `/signup` registers an ordinary account; `/account` shows the server profile after session verification. Real Auth is **disabled by default**, so the real entry pages show an unavailable state and a link to `/demo/login`. There is no automatic mock login for a real account.

Copy `.env.example` to your own local `.env` when preparing a gateway environment. Browser settings are build-time values: `VITE_REAL_AUTH_ENABLED=true` opts in to network Auth; `VITE_DOCUMENT_READS_ENABLED=true` opts in to live workspace reads; `VITE_COURSE_DOCUMENT_WRITES_ENABLED=true` (requires `VITE_DOCUMENT_READS_ENABLED=true`) opts in to course PDF upload (`POST /api/v1/courses/{courseId}/documents`) and failed-document reprocess (`POST /api/v1/courses/{courseId}/documents/{documentId}/reprocess`); `VITE_PUBLIC_API_BASE_URL` optionally sets the public gateway origin. Unset, empty or whitespace-only values use the browser origin. Only HTTP(S) origins are accepted, without credentials, a path prefix, query or fragment. Never put internal/service URLs or secrets in Vite variables. Keep shared/live deployments disabled until the prerequisites below are verified.

## Configure local development

The preferred local topology serves `/api` through Vite to the gateway. For example, put these non-secret values in an ignored `apps/web/.env.local`, adjusting the upstream to the gateway address supplied by its owner:

```dotenv
VITE_REAL_AUTH_ENABLED=true
VITE_PUBLIC_API_BASE_URL=
DEV_GATEWAY_UPSTREAM=http://127.0.0.1:8000
```

Then run `npm run dev --prefix apps/web`. `DEV_GATEWAY_UPSTREAM` is a server-only origin, never a direct Auth-service target. Leaving it empty disables the proxy. `/api` paths, browser Origin, cookies and CSRF headers are preserved; the proxy does not rewrite cookies or invent an allowed Origin. Restart Vite after config changes.

When the browser origin must use HTTPS, set both `DEV_TLS_CERT_FILE` and `DEV_TLS_KEY_FILE` to a locally trusted certificate/key pair outside Git. For an HTTPS gateway with a private CA, provide `NODE_EXTRA_CA_CERTS=/absolute/path/to/ca.pem` in the process environment **before** starting Vite. Upstream TLS verification stays enabled; browser trust in the FE certificate must also be configured locally. Never commit private keys or disable certificate checking.

Alternatively set `VITE_PUBLIC_API_BASE_URL` to the externally reachable public gateway origin and leave the dev proxy empty. Direct cross-origin requests need the gateway owner's matching CORS, credentials, Origin and cookie/site configuration. A successful local proxy test does not prove that deployment topology.

## Configure the frontend container

```sh
docker build -t minhtam-web:local \
  --build-arg VITE_REAL_AUTH_ENABLED=true \
  --build-arg VITE_PUBLIC_API_BASE_URL= apps/web
# Run on a network that can resolve/reach the gateway named here:
docker run --rm -p 127.0.0.1:3000:80 \
  -e GATEWAY_UPSTREAM=http://kong:8000 minhtam-web:local
```

The `VITE_*` settings are public build arguments: changing them requires rebuilding the bundle. With an empty public URL, the browser uses its own origin and Nginx proxies `/api`; changing that upstream only requires restarting the container with `GATEWAY_UPSTREAM`. It defaults to `http://kong:8000`, which requires the appropriate Docker DNS/network. For a standalone container, supply a gateway address reachable from that container. This also applies when a direct public API origin is baked into the bundle: configure the container's upstream rather than leaving an unresolvable default.

`GATEWAY_UPSTREAM` accepts an HTTP(S) origin without credentials/path/query. `GATEWAY_TLS_SERVER_NAME` optionally overrides the hostname checked and sent as SNI; its default is the upstream hostname. `GATEWAY_TLS_CA_FILE` defaults to `/etc/ssl/certs/ca-certificates.crt`. For a private CA, mount the **public CA bundle** read-only and set that variable to its absolute container path. Invalid settings stop startup. Nginx verifies upstream TLS, preserves `/api` paths/Origin/cookies/CSRF, and does not retry mutations against another upstream.

Nginx serves HTTP inside the container. A deployment using Secure cookies needs the agreed public HTTPS edge/topology; publishing port 3000 alone does not establish a working production cookie flow. Server TLS keys belong outside the FE build context; `.env` files and certificate/key formats are excluded from the image context.

The demo uses synthetic data and in-memory UI state. Demo routes make no Auth calls, store no uploaded file contents, and do not persist edits after refresh.

Students can add PDF/DOCX metadata to a personal demo library for one of their seeded courses. The selected file's contents are not read, uploaded, or retained; personal entries disappear when the student session ends and do not appear in teacher/admin shared course materials. The assistant may show fixed synthetic examples, but it does not analyze or cite the selected file.

The admin AI evaluation page also uses fixed demo fixtures. Runs do not call an AI model or evaluation service; seeded questions show deterministic sample scores, and questions without a matching result remain unevaluated.

## Document workspace (slice 3)

Set both `VITE_REAL_AUTH_ENABLED=true` and `VITE_DOCUMENT_READS_ENABLED=true`,
restart Vite/rebuild, sign in, then use **Mở không gian tài liệu** on `/account`.
The new flag defaults to false; Docker accepts the same optional build argument.
`/workspace/dashboard` is for tenant owners/admins/lecturers;
`/workspace/documents` is for authorized members including students. Tenant roles
come from the server, never from the demo role picker. The server enforces every
resource read.

Activation requires deployed public Tenant/course reads from PRs #38/#40
(`tenant-course.v1.yaml` on `feat/public-tenant-course-gateway@9ca4023`), the
dashboard and Document read routes, a working cookie/HTTPS topology, and backend
`DASHBOARD_ENABLED`/`DOCUMENT_OPERATIONS_ENABLED` configuration. The Tenant/course
dependency is absent from this slice's main baseline `a5002d2`; keep live rollout
disabled until it is integrated and verified. This branch changes no backend.

The workspace supports paged organization/course selection, dashboard partial
sections, recent-document details, server filename/status/course filters and
pagination, metadata/excerpts, and processing reads. Pending lists refresh every
5 seconds; an open detail honors `pollAfterSeconds` and stops at terminal status,
zero interval, or error. Hidden pages pause polling; scope/navigation/session
changes cancel obsolete reads. Retry-After gates explicit retry. Unknown values
stay unknown; there is no simulated progress or live delete. Course PDF upload
and failed-document reprocess are separately gated behind
`VITE_COURSE_DOCUMENT_WRITES_ENABLED=true` (requiring
`VITE_DOCUMENT_READS_ENABLED=true` plus deployed Kong `GATEWAY_UPLOAD_CONFIG`,
`DOCUMENT_OPERATIONS_ENABLED=true`, `DOCUMENT_REPROCESS_ENABLED=true`,
`DOCUMENT_ALLOWED_ORIGINS`, and `MAX_UPLOAD_BYTES=10485760`).

All requests use the public gateway and no-store cookies. Query state stays in
memory and is scoped by user/organization/course/filters; no old-scope placeholder
or demo fallback is used. Fixture browser tests verify FE behavior only. Full
record and acceptance evidence: [slice 3](../../docs/engineering/frontend-dashboard-documents.md).

## Personal document library (PR-FE-1)

Build with both `VITE_REAL_AUTH_ENABLED=true` and `VITE_PERSONAL_DOCUMENTS_ENABLED=true`.
The library defaults to off. Each active member can open **Tài liệu cá nhân**
from `/account` or the workspace and select an organization at
`/workspace/personal-documents`. This works with `VITE_DOCUMENT_READS_ENABLED=false`.
Course choices load only when a member opens a label selector. A course label
helps the owner find the file and grants no additional access.

Use the [public personal document API](../../contracts/openapi/personal-documents.v1.yaml)
through Kong. A live deployment needs the public tenant and optional course
reads from #38/#40, HTTPS and session/CSRF configuration, plus Document with
`PERSONAL_DOCUMENTS_ENABLED=true`, its authorization service, Mongo indexes
and private object storage. Check the edge and service upload limits. The
frontend accepts a single PDF or DOCX up to 20 MiB. The service may set a
smaller limit with `MAX_UPLOAD_BYTES`. The frontend Nginx template allows 21 MiB
on the collection path to accommodate multipart overhead.

Members can search by name, filter by label or status, preview a PDF in a
supported browser and download either original. The original remains available
when `PERSONAL_DOCUMENT_WORKER_READY=false`. Only an open detail can poll for
processing. Deletion requires confirmation and a pending cleanup can be checked
manually. A retry reuses the same file, label and idempotency key. Retry and
cleanup information stay in memory for the current account, organization and
page. After leaving or reloading, check the library before uploading again.

Disable the library flag and rebuild to remove the entry point without deleting
stored files.

## Course-scoped AI Evaluation Management

Set both `VITE_REAL_AUTH_ENABLED=true` and `VITE_EVALUATION_MANAGEMENT_ENABLED=true`,
restart Vite/rebuild, sign in, and navigate to `/admin/evaluation` (also linked from
`/account` and non-student `/workspace/*` views). The flag defaults to `false`, leaving
`/admin/evaluation` in Demo mode until opted in. Docker accepts the same optional
`VITE_EVALUATION_MANAGEMENT_ENABLED` build argument.

Activation requires the merged Evaluation Management backend (PR #39,
`contracts/openapi/evaluation-management.v1.yaml`), `EVALUATION_MANAGEMENT_ENABLED=true`
and `python -m scripts.evaluation_migrate` on `chat-service`, Kong `chat-evaluation-service`
routes, and public Tenant/course reads. Starting a run (`POST .../runs`) returns HTTP 202
without executing a model; the browser drives sequential `POST .../advance` calls with
`expectedIndex`, supporting pause, resume, 1-step advance, cancel, and CSV/JSON export.
Container Nginx routes `.../evaluation-runs/.../advance` with `proxy_read_timeout 65s`
to match Kong's 60-second read timeout.

## Tenant storage quota & usage (PR-FE-4)

Set `VITE_REAL_AUTH_ENABLED=true`, `VITE_DOCUMENT_READS_ENABLED=true`, and
`VITE_STORAGE_QUOTA_ENABLED=true` (all default `false`; Docker accepts the same
build argument) to enable the tenant-wide storage usage card in
`WorkspacePage` (`TenantWorkspace`) on `/workspace/dashboard` (full view) and
`/workspace/documents` (compact view) for `tenant_owner` and `tenant_admin`
accounts only. Mounting above the course-keyed content keeps the tenant-wide
snapshot intact across course filter changes and independent of `/courses`
availability. `lecturer` and `student` roles do not render the card and trigger
zero requests to `GET /api/v1/tenants/{tenantId}/storage`.

Activation requires backend PR #44 (`contracts/openapi/storage-quota.v1.yaml`),
initialized `storage_accounts`, and `DOCUMENT_STORAGE_QUOTA_ENABLED=true` on
`document-service`. Units follow backend binary `1 MB = 1,048,576 bytes` and
count `original_source_files` across course and personal libraries only.
`403 FEATURE_DISABLED` renders a calm non-blocking notice; `503 STORAGE_*`
errors remain retryable without logging the user out.

Shared upload quota error mapping (`describeStorageUploadError` in
`src/features/storage/model/storageQuotaErrors.ts`) covers
`409 STORAGE_QUOTA_EXCEEDED`, `409 STORAGE_RESERVATION_CONFLICT`, and
`503 STORAGE_POLICY_UNAVAILABLE` / `STORAGE_ACCOUNT_NOT_READY` /
`STORAGE_ACCOUNT_UNAVAILABLE` (preserving `Idempotency-Key` on 503 retries) so
course and personal upload forms (PR-FE-1 / PR-FE-2) can wire it directly once
merged.

## Notifications inbox (PR-FE-5)

Set both `VITE_REAL_AUTH_ENABLED=true` and `VITE_NOTIFICATIONS_ENABLED=true`
(independent of `VITE_DOCUMENT_READS_ENABLED`), restart Vite/rebuild, and sign in.
The flag defaults to `false`; Docker accepts the same build argument.
Authenticated users across all roles (including invited users with 0 tenants on
`/account`) see `<NotificationBell />` with a bounded unread badge (`1..20` /
`20+` / `•`), an accessible slide-over drawer, and the full `/notifications` page
for `document.completed`, `document.failed`, and `tenant.invitation` alerts.
Read/unread toggles send `PATCH /api/v1/notifications/{id}` with an in-memory
session CSRF token fetched via `GET /api/v1/auth/csrf` (retrying once on
`403 CSRF_INVALID`). Demo routes never call `/api/v1/notifications`.

## Scoped AI usage & quota reporting (PR-FE-6)

Build with both `VITE_REAL_AUTH_ENABLED=true` and `VITE_AI_USAGE_REPORTS_ENABLED=true`.
The report defaults to off and works independently of `VITE_DOCUMENT_READS_ENABLED`.
Tenant owners, admins, and lecturers can open **Báo cáo AI** from `/account` or the
workspace at `/workspace/ai-usage` (students do not see the tab, and the server enforces
`403 ACCESS_DENIED`).

Use the [public AI usage report API](../../contracts/openapi/ai-usage.v1.yaml) through
Kong (`GET /api/v1/tenants/{tenantId}/ai-usage`) with `AI_USAGE_REPORTS_ENABLED=true`
in `chat-service`. Reports aggregate persisted course chat `model_usage` records in UTC
(up to 93 days; default last 7 UTC days including today). Owner/Admin users see **Chat
runtime quota** (`chat.model_usage`) and **Tenant reservation quota** (`tenant.daily_usage`)
as two separate current-UTC-day ledgers; lecturers receive `quota: null`. The frontend
Nginx template sets `proxy_read_timeout 30s` on `/api/v1/tenants/{tenantId}/ai-usage`
to accommodate Chat's 18s deadline and Kong's 25s read timeout.

## Tenant activity audit & export (PR-FE-7)

Build with both `VITE_REAL_AUTH_ENABLED=true` and `VITE_ACTIVITY_AUDIT_ENABLED=true`.
The audit log defaults to off and works independently of `VITE_DOCUMENT_READS_ENABLED`.
Tenant owners and admins can open **Nhật ký hoạt động** from `/account` or the workspace
at `/workspace/activity` (hidden for lecturers and students; the server enforces
`403 ACCESS_DENIED`).

Use the [public tenant activity audit API](../../contracts/openapi/activity-audit.v1.yaml)
through Kong (`GET /api/v1/tenants/{tenantId}/activity`, `/{eventId}`, and `/export`)
with `ACTIVITY_AUDIT_ENABLED=true` in `tenant-service`. Pagination reuses the server's
returned `window` across pages and exports to prevent drift. Exports support CSV and JSON
attachments up to 5,000 rows / 4 MiB (`413 EXPORT_TOO_LARGE` when exceeded). The frontend
Nginx template sets `proxy_read_timeout 25s` on the activity audit paths to match Kong's
20s read timeout.

## Course document versions & cleanup (PR-FE-8)

Build with `VITE_REAL_AUTH_ENABLED=true`, `VITE_DOCUMENT_READS_ENABLED=true`, and
`VITE_DOCUMENT_VERSIONS_ENABLED=true`. The flag defaults to `false`. When enabled,
`DocumentDetails` renders a **Lịch sử phiên bản** section backed by
[`contracts/openapi/document-versions.v1.yaml`](../../contracts/openapi/document-versions.v1.yaml)
through Kong (`document-version-service`). Owners, admins and assigned lecturers
can replace the PDF (`expectedVersion` CAS + `Idempotency-Key` + `X-CSRF-Token`),
restore retained versions (creating a new monotonically increasing version), track
operation receipts (`UPLOADING` → `ACCEPTED`/`ABORTED`), and permanently purge
retired versions (`PURGING` → `PURGED` tombstone, blocked on the current version).
Students see read-only version history. Nginx allows `21m` upload body and `185s`
read/send timeouts on the course document version routes.

## Demo roles

Open `/demo/login`. Use a quick-entry card to open one of the three role views:

- **Sinh viên:** `minhanh@minhtam.demo`
- **Giáo viên:** `colan@minhtam.demo`
- **Quản trị viên tổ chức:** `admin@minhtam.demo`

All three demo accounts use the public sample password `demo1234`. Demo signup at `/demo/signup` opens a temporary student or teacher session; it does not create a persistent account. `/signup` belongs to real Auth. Admin is available only as the seeded demo persona. Role-scoped menus and data are for product review and do not enforce authorization.

## Checks

```sh
# From the repository root
npm run typecheck --prefix apps/web
npm run build --prefix apps/web
npm test --prefix apps/web -- --run
npm run test:e2e --prefix apps/web
# Real UI with intercepted contract fixtures (not a live integration):
npm run test:e2e --prefix apps/web -- --config=playwright.auth.config.ts --workers=1
# Workspace and personal document library fixtures at 390px, 768px and 1440px (not a live integration):
npm run test:e2e --prefix apps/web -- --config=playwright.workspace.config.ts --workers=1
# Course AI Evaluation Management fixtures at 1280px/375px (not a live integration):
npm run test:e2e --prefix apps/web -- --config=playwright.evaluation.config.ts --workers=1
# Notifications inbox contract fixtures at 1280px/375px (not a live integration):
npm run test:e2e --prefix apps/web -- --config=playwright.notifications.config.ts --workers=1
# Course document versions & cleanup fixtures (not a live integration):
npm run test:e2e --prefix apps/web -- --config=playwright.document-versions.config.ts --workers=1
# Disposable Vite/proxy integration tests; container cases explicitly skip without an image:
node --test apps/web/test/gateway-deployment.test.mjs
# Include actual Nginx startup/proxy/TLS tests after building the image above:
FE_GATEWAY_IMAGE=minhtam-web:local node --test apps/web/test/gateway-deployment.test.mjs
# Synthetic failing-MFA/timeout runs; checks every artifact and reporter output for secrets:
node --test apps/web/test/live-auth-artifacts.test.mjs

# Or from apps/web
npm run typecheck
npm run build
npm test -- --run
npm run test:e2e
```

The UI tests use Vitest, jsdom, and Testing Library. The default Playwright config starts a dedicated Vite server with Auth disabled on `127.0.0.1:4173`; the Auth fixture config uses `4174` with the flag enabled and intercepts requests only in test code. Both configs exclude live specs, isolate public/proxy/TLS settings, refuse to reuse an existing server and keep output under ignored `.test-data/fe-auth-session/`. Playwright uses Chromium; install its browser with `npx playwright install chromium` in an environment where browser downloads and local server binding are allowed. A failed E2E run caused by environment permissions does not establish a browser test result. Deployment probes use disposable loopback servers, temporary synthetic certificates and, when explicitly configured, owned containers; they do not start or modify the backend stack.

## Frontend structure and API boundary

- `src/app/` owns routes and separate query/component lifetimes for the real account and demo families.
- `src/features/auth/` owns the Auth adapter, in-memory server session and issued-account forms/pages; `src/features/demo/` owns demo authentication and fixtures. Role workspaces remain demo-only.
- `src/features/workspace/` owns real scope selection, per-operation DTO decoders and read lifecycle; `LiveOverviewPage`, `LiveDocumentsPage` and `DocumentDetails` consume it. Demo pages keep their own adapters.
- `src/features/personalDocuments/` owns private upload, search, metadata, processing, original content and deletion. It reuses the real session and tenant selector.
- `src/shared/` owns the generic public-gateway transport, query setup, shared UI, domain types, and theme.
- `src/test/` and `e2e/` contain component and browser test support.

`sendHttp` owns public-gateway requests, forced credentials, cancellation and redirect rejection. `requestApi<T>` decodes only the shared envelope. `createAuthApi` decodes the distinct Auth contract, preserving operation status and optional reasonCode/Retry-After; the session owner decides how each error affects the current flow. The account type is never converted to a demo role/course list.

Real Auth supports registration, password login, rememberPassword, MFA completion with OTP or recovery code, `/me` + CSRF bootstrap, revalidation when returning to the tab, and current-session logout. Account/CSRF/challenge stay in memory; passwords/factors stay in their current form. It stores no token in localStorage/sessionStorage. Ambiguous session mutations use safe reads for reconciliation; mutations and factors are not replayed automatically. Opening demo does not log out the real server cookie; returning to the account area verifies the session again.

Registration sends only full name, normalized email, raw password and confirmation. It validates name/email limits, the contract's 12–128 UTF-16-unit password length and 72 UTF-8-byte cap, plus matching confirmation. Successful `201` must decode as an active ordinary account with `emailVerifiedAt: null`; it returns to login with only an email/notice. It creates no FE session, email verification, tenant membership or demo role. Existing-account login validation is unchanged.

Signup distinguishes validation, registration-disabled, unavailable-email and rate-limit outcomes. Pending submissions are locked; a valid Retry-After shows a countdown. Network/proxy/invalid-success outcomes are explicitly uncertain: no automatic retry, auto-login or `/me` guess. The user can choose login or explicitly unlock another attempt; unlocking alone does not send a POST.

Returning to the tab revalidates the session while preserving the mounted signup draft. Controls stay disabled until the session is confirmed anonymous; a confirmed authenticated session redirects to account and removes the form. Passwords remain form-local and disappear when leaving signup; no draft is copied into persistent storage or route state.

A valid `Retry-After` delay on a rate-limited session read or logout disables that action and shows a countdown. Logout reconciliation and later safe reads preserve the logout deadline. Expiry only enables an explicit retry; missing or invalid delays do not create a countdown.

## Live integration prerequisites — Auth/Platform handoff

The FE preparation changes no backend or gateway files. The checked-in [`auth-account.v1.yaml`](../../contracts/openapi/auth-account.v1.yaml) supplies registration, login, MFA, profile and logout DTOs. `GET /api/v1/auth/csrf` currently follows the working `account.controller.ts` handler and is explicitly **source-derived** until Auth provides its versioned operation/schema/errors.

Before enabling live Auth, owners must supply the public Kong Auth route, matching browser Origin/CORS/preflight/cookie/CSRF setup, MFA startup configuration, Mongo replica set, and isolated active test accounts (including MFA factors, provided outside Git). SameSite/credentials alone do not prove the topology works. Do not bypass Kong by pointing FE at Auth directly.

Live smoke must use the real public gateway without interception: password login, MFA 202→200, reload restoration, logout/revocation, and rejected missing/wrong Origin/CSRF. Record environment/SHA and outcomes without passwords, factors, tokens or credential-bearing traces. Fixture tests prove UI behavior only. Live integration remains blocked until that handoff and smoke pass.

The prepared live suite targets an **already running**, isolated FE/gateway deployment; it starts no server and performs no interception. Supply credentials through a secure local process environment, then run:

```sh
npm run test:e2e --prefix apps/web -- --config=playwright.live.config.ts
```

| Process variable | Meaning |
| --- | --- |
| `FE_E2E_BASE_URL` | Required real FE HTTP(S) origin, already built with Auth enabled |
| `FE_E2E_API_ORIGIN` | Optional actual public API origin; defaults to FE origin |
| `FE_E2E_EMAIL`, `FE_E2E_PASSWORD` | Required isolated issued-account credentials, outside Git |
| `FE_E2E_OTP` **or** `FE_E2E_RECOVERY_CODE` | One fresh factor if that account requires MFA; never both |
| `FE_E2E_ALLOW_REGISTRATION=true` | Explicit opt-in to creating one ordinary account on the approved isolated target |
| `FE_E2E_REGISTRATION_EMAIL`, `FE_E2E_REGISTRATION_PASSWORD` | Fresh isolated registration inputs, required only with opt-in |

Missing required inputs fail preflight as BLOCKED. Without registration opt-in that case is explicitly skipped/BLOCKED; an issued-account pass alone does not verify signup. The live suite disables retries, traces, video and screenshots, sets `PLAYWRIGHT_NO_COPY_PROMPT=1` before workers start to suppress Playwright's automatic failure page snapshots, and reports only safe failure phases. The artifact regression executes the locked runner with synthetic pending MFA/timeout cases and scans all produced files and stdout/stderr; rerun it when upgrading Playwright. It keeps the old HttpOnly cookie only in memory for a post-logout revocation probe. Optional registration does not automatically retry or delete the account; arrange data cleanup with its owner. Do not enable credential-bearing debug logs or commit real environment files. Screen-reader and native browser zoom checks remain separate manual evidence; fixture keyboard/viewport checks do not substitute for them.

See [`frontend-api-map.md`](../../docs/engineering/frontend-api-map.md) for the operation map. Tenant/course data and workspace routing from real membership remain a separate slice; `/me` platformRole does not authorize a demo role route.

## Conversation history tools (PR-FE-9)

Build with both `VITE_REAL_AUTH_ENABLED=true` and `VITE_CONVERSATION_LIBRARY_ENABLED=true`.
The feature defaults to off. Any active tenant member (`student`, `lecturer`,
`tenant_admin`, `tenant_owner`) can open **Lịch sử hội thoại** from `/account`
or `/workspace` to manage their own conversations at `/workspace/conversations`.
Use the [conversation library API](../../contracts/openapi/conversation-library.v1.yaml)
through Kong (`chat-conversation-library-service`, `CONVERSATION_LIBRARY_ENABLED=true`
in Chat). The Nginx template adds a dedicated `/api/v1/conversation-library`
location block with `proxy_read_timeout 25s` and `access_log off`.
