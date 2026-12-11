# Brainstorm — Bước 1: FE Auth local qua Kong — 10/12/2026

## Problem statement

Request:

> “hãy làm lần lượt các bước, chia làm nhiều PR, mỗi PR thì phải commit nhiều lần sau mỗi cái nhỏ, hãy bắt đầu bước 1 trước, dùng $scout”

Scout xác nhận FE Auth đã có trên GitHub main, nhưng chưa có một baseline local hiện tại và tái lập được cho FE chạy qua Kong/Auth. Local overlay cũ nằm trong worktree dirty, dùng route Auth rộng và tên service cũ; nó không thể được dùng nguyên trạng với main hiện tại.

Bài toán của bước 1 là tạo một đường kiểm thử local có thể lặp lại cho login, signup, MFA, session restore, logout/revocation, Origin và CSRF, trong khi giữ đúng route/contract/Auth security của GitHub main.

## Goals and non-goals

### Goals

- Có topology local rõ ràng, tách khỏi các worktree và volumes hiện có.
- FE gọi Auth qua public gateway route; browser không gọi thẳng Auth service.
- Kiểm chứng login 200, MFA 202 rồi hoàn tất factor, reload session, CSRF/Origin rejection và logout/revocation.
- Giữ registration đóng mặc định; registration chỉ bật có chủ ý trên dữ liệu local cô lập sau email-index readiness.
- Chia delivery thành các PR độc lập, mỗi PR có các commit nhỏ với điểm kiểm tra rõ ràng.
- Không đưa secret thật, private key, cookie, token hoặc generated runtime artifacts vào Git.

### Non-goals

- Không thay đổi Auth business rules, JWT/session model, MFA algorithm, tenant permissions hoặc backend contract.
- Không bật production registration, không migrate dữ liệu thật, không deploy.
- Không tích hợp tenant/course workspace thật trong bước này.
- Không giải quyết Chat/Retrieval, Document worker, vector search hay RAG live.
- Không tuyên bố live public gateway readiness chỉ từ fixture hoặc mock tests.
- Không tự tạo account trên môi trường dùng chung và không tự cleanup account sau live smoke.

## Requirements

### Confirmed

- User muốn triển khai tuần tự, chia nhiều PR và commit nhỏ sau mỗi phần việc.
- Repository yêu cầu workflow Scout → Brainstorm → Plan → Cook → Test → Review; Cook/commit/PR chưa được bắt đầu trong Scout.
- GitHub main baseline cần dùng là f892dff7be904597916f3c392726dc56b7758ff1.
- Auth browser routes hiện tại là exact HTTPS paths: register, login, login/2fa, logout, me, csrf.
- Browser mutations cần allowed Origin; valid session mutations cần session-bound X-CSRF-Token.
- Auth cần MongoDB replica set/Atlas, JWT/service configuration và MFA encryption configuration.
- FE Auth hiện dùng credentialed public-gateway requests, in-memory session/CSRF/challenge và opt-in live Playwright.
- Existing user worktrees, untracked files and private environment files phải được giữ nguyên.

### Proposed

- Dùng một local auth-only profile gồm Mongo replica set, auth-service, Kong và FE; không kéo toàn bộ Chat/Document/Tenant stack vào PR đầu.
- Dùng service name auth-service và exact Kong route declarations giống current main; không copy broad /api/v1/auth route của overlay cũ.
- Dùng HTTPS at the browser edge for the cookie-faithful smoke. FE có thể chạy bằng built web container sau khi local gateway works; Vite HTTP fixture vẫn giữ cho fast proxy tests.
- Tách thành ba PR:
  1. Local Auth/Kong/Mongo runtime and safe initialization.
  2. FE local wiring and browser smoke against that runtime.
  3. Opt-in signup/MFA live smoke and remaining operational hardening only after an isolated account/factor handoff.
- Mỗi PR có nhiều focused commits; mỗi commit phải build hoặc static-check được ở boundary của nó, không stage secrets/generated files.

### Assumptions

- Docker Engine/Compose và OpenSSL tiếp tục sẵn sàng trên máy làm việc.
- Có thể dùng test-only TLS certificates and generated credentials inside ignored runtime directories.
- Owner có thể cung cấp một isolated account and fresh OTP/recovery code if live MFA is required.
- Current Auth and Kong source in GitHub main remains the source of truth during Plan/Cook. Any remote main change requires a fresh Scout.

## Options and trade-offs

### Option A — Auth-only local profile with exact current routes (recommended)

Create a small, task-owned local Compose profile for Mongo replica set, Auth, Kong and FE. Mount the current exact route configuration or an auth-only equivalent that preserves current route/method/TLS/no-retry semantics. Run the browser against the FE container over a local HTTPS edge, with secrets generated into an ignored directory.

Pros:
- Smallest runtime scope for Step 1.
- Reproducible and isolated from the stale full overlay.
- Directly tests the same route shape and cookie/CSRF boundary FE is expected to use.
- Easier to keep PRs and commits independently reviewable.
- Lower memory/build cost than starting Chat, Retrieval, Document, S3 and Tenant.

Cons:
- Requires reconciling current Kong route config and service names.
- Does not prove tenant/course access or full platform startup.
- Needs explicit TLS certificate handling and cleanup.

Security and compatibility:
- Strongest fit with current auth-account contract and gateway rules.
- Registration remains disabled by default.
- No browser service credentials.

### Option B — Port the previous full local overlay

Copy the old local stack from feat/fe-auth-session, then update route names and exact paths. Keep web, Auth, Tenant, Document, Chat, Retrieval, Mongo, Redis, S3 and OPA available.

Pros:
- Historical local smoke and operator commands already exist.
- Provides a broader foundation for later FE slices.

Cons:
- Dirty/stale worktree and old route semantics create high drift risk.
- Much larger build/memory surface and more unrelated failure modes.
- Chat/Retrieval/Document readiness is intentionally incomplete, so a larger stack can create misleading failures.
- More files and commits are needed before Auth can be reviewed.

This option wins only if the team explicitly wants one shared local platform environment immediately and accepts the operational cost.

### Option C — Use the existing gateway HTTPS fixture plus a separately run FE

Reuse infrastructure/gateway/test/compose.yaml and test/gateway-auth.e2e.mjs, add only port/access wiring, and run FE separately with the live Playwright config.

Pros:
- Most faithful to the existing production Kong routes and gateway tests.
- Avoids building unrelated services.
- Existing fixture already tests registration gate, login, MFA, CSRF, rate limits and faults.

Cons:
- The fixture is designed as an internal CI test with no host ports and no FE service.
- Additional access/TLS wiring can change its isolation assumptions.
- Less convenient for day-to-day local development.
- It proves gateway/Auth HTTP behavior better than a user-facing FE path unless carefully extended.

This option wins when the immediate goal is gateway conformance evidence rather than a reusable local developer environment.

## Recommendation

Choose Option A: an auth-only local profile, with exact current routes and an HTTPS browser edge.

Keep the profile deliberately narrow. Use the existing gateway fixture and static tests as reference, but do not mutate the CI fixture into a developer stack. Do not port the old full overlay wholesale. This gives the FE a repeatable local Auth target while preserving the current boundary that Chat/Retrieval and Tenant are not ready for live integration.

Recommended PR/commit structure:

### PR A — local Auth gateway runtime

Commits, in order:

1. Add task-owned local profile skeleton and ignored runtime-data policy.
2. Add Mongo replica-set bootstrap and least-privilege Auth database user.
3. Add Auth service container configuration with required MFA/JWT/Origin variables passed from an ignored env file.
4. Add Kong Auth service and exact route/method/TLS/no-retry configuration using current main semantics.
5. Add local TLS generation and bounded cleanup for only the task-owned Compose project.
6. Add static config/preflight checks and operator README.
7. Add or update a focused gateway smoke command for disabled registration and anonymous health/session boundary.

PR A exit boundary: local stack can start, Kong route config parses, Auth readiness is healthy, registration remains closed, and no secret is tracked.

### PR B — FE local wiring and smoke

Commits, in order:

1. Add documented FE local environment values without secrets.
2. Connect FE dev/build topology to the local gateway origin; keep direct Auth URLs forbidden.
3. Add live smoke setup for password login, /me, /csrf, reload and logout/revocation using the already existing safe live runner.
4. Add explicit checks for missing/wrong Origin and CSRF while preserving the session.
5. Add test/readme evidence boundaries and blocked-state messaging when live credentials are absent.

PR B exit boundary: FE tests and local browser smoke pass against the isolated stack; no account creation or MFA factor is required unless explicitly opted in.

### PR C — opt-in signup and MFA evidence

Commits, in order:

1. Add a local-only registration readiness/preflight command or documented handoff; keep gate closed by default.
2. Add opt-in registration smoke with a fresh isolated email and no automatic cleanup claim.
3. Add opt-in MFA challenge/completion smoke with one fresh OTP or recovery code.
4. Add assertions for no cookie before MFA, cookie/CSRF after completion, replay rejection and logout revocation.
5. Record tested SHA/environment and sanitized evidence only.

PR C exit boundary: signup/MFA evidence is either PASS on an approved isolated target or explicitly BLOCKED with missing inputs. It must not make registration or MFA production defaults less safe.

## Edge cases and failure handling

- Registration disabled must return the Auth error code and create no account.
- Missing, wrong or disallowed Origin must be rejected on browser writes.
- Missing/wrong CSRF must return 403 and leave a still-valid session demonstrably active.
- Password login 401 must not create a cookie or CSRF token.
- MFA login 202 must not create a cookie; invalid/expired/replayed factor must fail.
- A network timeout after a mutation is uncertain; the FE must not replay registration/login/MFA/logout automatically.
- Reload must revalidate /me and obtain CSRF without exposing token values in logs or storage.
- Logout must clear the browser session and subsequent /me with the old cookie must be 401.
- Mongo outage, Kong upstream timeout, malformed/non-JSON fault and OPA failure must remain dependency/fault results, never be translated into false SESSION_INVALID.
- Kong must not retry mutations.
- Registration readiness must fail closed when canonical email data or unique index is not ready.
- Local stack cleanup must affect only its unique project/volumes and never use global prune/down -v.
- FE must handle unavailable, checking, anonymous, login-pending, MFA, factor-pending, authenticated, logout-pending and error states accessibly.
- Live artifacts must not include password, OTP, recovery code, cookie, JWT, screenshots, traces or page snapshots containing those values.

## Acceptance criteria

1. A clean worktree based on GitHub main f892dff is recorded before implementation.
2. The auth-only local profile has separate Mongo/Auth/Kong/FE boundaries, generated ignored secrets and task-owned cleanup.
3. Kong configuration accepts only the exact current Auth paths/methods over HTTPS, with no retries and no public admin/internal routes.
4. Auth starts only with replica-set and MFA configuration; the profile fails closed when required configuration is missing.
5. Registration is closed by default; a disabled registration request creates no account.
6. FE uses only the public gateway origin and credentialed requests; no direct Auth service URL is present in browser config.
7. Password login succeeds with a valid isolated account and produces a server cookie plus CSRF token; wrong credentials do not.
8. Reload restores the session through /me and refreshes CSRF; no token/password enters localStorage, sessionStorage, URL, logs or test artifacts.
9. When MFA is enabled, password login returns 202 with no cookie; one approved OTP or recovery code completes login and issues the session.
10. Missing/wrong Origin or CSRF is rejected; a valid session remains active after rejected logout attempts.
11. Logout succeeds and the old cookie cannot read /me afterward.
12. Existing FE unit/component/fixture suites and gateway static checks pass; live checks are PASS only with an approved isolated target and credentials, otherwise explicitly BLOCKED.
13. Each PR has focused commits with a meaningful green boundary; no commit includes secrets, private keys, generated outputs or unrelated worktree files.
14. Final reports record exact SHA, topology, commands, PASS/FAIL/BLOCKED status and limitations.

## Unresolved decisions

1. **Topology:** approve Option A (recommended auth-only profile), choose Option B full overlay, or choose Option C gateway fixture plus external FE.
2. **Browser edge:** approve HTTPS local FE/Kong (recommended for cookie fidelity) or accept HTTP-only local development with a separate HTTPS live check.
3. **PR scope:** approve PR A/B/C sequence above, or request a different split.
4. **Live credentials:** identify owner and isolated target for account, password and fresh MFA factor. Without this, PR C remains prepared but BLOCKED.
5. **Registration:** keep gate closed for PR A/B and enable only explicit local/isolated PR C smoke (recommended).
6. **Commit policy:** approve focused commits at each numbered checkpoint; no commit/push/PR occurs until the Plan is approved and the relevant authorization is given.
