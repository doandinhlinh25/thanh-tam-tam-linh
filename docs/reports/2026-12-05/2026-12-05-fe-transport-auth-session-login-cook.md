# Cook: FE transport, Auth adapter, session và đăng nhập

- Task ID: `2026-12-05-fe-transport-auth-session-login`.
- Date: 2026-12-05.
- Plan: [approved FE plan](../../plans/2026-12-05/fe-transport-auth-session-login.md), approved bằng user `$cook` sau khi được trình plan cụ thể.
- Worktree: `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-fe-auth-session`.
- Branch/base: `feat/fe-auth-session@365ca45a34c609962f05836fb3ecd0b0118258b4`.
- Status: **FE preparation implemented; live gateway BLOCKED.** Đây là Cook verification, chưa phải independent Test/Review.

## Resulting behavior

`/login` là real account entry, `/account` là account summary từ server; demo entry chuyển `/demo/login`, demo signup `/demo/signup`, alias `/signup` chuyển demo signup. Workspace `/student/*`, `/teacher/*`, `/admin/*` vẫn chỉ dùng demo session. Auth thật không gán demo role/courseIds.

Shared HTTP transport giữ public gateway/path/origin/credentials/signal và tách khỏi strict shared-envelope decoder. Auth adapter kiểm riêng DTO/status cho login200/MFA202, factor completion, me/csrf/logout. Session trong bộ nhớ xử lý bootstrap, MFA, logout, revalidate khi tab trở lại, request lỗi thời và safe-read reconciliation khi kết quả POST chưa rõ. Không tự gửi lại password, OTP/recovery hoặc logout.

Live flag mặc định false: real entry báo chưa khả dụng và có demo link, không gọi Auth. Test fixtures chỉ nằm trong test modules/browser intercept; không có runtime fallback đăng nhập giả cho account thật. Source-derived `/csrf` được ghi rõ trong adapter/docs; chưa sửa official contract hoặc backend.

## Preflight and preservation

- `git fetch origin main` exit 0; remote/main/local main cùng `365ca45`. Root tracked/staged diff trống, untracked user artifacts được giữ nguyên.
- Đã đọc Cook và các specialist Git flow/API integration/architecture/forms/UI/security/testing trước sửa source. Không dùng agent phụ.
- Tạo worktree mới từ verified `origin/main`; ghi plan APPROVED và approval trong handoff trước implementation. Copy task input artifacts vào worktree để có handoff. Không switch root branch hoặc nhập staged tree cũ.
- Tái sử dụng đúng ba shared API files từ worktree transport đã review, rồi extract HTTP và verify lại. Worktree cũ vẫn có 18 staged imported files và 5 unstaged slice files, stat `1761 insertions/63 deletions` và `113 insertions/23 deletions` như trước. Root source vẫn không có tracked/staged diff.
- Dùng dependency đã có bằng symlink từng package trong ignored node_modules directory; không cài/thay version npm package, không đổi manifest/lockfile. Chromium đúng revision của Playwright đã cài được qua `npx playwright install chromium` khi thiếu browser.
- Chưa stage/commit/push/merge/PR/deploy; không sửa services/contracts/infrastructure/packages hoặc data.

## Changed files mapped to plan tasks

Các đường dẫn `src/`, `e2e/` và config dưới đây nằm trong `apps/web/` ở worktree này. File mới chưa stage nên `git diff --stat` riêng không bao gồm chúng; đã đối chiếu thêm `git ls-files --others --exclude-standard`.

| Task | Files | Reason |
| --- | --- | --- |
| T1 | Task plan/handoff và bản sao Scout/Brainstorm/decision input | Approval, verified baseline và durable context trong feature worktree |
| T2 | `src/shared/api/httpTransport.ts`, `httpTransport.test.ts`, `apiClient.ts`, `apiClient.test.ts`, `apiError.ts` | Một lớp gửi HTTP, preserve shared error/cancellation regression và decoder strict |
| T3 | `src/features/auth/api/authApi.ts`, `authApi.types.ts`, `authApi.test.ts` | Operation-specific Auth types/decoding, safe errors/reasonCode/Retry-After, typed mutation inputs |
| T3 | `src/features/auth/config/authConfig.ts`, `authConfig.test.ts`, `src/vite-env.d.ts`, `.env.example`, `src/test/authFixtures.ts` | Default-off opt-in, typed Vite config và synthetic test-only fixtures có nguồn |
| T4 | `src/features/auth/model/authSession.ts`, `AuthSessionProvider.tsx`, `authSession.test.ts` | Session lifecycle/generation, cache clear, mutation lock, expiry, reconciliation và visibility/pageshow handlers |
| T5 | `src/features/auth/components/LoginForm.tsx`, `MfaForm.tsx`, `AuthForms.test.tsx` | Field bounds/pending/error/focus, remember, OTP/recovery selection và challenge expiry UX |
| T5 | `src/features/auth/pages/LoginPage.tsx`, `AccountPage.tsx`, `AuthPages.test.tsx`, `src/shared/theme/styles.css` | Real pages/unavailable/account-only states và responsive/zoom controls |
| T6 | `src/features/auth/components/AuthPage.tsx` → `src/features/demo/components/DemoAuthPage.tsx` | Di chuyển đúng demo form, giữ persona/signup semantics |
| T6 | `src/app/App.tsx`, `routes.ts`, `Providers.tsx`, `App.test.tsx`, `src/test/renderApp.tsx` | Real/demo route/provider/query lifetime separation, explicit demo test entry |
| T7 | `e2e/demo.smoke.spec.ts`, `auth.disabled.spec.ts`, `auth.fixture.spec.ts`, `playwright.config.ts`, `playwright.auth.config.ts` | Browser regression, default-off zero Auth network, fixture real UI ở 390/1440px; dedicated ports/output |
| T8 | `apps/web/README.md`, `docs/engineering/frontend-api-map.md`, task Cook report/handoff | Accurate operation/route/config map, command instructions và separate live gates |

## Task status

| Task | Status / evidence |
| --- | --- |
| T1 | DONE — verified current main, dedicated worktree, previous user work preserved |
| T2 | DONE — 28 shared-envelope regression cases + 4 HTTP guard/redirect cases |
| T3 | DONE — 14 Auth adapter/config cases; source-derived csrf limitation documented |
| T4 | DONE — 15 session lifecycle/race/error/expiry/retry cases; provider behavior exercised by page tests |
| T5 | DONE — 4 form interaction + 6 page/boundary tests, browser account/MFA/error focus and rendered review |
| T6 | DONE — demo regression retained, alias/query-family isolation tests, demo zero Auth requests |
| T7 | DONE — 7 default/demo Chromium cases + 3 Auth fixture Chromium cases passed |
| T8 | DONE — typecheck/build/suite, docs, diff/allowlist/storage/build markers inspected |
| T9 / AC16 | BLOCKED — chưa có public gateway, versioned `/csrf` và active account/MFA test handoff. Live remains disabled |

## Commands and actual results

All commands below ran in the feature worktree, not the dirty root or old transport worktree.

| Command | Final observed result |
| --- | --- |
| `npm test --prefix apps/web -- --run src/shared/api` | PASS, initial T2 28 cases; later added four HTTP-specific tests and full suite includes them |
| `npm test --prefix apps/web -- --run src/features/auth/api src/features/auth/config` | PASS, 14 cases |
| `npm test --prefix apps/web -- --run src/features/auth/model` | PASS after session assertions corrected; extended suite has 15 cases |
| `npm test --prefix apps/web -- --run src/features/auth/components` | PASS, 4 cases |
| `npm test --prefix apps/web -- --run src/features/auth/pages src/features/auth/model src/shared/api` | PASS, 53 cases after additional lifecycle/cache tests |
| `npm run typecheck --prefix apps/web` | PASS, exit 0 |
| `npm run build --prefix apps/web` | PASS, 102 modules; no manifest/lockfile change |
| `npm test --prefix apps/web -- --run` | PASS, **122 tests / 11 files** |
| `npm run test:e2e --prefix apps/web -- --workers=1` | PASS, **7 Chromium tests**, default disabled + demo at 390/768/1440px |
| `npm run test:e2e --prefix apps/web -- --config=playwright.auth.config.ts --workers=1` | PASS, **3 Chromium fixture tests**, account/MFA at 390/1440px, reload/logout/keyboard errors and long-data/CSS zoom |
| `git diff --check` | PASS |
| Changed-path allowlist and manifest/lockfile byte comparison | PASS; no BE/contracts/gateway/package changes |
| Source/build scan for sensitive sinks/internal paths and synthetic Auth fixture markers | No production auth storage/log/rawHTML/internal credential path found; synthetic test markers absent in built assets |
| Real gateway smoke | NOT RUN / BLOCKED, cannot substitute intercepted fixtures |

Logs and fingerprints: ignored `.test-data/fe-auth-session/checks/{typecheck.log,build.log,unit.log,cook-checks.json,source-fingerprints.json}`. Browser evidence/screenshots are in `.test-data/fe-auth-session/browser-fixtures/` and `browser-demo/`. Final browser outputs were read directly from tool results. The final App.test change after suite execution only clarifies a demo test description; assertions and behavior are unchanged.

### Failures encountered and corrected

- Initial Vitest failed before running tests because a newly created root node_modules symlink pointed to an absent directory. Replaced only that task-created symlink with a local ignored directory; no user dependency files deleted.
- One adapter test reused a consumed native Response. Mock now creates a fresh Response per request; production decoder was not weakened.
- Two session tests expected an own `account: undefined` property although state correctly omitted account; tests now explicitly assert `state.account` is undefined. No exposure assertion removed.
- Typecheck found unsupported Testing Library `exact` option in new tests; corrected the selectors, typecheck passes.
- Initial Chromium runs failed 3 fixture + 7 demo cases at launch because browser executable was absent. Installed the existing Playwright revision and reran successfully.
- Browser fixture zoom case initially failed: legacy body min-width caused horizontal overflow at 200% CSS zoom on 390px. Added real-Auth-scoped min-width/grid reflow; retained the assertion and final case passes.

## Deviations and implementation decisions

- Added redirect rejection (`redirect: error`) in credentialed HTTP to keep redirects from changing the gateway destination; preserves the plan's origin boundary and has a regression test.
- Cache-family separation and alias/provider behavior are tested in `AuthPages.test.tsx`; no queryClient helper change was needed, so `queryClient.test.ts` was left intact.
- Uses a small subscribable session owner with React context/useSyncExternalStore instead of a reducer; same planned responsibility/state semantics, no library or global store added.
- `.env.example` and HTTP fixtures are FE-only; `/csrf` decoder follows its existing handler with an explicit source-derived comment. No YAML/backend change to disguise a contract gap.
- Real Auth pages have scoped reflow and control font/width rules; existing demo body minimum and workspace visual rules retained.

## Limitations and next verification

- Live account login, actual cookie storage/CSRF/Origin, revocation and MFA through Kong are **unproven**. Auth/Platform must hand off the versioned csrf operation and public environment/account factors. This task did not contact owners or modify BE to unblock them.
- Browser tests intercept HTTP fixtures. Their storage/network/focus assertions verify FE behavior, not backend authorization. Demo real-cookie separation is structural and tested at the FE request boundary; no real gateway cookie was used.
- Screenshots for mobile account and desktop MFA and long-data CSS zoom were rendered and visually inspected. Keyboard/announcements/focus tested; a screen reader and native browser zoom were not exercised. CSS `zoom:2` is the automated layout probe, not a claim of native zoom certification. Formal `$test` should record that coverage accurately.
- No realtime cross-tab sync, refresh token, tenant membership, real workspace, password reset or MFA management UI in scope.
- Formal Test and Review remain separate workflow stages; AC checkboxes in the approved plan are left for those stages. Recommended next action: `$test` this approved plan against this exact feature worktree, with AC16 BLOCKED until live handoff.
