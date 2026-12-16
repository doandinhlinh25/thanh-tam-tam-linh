# Plan: FE transport, Auth adapter, session và đăng nhập tài khoản đã cấp

- Task ID: `2026-12-05-fe-transport-auth-session-login`.
- Status: **APPROVED (by user, 2026-12-05)** — user yêu cầu `$cook` sau khi được trình plan cụ thể; phạm vi FE-only.
- Direction approval: user, 2026-12-05: “xác nhận phương án A, phần này có sửa be không”. Hướng A gồm FE preparation theo contract/fixtures, live là mốc kiểm chứng riêng; **không sửa BE/gateway**.
- Inputs: [Scout](../../reports/2026-12-05/2026-12-05-fe-transport-auth-session-login-scout.md), [Brainstorm](../../reports/2026-12-05/2026-12-05-fe-transport-auth-session-login-brainstorm.md), [handoff](../../handoffs/2026-12-05-fe-transport-auth-session-login.md), [entry decision](../../decisions/0001-auth-and-demo-entry-routes.md).
- Baseline: `main@365ca45a34c609962f05836fb3ecd0b0118258b4`. `git log 365ca45..HEAD --oneline` trống tại Plan; tracked/staged source diff trống. Untracked docs/test-results/assignment giữ nguyên. Remote freshness đã xác minh tại Scout; trước Cook phải kiểm lại.

## 1. Objective and background

Đưa FE từ persona login sang một nền tảng Auth có contract: shared HTTP transport, decoder Auth, session thật, login/MFA, bootstrap, account summary và logout. User đã chọn `/login` cho account thật và `/demo/login` cho demo; đã duyệt phương án A.

BA/Analyze đã hoàn tất trong Brainstorm, không thực hiện lại các lựa chọn đã duyệt. Mốc preparation phải có code FE và kiểm thử có ý nghĩa; mốc live cần browser qua public gateway thật. Nếu dependency live thiếu, báo BLOCKED cho mốc live, không coi fixture pass là Auth thật hoạt động.

## 2. Scope and non-goals

**In scope:**

- `apps/web`: port bounded transport fix đã review, tách lớp gửi HTTP khỏi shared decoder; thêm Auth DTO/runtime decoding, operation-aware errors, session/provider, forms và account page.
- `/login`, `/account`, `/demo/login`, `/demo/signup`, alias `/signup` → `/demo/signup`; workspace hiện hữu vẫn demo. `/` dẫn real entry.
- Password login, rememberPassword qua checkbox “Duy trì đăng nhập”, MFA OTP/recovery completion; reload/revalidate, logout, stale-read guard và safe-read reconciliation khi kết quả POST chưa rõ.
- FE config mặc định chưa bật live; fixtures chỉ ở tests; UI unavailable có link demo. FE README/API map, unit/component/browser fixture checks và smoke handoff.

**Out of scope — không sửa trong plan này:**

- Toàn bộ `services/*`, `packages/*`, `contracts/*`, `infrastructure/*`, Kong/OPA/CORS/cookie server config, MFA server env, DB/migrations/fixtures thật; root package/lockfile và dependency upgrades.
- API signup/activation/reset, MFA enrollment/management, editable profile, nhiều thiết bị/logout-all, refresh-token flow, Tenant/course/workspace dữ liệu thật, chat/upload.
- Tự deploy, bật live trên môi trường dùng chung, gửi thông báo cho owner, commit/push/merge/PR. Contract gap được ghi vào handoff để owner xử lý; không tự vá BE dưới tên task FE.

**Assumptions:** account test được bàn giao đã active; có factor hợp lệ nếu bật MFA. Giá trị secret/account triển khai không ghi trong source, plan hoặc logs. Scope mới nếu cần sửa BE phải có task/plan riêng được duyệt.

## 3. Current-state findings

**Verified ở baseline; citations đầy đủ trong Scout:**

| Area | Hiện trạng / tác động |
| --- | --- |
| Transport | `src/shared/api/apiClient.ts` chỉ hiểu shared envelope, mất business details trên non-2xx và gom abort thành lỗi; origin/path guard và credentials include cần bảo toàn |
| Reusable fix | Worktree `../thanh-tam-tam-linh-fe-api-errors@8aaceec` có ba file shared API sửa cùng tests; review 27/11 APPROVE chỉ slice A. Fix chưa vào main; cùng worktree có staged demo import, không nhập cả tree |
| Auth DTO | `auth-account.v1.yaml` có login 200/202, MFA, `/me`, logout; body `{code,...}` khác shared; HTTP 202 chưa authenticated. `/csrf` có handler nhưng chưa operation OpenAPI |
| Session | Auth dùng HttpOnly tokenAdmin và server record; `/me` chỉ platformRole, không tenant role/courseIds. FE `App.tsx:163` chỉ DemoUser local và logout local |
| Composition | `main.tsx` mount BrowserRouter → Providers → App; Providers sở hữu một QueryClient. Có thể cô lập route families mà không thay backend |
| Demo | `AuthPage.tsx` gồm login/signup/quick-entry demo; App route guards và tests đang mặc định `/login` hoặc `/`. Cần migrate kỳ vọng có chủ đích, giữ assertion business/demo |
| Tooling | FE manifest có typecheck/build/Vitest/Playwright, không lint script; root workspaces không bao phủ FE. Không có auth/form library cần tái dùng |
| Live | Kong chưa map `/api/v1/auth`; sandbox thiếu MFA env, Origin mẫu khác Playwright. Chưa có gateway URL/account live evidence tại SHA này |

Sources: [transport](../../../apps/web/src/shared/api/apiClient.ts), [App](../../../apps/web/src/app/App.tsx), [Providers](../../../apps/web/src/app/Providers.tsx), [Auth contract](../../../contracts/openapi/auth-account.v1.yaml), [FE manifest](../../../apps/web/package.json), review cũ (`2026-11-27-frontend-backend-readiness-review.md`, chưa từng được commit vào repo).

## 4. Proposed design

### HTTP và API boundary

- Thêm `httpTransport.ts`: resolve public gateway URL, kiểm path/origin, forced credentials include, signal, network/abort; trả `Response` cho decoder để giữ status/headers. Có helper nhỏ dùng chung cho JSON/body-read cancellation/safe fallback nếu thực sự cần ở hai decoder.
- Giữ chữ ký `requestApi<T>` và strict shared envelope. Tái áp dụng error precedence/cancellation/status matrix từ bounded diff cũ; kiểm lại sau extraction, không coi review cũ chứng nhận code refactor mới.
- `authApi.ts` có `login`, `completeMfaLogin`, `getMe`, `getCsrf`, `logout`. Validate status + body từng operation; failure giữ status/optional reasonCode, không phát minh fieldErrors hoặc reasonCode từ message. Shared decoder không tự nhận Auth.
- Auth HTTP 200 success, login 202 challenge và error payload phải có hình dạng hợp lệ; body non-JSON/malformed không tạo phiên giả. Không auto-retry hoặc auto-logout trong HTTP layer.
- Public routes tập trung dưới `/api/v1/auth`; `/csrf` preparation ghi rõ source-derived, live chờ owner xác nhận versioned contract. Không dùng `/internal` hoặc host Auth trực tiếp làm workaround.

### Session và concurrency

- Session model/provider nhận adapter và cấu hình qua boundary có thể inject trong tests; production dùng adapter network, không có mock fallback. Account/CSRF/challenge chỉ ở bộ nhớ, không duplicate account vào query cache.
- State phân biệt unavailable, bootstrap/revalidate, anonymous, login pending, MFA pending/editing, authenticated, logout pending và recoverable error/reconciliation. Provider chỉ mount trên real route subtree.
- Bootstrap `/me` rồi `/csrf`; chỉ commit account + CSRF sau khi cả hai hợp lệ và generation vẫn hiện hành. Session-read 401 phải có Auth failure hợp lệ; lỗi đọc khác giữ màn chưa xác minh, không tự logout.
- Login 200 hoặc MFA 200 cần `/me` xác minh identity, không lấy account từ email nhập. Lấy CSRF hợp lệ từ success response, đọc lại `/csrf` khi bootstrap/reconcile; protected mutation chỉ khi snapshot sẵn sàng. 202 chỉ giữ challenge, clear password.
- Khi POST mất phản hồi: không tự resend password/OTP/recovery/logout; safe reads để reconcile. Account khác expected sau login thì báo session changed, không claim login đúng account. Logout không rõ kết quả phải che account, giữ trạng thái chưa xác nhận và cho explicit recovery.
- Chặn mutation trùng tại action boundary, không chỉ disabled button. Read có AbortController và generation check; đổi principal/logout/unmount hủy và bỏ kết quả cũ. Không giả client abort rollback cookie/server mutation.
- Visibility/pageshow revalidate trước khi cho xem account/thao tác trở lại; không polling hoặc realtime cross-tab protocol. Cookie đổi giữa các request vẫn do server enforce; FE không thể chứng minh snapshot atomic của nhiều request.

### Route, demo và query state

- `/login` và `/account` nằm dưới AuthSessionProvider. `/` redirect `/login`; authenticated login redirect `/account`.
- Chuyển form demo hiện có thành `DemoAuthPage`, dùng ở `/demo/login`, `/demo/signup`. `/signup` redirect demo signup; live form không có signup/reset action chưa tích hợp.
- Giữ workspace URLs và thân `AdminWorkspace` hiện hữu; chỉ sửa route composition/demo guard. Không refactor admin workspace hoặc các page học tập ngoài điều hướng cần thiết.
- QueryClient lifetime được cô lập theo family real/demo tại Providers; chuyển family dispose/cancel/clear client cũ và remount boundary cần thiết. Demo state chỉ sống trong demo family; real session không chứa DemoUser. Login/account cùng real family để không tự mất session khi chuyển giữa hai route.
- Demo entry/role routes không mount Auth provider hoặc gọi Auth. Chuyển demo không gọi logout server; quay lại real phải bootstrap. Clear/cancel query theo principal/lifecycle trước khi cho account khác sử dụng.

### Forms, account và config

- LoginForm email tối đa 254, password 1–128, không trim password, checkbox remember mặc định false; native semantics, autocomplete, aria errors/pending và focus.
- MfaForm chọn đúng một OTP/recovery, OTP dạng chuỗi giữ số 0 đầu, timeout từ expiresIn chỉ hỗ trợ UX; server là nguồn kiểm hiệu lực. Không hiển thị số lần thử/loại thất bại mà contract không phân biệt.
- AccountPage chỉ fullName/email/MFA status và logout; render text, không external avatar hoặc role/course fixture. Reuse CSS/layout hiện có; không redesign hệ thống visual.
- `VITE_REAL_AUTH_ENABLED` là opt-in FE đề xuất, mặc định false; dùng base URL hiện có `VITE_PUBLIC_API_BASE_URL` chỉ cho public gateway. Thêm `.env.example` FE không secret và typed config. Flag không phải authorization; chỉ điều khiển activation của UI/network.
- Khi disabled, không request/Auth bootstrap; copy người dùng chỉ báo chưa khả dụng và có demo link, không đưa chi tiết gateway/env vào sản phẩm. Tests inject cấu hình/adapter hoặc intercept network trong test runner, không thêm runtime fixture mode.

## 5. Files and components affected

Đường dẫn bắt đầu `src/` hoặc `e2e/` dưới đây tương đối với **`apps/web/`**; new files là dự kiến, chưa tồn tại tại Plan.

| Path | Change | Task |
| --- | --- | --- |
| `src/shared/api/httpTransport.ts`, `httpTransport.test.ts` (new) | HTTP boundary và meaningful guard/network/cancel tests | T2 |
| `src/shared/api/apiClient.ts`, `apiClient.test.ts`, `apiError.ts` | Shared wrapper strict, port reviewed fix, giữ compatibility | T2 |
| `src/features/auth/api/authApi.ts`, `authApi.types.ts`, `authApi.test.ts` (new) | Typed requests/results, runtime decoders, Auth errors/status/headers | T3 |
| `src/features/auth/config/authConfig.ts`, `authConfig.test.ts` (new), `src/vite-env.d.ts`, `.env.example` (new) | Default-disabled live config, public gateway settings, testable validation | T3 |
| `src/features/auth/model/authSession.ts`, `AuthSessionProvider.tsx`, `authSession.test.ts` (new) | State/actions, reconciliation, lifecycle/generation and React context | T4 |
| `src/features/auth/components/LoginForm.tsx`, `MfaForm.tsx`, `AuthForms.test.tsx` (new) | Fields, validation/pending/error/focus và interaction tests | T5 |
| `src/features/auth/pages/LoginPage.tsx`, `AccountPage.tsx`, `AuthPages.test.tsx` (new) | Composition real flow, unavailable/account states | T5 |
| `src/features/auth/components/AuthPage.tsx` → `src/features/demo/components/DemoAuthPage.tsx` | Move/rename demo component, giữ persona/signup semantics | T6 |
| `src/app/App.tsx`, `routes.ts`, `Providers.tsx`, `App.test.tsx` | Real/demo route families, provider lifetime, cache separation, route tests | T6 |
| `src/shared/query/queryClient.test.ts` | Extend assertions nếu boundary helper thay đổi; không tạo helper chỉ để test | T6 |
| `src/test/renderApp.tsx`, `src/test/authFixtures.ts` (new) | Explicit demo/real entry và test-only DTO fixtures/DI | T3–T6 |
| `src/shared/theme/styles.css` | Chỉ styles cho login/MFA/account/error states; giữ demo visual | T5 |
| `e2e/demo.smoke.spec.ts`, `e2e/auth.disabled.spec.ts` (new), `playwright.config.ts` | Demo entry migration và default-disabled browser check | T7 |
| `e2e/auth.fixture.spec.ts`, `playwright.auth.config.ts` (new) | Browser fixtures với real UI enabled ở server test riêng | T7 |
| `apps/web/README.md`, `docs/engineering/frontend-api-map.md` | Mapping hiện hành, commands mới/config, fixture vs live, owner gates | T8 |
| `docs/handoffs/2026-12-05-fe-transport-auth-session-login.md`, task Cook/Test/Review reports | Trạng thái task, commands/evidence/limitations | T1, T8, verification stages |

Không sửa manifest/lockfile/dependencies. Không sửa root AGENTS hoặc discovery lịch sử chỉ để thay mô tả baseline. Không đổi official backend OpenAPI; gap được ghi trong docs FE/handoff.

## 6. Ordered implementation tasks

Mỗi task có cùng owner FE/Codex khi Cook được duyệt; hiện chưa giao agent phụ. Các task được thực hiện tuần tự để dễ review, dù phần pure UI và pure adapter có thể phát triển độc lập khi contracts đã cố định. `App/routes/Providers`, styles và test fixtures là shared files; không sửa song song. Không tạo coordination record khi chỉ một owner.

| ID | Task | Files | Verify with | Expected | Depends on |
| --- | --- | --- | --- | --- | --- |
| T1 | Preflight nhánh/worktree từ main được verify lại, đọc approved artifacts và specialist skills, ghi baseline; inspect old transport diff read-only | Handoff; Git metadata khi Cook được phép | Git status/branch/log/worktree/remote checks, compare bounded three-file diff và staged tree cũ | Nhánh riêng đúng baseline, source cũ/user work nguyên; chưa import staged demo tree. Nếu remote không verify được thì hold Cook theo branch policy | Approved plan |
| T2 | Port fixes và extract HTTP boundary; preserve shared public API và tests có ý nghĩa | Shared API files | `npm test --prefix apps/web -- --run src/shared/api` + FE typecheck | Structured non-2xx, abort fetch/body, path/origin/credentials/signal, malformed fallback pass; Auth envelope vẫn bị shared reject | T1 |
| T3 | Config default-disabled và Auth DTO/adapter tests/fixtures | Auth api/config, vite-env, `.env.example`, test-only fixtures | `npm test --prefix apps/web -- --run src/features/auth/api src/features/auth/config` + typecheck | 200/202/401/403/429/5xx mapping; reasonCode/Retry-After; invalid DTO không tạo success; disabled config không activation | T2 |
| T4 | Session model/provider + deterministic concurrency/reconciliation tests | Auth model files | `npm test --prefix apps/web -- --run src/features/auth/model` | Bootstrap/identity/CSRF, MFA/logout, no auto replay, stale generation, visibility/pageshow và errors được assert qua state/network outcomes | T3 |
| T5 | Login/MFA/account states và accessibility, dùng existing styles | Auth components/pages, scoped CSS | `npm test --prefix apps/web -- --run src/features/auth/components src/features/auth/pages` + typecheck | Form invalid/pending/server errors, email retained, factor/password lifecycle, focus và account summary đúng | T4 |
| T6 | Compose routes/providers, move demo entry, migrate demo helpers/tests và prove isolation | App/Providers/routes, DemoAuthPage, query/test helpers | `npm test --prefix apps/web -- --run` + typecheck | Real `/login`/`/account`, demo `/demo/*`, alias và guards đúng; demo không gọi Auth; cached principal cũ không hiện | T5 |
| T7 | Browser fixture/default-disabled/demo regressions, rendered responsive/keyboard review | E2E specs/configs | Commands section 8; inspect screenshots/focus/network | Critical journeys chạy qua real UI với fixture có nhãn; demo giữ hành vi; disabled zero Auth requests; không trình bày như live E2E | T6 |
| T8 | FE docs/API map và handoff smoke/dependency; inspect build/diff/sensitive outputs | README/API map/handoff/reports | Typecheck, build, relevant suite đã nêu, `git diff --check`, file allowlist/manual secret review | FE preparation có evidence và exact limits; BE/config/gateway không bị sửa; live AC16 BLOCKED nếu thiếu bàn giao | T7 |
| T9 | Khi có public environment bàn giao: execute live browser smoke và record evidence; không sửa BE | Chỉ task test/handoff artifacts | Manual live flow AC16 qua gateway, không intercept | Login/MFA/reload/logout và Origin/CSRF thật được xác minh; nếu chưa có environment/account thì record BLOCKED, giữ live disabled | T8 + live prerequisites |

T9 không phải điều kiện để viết/kiểm FE preparation; là điều kiện để công nhận mốc live. Chưa có authorization deploy hoặc activate môi trường dùng chung trong T9. Nếu cần mở rộng file/scope ngoài bảng trên để sửa BE, dừng phần phụ thuộc và quay lại owner/user; không lén thêm task BE.

## 7. Dependencies and prerequisites

### Trước Cook

- Plan **APPROVED** bởi user; direction A đã duyệt không tự thay cho approval bản plan này.
- Theo [frontend-git-flow](../../../.agents/skills/frontend-git-flow/SKILL.md), verify remote/main lại và tạo/reuse worktree sạch phù hợp. Root có untracked user work nên ưu tiên worktree riêng từ main; không stash/reset/clean hay switch root mang file sang nhánh.
- Dependency đã cài theo FE lockfile hoặc môi trường cho phép cài đúng lockfile khi Cook; không nâng version. Chromium cần sẵn cho browser checks; thiếu thì ghi BLOCKED.
- Skill cần mở và áp dụng tại Cook/Test: [frontend-api-integration](../../../.agents/skills/frontend-api-integration/SKILL.md) (T2–T4), [frontend-architecture](../../../.agents/skills/frontend-architecture/SKILL.md) (T4/T6), [frontend-forms](../../../.agents/skills/frontend-forms/SKILL.md) và [frontend-ui-engineering](../../../.agents/skills/frontend-ui-engineering/SKILL.md) (T5/T7), [frontend-security](../../../.agents/skills/frontend-security/SKILL.md) (T2–T9), [frontend-testing](../../../.agents/skills/frontend-testing/SKILL.md) (checks). Đã đọc constraints ở planning; Cook/Test cần mở đúng file tại thời điểm thực thi.

### Trước live smoke / activation — bàn giao, không phải BE changes trong task FE

| Owner | Prerequisite | Hiện trạng tại Plan |
| --- | --- | --- |
| Auth | Versioned `/csrf`, DTO/error/security agreement cho five operations | `/csrf` có handler nhưng thiếu operation YAML |
| Platform/Auth | Public gateway URL/path, Origin/CORS/preflight/cookie/CSRF, topology tương thích SameSite, Retry-After nếu cross-origin | Chưa có evidence gateway Auth; không dùng direct-service URL thay thế |
| Platform/Auth | MFA startup env đúng và Mongo replica set; không bàn giao secret qua Git | Stock sandbox compose chưa truyền MFA vars; chưa boot/test mới |
| Auth/QA | Account active thường/MFA và factor test, dữ liệu cô lập; quyền kiểm revoke/CSRF trên môi trường test | Chưa xác minh account được cấp ở environment đích |
| Product/owner vận hành | Môi trường và thời điểm bật live được phép | User chưa authorize deploy/activation; flag mặc định false |

## 8. Testing and verification strategy

Commands từ manifest FE đã kiểm: `npm run typecheck --prefix apps/web`, `npm run build --prefix apps/web`, `npm test --prefix apps/web -- --run`, `npm run test:e2e --prefix apps/web`. Không có lint script, không chạy root Node suite để chứng nhận FE.

T7 dự kiến giữ config mặc định ở port 4173 và fixture config riêng ở 4174, `reuseExistingServer: false` cho fixture server để không nhận nhầm app flag off. `playwright.config.ts` testIgnore auth.fixture spec; `playwright.auth.config.ts` chỉ match auth.fixture spec và truyền flag true vào webServer test. Không có fixture env được ship làm production mock mode.

- Default/demo browser sau T7: `npm run test:e2e --prefix apps/web -- --workers=1`.
- Auth fixture browser **chỉ có sau khi T7 tạo config/spec**: `npm run test:e2e --prefix apps/web -- --config=playwright.auth.config.ts --workers=1`.
- Playwright startup/build output đặt trong ignored output directory hoặc worktree task; không overwrite `apps/web/test-results` user work ở checkout gốc. Không bắt hoặc thay đổi server của user nếu port đang bị dùng; chọn cổng test khác và ghi evidence.

| Acceptance criterion | Check | Level |
| --- | --- | --- |
| AC1 route split | App route tests cho real/demo/legacy alias/guards + Chromium navigation | Component/browser fixtures |
| AC2 shared transport | Preserve error/status/cancellation matrix ở apiClient tests, HTTP guard/signal/credentials tests | Unit |
| AC3 explicit Auth decoding | Auth fixtures 200/202/failure/malformed/unexpected status; shared reject Auth; missing required field không commit | Unit |
| AC4 login validation/submit | Native/email/password bounds, exact DTO + remember false/true, rapid submit only one POST | Component/adapter |
| AC5 MFA | 202 chưa account, OTP string/paste, exactly one factor, controlled expiry/error/restart, password cleared | Component/unit/browser fixtures |
| AC6 bootstrap | GET me/csrf sequencing, valid/401/mixed-success, reload fixture route, ready chỉ khi đủ state | Session integration/browser fixtures |
| AC7 errors | Context-specific 401 và 403/429/5xx/network/malformed; Retry-After valid/missing/malformed, no invented countdown | Unit/component |
| AC8 uncertain POST | Deferred fetch/body failure, me identity same/different/401/error; no second POST/factor replay | Session integration |
| AC9 logout | Exact CSRF header, pending masks account; success clears; 403/500/network no fake success; explicit recover/retry | Session/component/browser fixtures |
| AC10 races/lifecycle | Controlled promises after logout/unmount/user change; visibility/pageshow; query cancellation and no state resurrection | Session/App integration |
| AC11 demo isolation | Demo entry/workspace zero Auth requests; real account không có DemoUser/courseIds; return real rebootstrap; preserve demo interactions | App + browser regression |
| AC12 sensitive values/paths | Source/diff/build inspection, no persistent secret storage/URL/logs, test fixtures excluded, public routes only | Manual/security assertions |
| AC13 responsive/accessibility | Form labels/errors/focus in component tests; Chromium 390/1440px, zoom200%, long values, keyboard; manual screen reader khi có | Component/browser/manual |
| AC14 default-disabled | No bootstrap/request when disabled, copy generic + demo link; no runtime mock fallback | Unit/route/browser |
| AC15 FE verification/preservation | Typecheck/build/Vitest/configured browser suites, `git diff --check`, changed path allowlist and old worktree diff unchanged | Build/Git/manual |
| AC16 actual gateway | Login200, MFA202→200, reload restore, logout/revocation, missing/wrong Origin/CSRF denied qua public gateway trên test accounts; no route interception | Live browser + approved test-environment checks |

### Bằng chứng và giới hạn

- Dùng controlled promises/fake clock cho race/expiry thay sleep hoặc tests mirror reducer internals. Không xóa/nới assertions demo để suite xanh; đổi entry URL có chủ đích và giữ nội dung hành vi.
- HTTP fixtures phải lấy shape từ Auth contract hoặc source-derived `/csrf`; nguồn và hạn chế ghi trong helper/doc. Token/credential là synthetic test values, không dùng account triển khai thật.
- AC16 cần ghi SHA FE/BE/environment và outcomes đã khử secrets; không capture password/OTP/cookie/CSRF trong trace/log/report. Trace cho thao tác real credentials tắt hoặc thu theo policy của test environment; fixture trace không chứng minh security server.
- TypeScript read-only tại Scout đã pass; Plan không chạy typecheck/build/tests mới và không claim implementation pass. Nếu thiếu browser hoặc screen reader, ghi giới hạn chính xác, không gộp thành PASS.

## 9. Risks and mitigations

- **Mất fix hoặc nhập nhầm staged tree cũ:** read old bounded diff, port ba API files theo current baseline, preserve compatibility matrix sau HTTP extraction; không merge cả branch cũ.
- **Lẫn danh tính thật/demo hoặc role:** types và route/provider/query lifetimes tách biệt; không thêm converter AuthAccount→DemoUser, không có fixture role/courseIds trong account summary.
- **Cookie/CSRF race:** không commit partial bootstrap hoặc tin account từ form; operation-aware errors, revalidate và server checks. Không claim multi-request snapshot atomic hoặc client abort thu hồi server state.
- **Mất response POST dẫn duplicate/factor replay:** action lock, không retry mutation tự động, safe-read reconcile; explicit retry mới nếu đã biết trạng thái.
- **Login primary mới làm demo regression:** migrate all test links/default entries, không refactor workspace thân ngoài scope; default-disabled real entry có demo link rõ.
- **Flag bật sớm hoặc mock masquerading live:** default false, test injection/Playwright intercept chỉ trong test; readiness docs và AC16 gate. Client flag không thay authorization.
- **Thiếu contract/edge được giải quyết nhầm bằng sửa BE:** file allowlist không có services/contracts/infrastructure; handoff owner; mốc live BLOCKED cho đến khi bàn giao.
- **Bảo trì/UI footprint:** không thêm package, framework auth/state/form hoặc telemetry. Không log request body; errors user-safe. Không polling/global prefetch; session data có một owner.

## 10. Acceptance criteria

Giữ ID từ Brainstorm để Test/Review trace được. Các checkbox chưa được xác minh và không biểu thị completed implementation.

- [ ] AC1: real/demo routes và alias/guards đúng design, quick-entry chỉ demo.
- [ ] AC2: shared transport bảo toàn business errors, cancellation, safe fallback và gateway guards/credentials/signal.
- [ ] AC3: Auth decoder theo operation/status, shared vẫn strict, malformed không thành success.
- [ ] AC4: login validation/DTO/remember đúng, một pending POST.
- [ ] AC5: MFA completion đúng semantics 202, OTP/recovery/expiry/recovery UX, không bypass.
- [ ] AC6: bootstrap/reload chỉ ready khi account + CSRF hợp lệ, session-read401 khác errors còn lại.
- [ ] AC7: errors theo context và Retry-After đúng, không fake field/code/countdown/logout.
- [ ] AC8: uncertain POST reconcile bằng read, không auto replay factor/mutation.
- [ ] AC9: logout CSRF, clear/invalidation/recovery đúng, không fake success.
- [ ] AC10: stale reads/lifecycle/query race không phục hồi state cũ, focus/pageshow revalidate.
- [ ] AC11: real/demo state/cache/API cách ly, demo regression được bảo toàn.
- [ ] AC12: secret/storage/URL/log/public-route boundary đúng; no production fixture fallback.
- [ ] AC13: keyboard, announcements/focus và responsive/zoom/text dài có evidence; untested combinations được ghi.
- [ ] AC14: disabled default không network, vẫn demo; test fixture wiring không thành runtime mode.
- [ ] AC15: FE checks và preservation/diff scope đạt hoặc giới hạn được báo đúng, không claim thiếu evidence là pass.
- [ ] AC16: live gateway smoke thật đạt; nếu dependencies thiếu thì **BLOCKED**, chưa công nhận live hoặc tự bật flag.

## 11. Rollback or recovery

- Trước commit/deploy, giữ diff trên worktree feature riêng; nếu regression thì sửa/revert đúng file thuộc task sau khi kiểm user edits. Không `git reset --hard`, `git clean`, stash ngầm hoặc xóa old worktrees.
- FE flag mặc định false cho preparation; lỗi live đưa UI về unavailable thông qua quy trình triển khai được owner cho phép. Không tự deploy/đổi config môi trường trong task.
- Vô hiệu UI hoặc hủy request không thu hồi cookie/server session; nếu cần logout phải dùng operation được xác thực và kết quả server, không xóa cookie HttpOnly bằng JS hoặc can thiệp DB.
- Nếu public DTO/contract thay đổi, cập nhật adapter + fixture nguồn và affected AC; thay đổi semantics lớn quay lại BA/Analyze. Không làm permissive decoder để che backend mismatch.
- Không migration/schema/BE rollback trong scope. Server/key/account changes do Auth/Platform xử lý bằng quy trình riêng.

## 12. Completion checklist

- [x] Scout và BA/Analyze có nguồn; user duyệt direction A và entry routes.
- [x] Plan 12 sections, exact scope/files/tasks/prerequisites, AC1–AC16/check mapping đã ghi.
- [x] User duyệt plan bằng yêu cầu `$cook`, 2026-12-05; approval ghi trong handoff.
- [x] Cook T1–T8 xong trên `feat/fe-auth-session@365ca45`; T9/live BLOCKED, xem Cook handoff/report.
- [ ] Independent Test ghi từng AC, exact commands và FE preparation/live status riêng.
- [ ] Review có decision và scope/diff evidence; không auto commit/push/merge.
- [ ] README/API map/config example FE và handoff cập nhật, không secret/user work bị đụng.
- [ ] T9/AC16 đạt khi có environment; trước đó ghi BLOCKED và giữ live chưa bật.

Next action sau duyệt plan: `$cook` plan này. Việc ghi plan không triển khai code và không authorize BE/gateway changes.
