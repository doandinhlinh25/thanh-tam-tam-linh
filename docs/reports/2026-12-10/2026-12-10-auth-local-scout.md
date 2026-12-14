# Scout — Bước 1: FE Auth local qua Kong — 10/12/2026

## 1. Request and scope

> “hãy làm lần lượt các bước, chia làm nhiều PR, mỗi PR thì phải commit nhiều lần sau mỗi cái nhỏ, hãy bắt đầu bước 1 trước, dùng $scout”

Bước 1 được hiểu là chuẩn bị và xác minh luồng Auth thật từ FE qua Kong local: login, signup, MFA challenge/completion, khôi phục session sau reload, logout/revocation, Origin/CSRF và cấu hình local an toàn. Lượt này chỉ Scout: đọc source/contract/cấu hình/lịch sử evidence; không sửa source/config, không cài dependency, không tạo branch, không commit/push/PR, không start/recreate Docker stack.

Việc chia PR và commit nhỏ được ghi như yêu cầu delivery; file/task cụ thể sẽ quyết định ở BA/Analyze/Plan sau Scout.

## 2. Project overview

- Verified: GitHub main hiện tại là f892dff7be904597916f3c392726dc56b7758ff1, PR #36, ngày 09/12/2026. PR #33 FE Auth foundation đã merge vào main.
- Verified: GitHub main có FE Auth thật ở apps/web với login, signup, account, Auth API adapter, session owner, MFA form và live Playwright config.
- Verified: local root main/feat/fe-auth-session đang ở 365ca45 và stale so với GitHub main. Root source còn shape Auth cũ; không dùng làm baseline implementation mới.
- Verified: worktree feat/fe-auth-session có uncommitted FE Auth source, untracked infrastructure/local overlay, private infrastructure/local/.env và generated files. Không được reset, clean, switch hoặc dùng làm clean branch.
- Verified: current Docker has stopped thanh-local containers/images but no local Auth/Kong runtime is running.

## 3. Git state and preservation

- Root branch: main, HEAD 365ca45a34c609962f05836fb3ecd0b0118258b4.
- Root status: main...origin/main [behind 3], with existing untracked .aws, docs, test-results, plans, reports, handoffs and assignment files. These remain untouched.
- Remote main freshness was verified with git ls-remote and GitHub API at f892dff.
- Existing worktrees include BT3, FE Auth PR, FE Auth session, upload handoff and API errors. No worktree or ref was changed.
- Next implementation must use a separate clean worktree from verified GitHub main f892dff. Do not build from stale or dirty FE Auth worktree.

## 4. Relevant FE and Auth contract

- FE Auth API adapter calls /api/v1/auth/register, login, login/2fa, logout, me and csrf through the public gateway.
- Auth uses a separate code/message/reasonCode response contract; the generic successful/data/error decoder must not be reused blindly.
- Session state, CSRF and MFA challenge stay in memory. The session owner revalidates on visibility/pageshow, aborts stale reads and handles 202 MFA.
- Auth pages are login, signup and account. Signup creates no login session, tenant membership or course membership.
- httpTransport forces credentials include, redirect error and relative public-gateway paths.
- FE config includes VITE_REAL_AUTH_ENABLED, optional public API origin, DEV_GATEWAY_UPSTREAM and optional dev TLS certificate/key.
- OpenAPI auth-account.v1.yaml and current Kong main expose exact HTTPS routes:
  - POST/OPTIONS register, login, login/2fa, logout
  - GET/HEAD/OPTIONS me, csrf
- Legacy admin/internal routes and broad Auth prefixes are not public browser routes.
- Auth requires MongoDB replica set or Atlas, AUTH_TENANT_TOKEN, ALLOWED_ORIGINS, APP_URL, JWT secret and MFA configuration.
- Production session cookie is tokenAdmin with HttpOnly, SameSite Strict and Secure in production. Browser writes require allowed Origin and session-bound X-CSRF-Token.
- Registration requires AUTH_REGISTRATION_ENABLED=true, unique email readiness, strict fields, 12 to 128 password characters, max 72 UTF-8 bytes and rate limits. It returns 201 without cookie/session; login is separate.
- Login returns 200 session or 202 challenge with no cookie/CSRF until login/2fa.

## 5. Local infrastructure evidence and mismatch

- Dirty FE Auth worktree contains infrastructure/local/local.mjs, compose.yaml, kong.yml, README.md and chat-mongo-init.js.
- The old local overlay generates private credentials, builds services sequentially, starts project thanh-local and previously exposed FE at localhost:3000.
- The old overlay uses a broad /api/v1/auth route and service host auth. Current GitHub main production gateway uses exact routes and service host auth-service. This is a material reconciliation risk; old overlay cannot be copied blindly.
- Existing handoff docs report an earlier real-container smoke on 2026-12-05: login 200, me/csrf 200, reload restore, wrong CSRF 403, logout 200 then me 401. This is historical evidence from a stale and dirty worktree, not current-main proof.
- Current containers are exited. No credentials were read or printed.

## 6. Existing verification assets

- FE Auth unit/component tests cover API decoding, session transitions, form validation, MFA, signup and error handling.
- Auth fixture Playwright tests cover synthetic signup/login/MFA/reload/logout/CSRF/retry but do not prove live gateway.
- Live Playwright requires an already running isolated FE/gateway and credentials. It checks login, optional MFA, reload, storage absence, CSRF/Origin rejection, logout and revocation. Registration is explicit opt-in and does not auto-clean the account.
- Live artifact tests scan synthetic diagnostics for credentials. Vite/Nginx deployment tests require an explicit image for Docker cases.
- Backend static and Docker gateway tests cover exact route/methods, TLS, no retries, trusted Kong peer, OPA fail-closed, registration gate, cookie/CSRF, MFA, rate limiting and fault behavior.
- Existing FE reports show fixture/proxy tests passing while real public gateway, live account/factor and manual screen-reader/native zoom remain blocked.

## 7. Commands and baseline

Available FE commands: npm run dev, npm run typecheck, npm run build, npm test and npm run test:e2e from apps/web.

Available gateway commands: npm run gateway:auth:check, npm run test:gateway-auth and node --test test/gateway-auth-config.test.js.

Available old local overlay commands: node infrastructure/local/local.mjs init, check, build, up, status and down.

Environment verified: Node 24.14.0, npm 11.9.0, Java 21.0.13, Docker Compose 5.5.1, OpenSSL present. Docker responds but no relevant containers are running.

No implementation build/test was rerun in this Scout because current root main is stale and no implementation was authorized. Historical local-container evidence must not be reported as current-main live PASS.

## 8. Risks and open questions

1. Current local main is stale and existing Auth worktree is dirty.
2. Old local Kong overlay does not match current exact main gateway routes.
3. Registration requires email-index readiness and isolated data; do not enable on shared data.
4. MFA configuration is mandatory; Auth must fail closed if missing or invalid.
5. Secure/SameSite cookie behavior depends on matching FE origin, Kong HTTPS and Auth allowed Origin.
6. No isolated live account, password, OTP/recovery code or approved registration target is available.
7. Previous FE Auth PR reports record repository CI scope-gate and live/manual accessibility blockers.
8. Splitting setup across PRs needs explicit dependency boundaries so every intermediate commit remains reviewable and testable.
9. Open decision: port the local overlay, use the gateway fixture, or use the existing sandbox with a new exact-route layer.
10. Open decision: use HTTP local development or HTTPS local FE/Kong for cookie-faithful smoke.
11. Open decision: which local Auth account and fresh MFA factor owner will provide for live E2E.
12. Open decision: first PR boundaries and which parts belong to local infrastructure versus FE smoke/config.

## 9. Recommended next step

Scout is complete. Continue to $brainstorm to choose the local topology and ordered PR boundaries. Then use $plan and frontend-git-flow to create a clean branch from verified GitHub main f892dff. A likely PR sequence is:

- PR A: local Auth/Kong runtime overlay reconciled with exact current routes.
- PR B: FE live Auth smoke/config and contract-aligned diagnostics.
- PR C: remaining MFA/signup or operational hardening only if a confirmed gap remains.

No Cook, commit, push, merge or PR creation should happen in Scout.
