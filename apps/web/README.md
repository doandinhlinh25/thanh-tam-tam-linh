# Minh Tâm frontend — account authentication and demo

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

`/login` is the entry for issued accounts; `/account` shows the server profile after session verification. Real Auth is **disabled by default**, so this entry currently shows an unavailable state and a link to `/demo/login`. There is no automatic mock login for a real account.

Copy `.env.example` to your own local `.env` only when preparing an approved public gateway environment. `VITE_REAL_AUTH_ENABLED=true` opts in to network Auth; `VITE_PUBLIC_API_BASE_URL` optionally sets the public gateway origin (otherwise the browser origin). Never use an internal/service URL or put secrets in Vite variables. Do not enable shared/live deployments until the prerequisites below are verified.

The demo uses synthetic data and in-memory UI state. Demo routes make no Auth calls, store no uploaded file contents, and do not persist edits after refresh.

Students can add PDF/DOCX metadata to a personal demo library for one of their seeded courses. The selected file's contents are not read, uploaded, or retained; personal entries disappear when the student session ends and do not appear in teacher/admin shared course materials. The assistant may show fixed synthetic examples, but it does not analyze or cite the selected file.

The admin AI evaluation page also uses fixed demo fixtures. Runs do not call an AI model or evaluation service; seeded questions show deterministic sample scores, and questions without a matching result remain unevaluated.

## Demo roles

Open `/demo/login`. Use a quick-entry card to open one of the three role views:

- **Sinh viên:** `minhanh@minhtam.demo`
- **Giáo viên:** `colan@minhtam.demo`
- **Quản trị viên tổ chức:** `admin@minhtam.demo`

All three demo accounts use the public sample password `demo1234`. Demo signup at `/demo/signup` (legacy `/signup` redirects here) opens a temporary student or teacher session; it does not create a persistent account. Admin is available only as the seeded demo persona. Role-scoped menus and data are for product review and do not enforce authorization.

## Checks

```sh
# From the repository root
npm run typecheck --prefix apps/web
npm run build --prefix apps/web
npm test --prefix apps/web -- --run
npm run test:e2e --prefix apps/web
# Real UI with intercepted contract fixtures (not a live integration):
npm run test:e2e --prefix apps/web -- --config=playwright.auth.config.ts --workers=1

# Or from apps/web
npm run typecheck
npm run build
npm test -- --run
npm run test:e2e
```

The UI tests use Vitest, jsdom, and Testing Library. The default Playwright config starts a dedicated Vite server with Auth disabled on `127.0.0.1:4173`; the Auth fixture config uses `4174` with the flag enabled and intercepts requests only in test code. Both configs refuse to reuse an existing server and keep output under ignored `.test-data/fe-auth-session/`. Playwright uses Chromium; install its browser with `npx playwright install chromium` in an environment where browser downloads and local server binding are allowed. A failed E2E run caused by environment permissions does not establish a browser test result.

## Frontend structure and API boundary

- `src/app/` owns routes and separate query/component lifetimes for the real account and demo families.
- `src/features/auth/` owns the Auth adapter, in-memory server session and issued-account forms/pages; `src/features/demo/` owns demo authentication and fixtures. Role workspaces remain demo-only.
- `src/shared/` owns the generic public-gateway transport, query setup, shared UI, domain types, and theme.
- `src/test/` and `e2e/` contain component and browser test support.

`sendHttp` owns public-gateway requests, forced credentials, cancellation and redirect rejection. `requestApi<T>` decodes only the shared envelope. `createAuthApi` decodes the distinct Auth contract, preserving operation status and optional reasonCode/Retry-After; the session owner decides how each error affects the current flow. The account type is never converted to a demo role/course list.

Real Auth supports password login, rememberPassword, MFA completion with OTP or recovery code, `/me` + CSRF bootstrap, revalidation when returning to the tab, and current-session logout. Account/CSRF/challenge stay in memory; password/factors stay in their current form. It stores no token in localStorage/sessionStorage. Ambiguous POST results are reconciled through safe reads; mutations and factors are not replayed automatically. Opening demo does not log out the real server cookie; returning to the account area verifies the session again.

A valid `Retry-After` delay on a rate-limited session read or logout disables that action and shows a countdown. Logout reconciliation and later safe reads preserve the logout deadline. Expiry only enables an explicit retry; missing or invalid delays do not create a countdown.

## Live integration prerequisites — Auth/Platform handoff

The FE preparation changes no backend or gateway files. The checked-in [`auth-account.v1.yaml`](../../contracts/openapi/auth-account.v1.yaml) supplies login, MFA, profile and logout DTOs. `GET /api/v1/auth/csrf` currently follows the working `account.controller.ts` handler and is explicitly **source-derived** until Auth provides its versioned operation/schema/errors.

Before enabling live Auth, owners must supply the public Kong Auth route, matching browser Origin/CORS/preflight/cookie/CSRF setup, MFA startup configuration, Mongo replica set, and isolated active test accounts (including MFA factors, provided outside Git). SameSite/credentials alone do not prove the topology works. Do not bypass Kong by pointing FE at Auth directly.

Live smoke must use the real public gateway without interception: password login, MFA 202→200, reload restoration, logout/revocation, and rejected missing/wrong Origin/CSRF. Record environment/SHA and outcomes without passwords, factors, tokens or credential-bearing traces. Fixture tests prove UI behavior only. Live integration remains blocked until that handoff and smoke pass.

See [`frontend-api-map.md`](../../docs/engineering/frontend-api-map.md) for the operation map. Tenant/course data and workspace routing from real membership remain a separate slice; `/me` platformRole does not authorize a demo role route.
