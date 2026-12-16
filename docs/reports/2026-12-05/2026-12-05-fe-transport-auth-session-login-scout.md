# Scout: transport FE, adapter Auth, session và đăng nhập

## 1. Yêu cầu và phạm vi

> $scout transport FE, adapter Auth, session và form đăng nhập cho tài khoản đã cấp.

- **Verified — yêu cầu:** khảo sát nền tảng đăng nhập bằng tài khoản đã được cấp, từ transport đến Auth adapter, khôi phục phiên và logout. Lượt này chỉ Scout; chưa duyệt thiết kế hoặc triển khai Auth.
- **Assumption — ranh giới đề xuất:** tính cả bước MFA bắt buộc nếu tài khoản đã bật MFA; không mở rộng sang tự đăng ký, kích hoạt/reset mật khẩu, quản lý MFA/profile/session nhiều thiết bị hoặc nối dữ liệu học tập thật.
- **Verified — quy trình:** đã đọc root `AGENTS.md`, skill `scout`, phần Scout của `frontend-feature-workflow`, preflight của `frontend-git-flow`, discovery, skill index và workflow guide. `rg --files -g AGENTS.md` chỉ tìm thấy hướng dẫn ở root. Giữ khảo sát Git read-only; chưa tạo nhánh hoặc fetch. [Workflow](../../workflow/README.md), [Scout](../../../.agents/skills/scout/SKILL.md), [FE workflow](../../../.agents/skills/frontend-feature-workflow/SKILL.md).

## 2. Tổng quan dự án liên quan

- **Verified:** `apps/web` hiện là ứng dụng React 19, TypeScript, Vite, React Router và TanStack Query; có Vitest/Testing Library và Playwright. Root workspaces vẫn chỉ bao gồm `packages/*`, `services/*`; root `dev` chuyển tiếp sang web. [FE manifest](../../../apps/web/package.json), [root manifest](../../../package.json).
- **Verified:** giao diện đăng nhập/đăng ký và các workspace hiện dùng persona, dữ liệu demo và state trong bộ nhớ. Auth thật nằm trong `auth-service` Express/Mongoose, không phải skeleton `identity-service`. AuthPage (`apps/web/src/features/auth/components/AuthPage.tsx`, đã xóa ở `204d99c`), [App](../../../apps/web/src/app/App.tsx), [Auth README](../../../services/auth-service/README.md).
- **Verified:** mô tả `apps/web` trống trong root guidance/discovery/skill index và nhận định “chỉ có common OpenAPI” trong FE API map đã cũ. `common.yaml` vẫn không có paths, nhưng `auth-account.v1.yaml` đã có các operation Auth. Không dùng tài liệu cũ để kết luận chưa có frontend hoặc chưa có Auth. [Discovery lịch sử](../../engineering/frontend-skill-discovery.md), [API map](../../engineering/frontend-api-map.md), [Auth contract](../../../contracts/openapi/auth-account.v1.yaml).
- **Verified:** đã tái sử dụng Scout BE cùng ngày và đối chiếu trực tiếp phần Auth/FE/gateway tại cùng HEAD; không dùng báo cáo lịch sử làm bằng chứng chạy live. Scout BE (`2026-12-05-backend-readiness-for-frontend-scout.md`, chưa từng được commit vào repo).

## 3. Git state và base commit

**Verified bằng lệnh tại checkout gốc:**

| Mục | Kết quả |
| --- | --- |
| Ngày khảo sát | `date -I` → `2026-12-05` |
| Branch / HEAD | `main`, `365ca45a34c609962f05836fb3ecd0b0118258b4` |
| Remote | `origin = git@github.com:doandinhlinh25/thanh-tam-tam-linh.git` |
| Freshness | `git ls-remote origin refs/heads/main` exit 0, cùng SHA với HEAD và cached `origin/main`; remote truy cập được tại thời điểm khảo sát |
| Tracked / staged | `git diff --quiet` và `git diff --cached --quiet` exit 0 trước khi viết báo cáo |
| Recent history | `git log -10 --oneline` bắt đầu bằng merge PR #23; có PR #24, #22, #21 và tích hợp Chat/Retrieval |

**Verified — user work có sẵn:** `git status --porcelain=v1 -uall` có `apps/web/test-results/` (last-run, error-context, trace), các handoff readiness 27/11 và 05/12, `frontend-current-state.md`, hai plan 16/11, plan readiness 27/11, report frontend branch 20/11, các report transport/readiness 27/11, Scout BE 30/11 và 05/12, cùng bốn file trong `thanh_assignment/`. Không sửa các file này.

**Verified — worktrees qua `git branch -vv`, `git worktree list`:**

| Worktree / branch | HEAD và tình trạng liên quan |
| --- | --- |
| Checkout gốc / `main` | `365ca45`; chỉ untracked nêu trên |
| `../thanh-tam-tam-linh-fe-api-errors` / `fix/frontend-api-errors` | `8aaceec`; có 18 staged files nhập demo PR #15, 5 unstaged files của slice transport và docs untracked |
| `../thanh-tam-tam-linh-bt3` / `bt3/23001935-vt004-bulk-enrollment-import` | `72be7ac`; ngoài phạm vi, không thay đổi |
| `/tmp/thanh-fe-demo-chat-ux` / `thanh/fe-demo-chat-ux` | `b32b2ea`; Git đánh dấu prunable, chưa dùng làm nguồn sửa |
| `/tmp/thanh-frontend-upload-u1-u7` / `feat/frontend-upload-handoff` | `8aaceec`; Git đánh dấu prunable, chưa dùng làm nguồn sửa |

- **Verified:** Scout cũ ngày 27/11 dựa trên `8aaceec` và FE branch riêng. `git log 8aaceec..365ca45 -- apps/web` hiện có `3d9ace6`, `437a550`, `f30b19f`, `342e6f7`; cần dùng main hiện tại làm baseline cho slice mới.
- **Verified:** `docs/handoffs/frontend-current-state.md` còn ghi checkout gốc ở `thanh/init-fe` và worktree `/tmp` đang hoạt động; Git hiện tại không khớp phần đó. Giữ file nguyên trạng, ưu tiên kết quả Git của lượt này.
- **Recommendation:** trước Cook, xác minh lại remote và chuẩn bị nhánh/worktree từ main hiện hành theo `frontend-git-flow`. Không nhập toàn bộ staged tree cũ chỉ để lấy fix transport.

## 4. File và module liên quan

**Verified — các đường dẫn dưới đây đã được đọc/đối chiếu:**

| File | Vai trò / bằng chứng chính |
| --- | --- |
| `apps/web/src/shared/api/apiClient.ts:16,37` | Decoder shared envelope; path/origin guard, base URL và credentialed fetch |
| `apps/web/src/shared/api/apiError.ts:1` | Error kind hiện có: network/http/api/invalid-response |
| `apps/web/src/shared/api/apiClient.test.ts:7` | Test transport hiện trên main; chưa có ma trận business non-2xx hoặc abort |
| `apps/web/src/features/auth/components/AuthPage.tsx:13,31,116` | Form demo, submit timer, validation native, quick entry và signup demo |
| `apps/web/src/app/App.tsx:163` | Demo session, route guards và logout local |
| `apps/web/src/app/Providers.tsx`, `src/shared/query/queryClient.ts` | QueryClient provider; retry mặc định tắt, key có user/tenant/course |
| `apps/web/src/app/routes.ts` | Routes login/signup và workspace theo `DemoRole` |
| `apps/web/vite.config.ts`, `tsconfig.json`, `playwright.config.ts` | Kiểm tra FE; chưa có dev API proxy trong Vite config |
| `services/auth-service/app.ts:20,48` | CORS, no-store và mount `/api/v1/auth` |
| `services/auth-service/routes/admin/account.route.ts:14` | Origin, rate limits, preauth login/MFA, session routes và CSRF |
| `services/auth-service/controllers/admin/account.controller.ts:18,42,52,64` | Login, logout, `/me`, `/csrf` |
| `services/auth-service/controllers/admin/account-security.controller.ts:30,89` | Logout guard và hoàn tất MFA, ghi cookie sau transaction |
| `services/auth-service/services/{auth,session,mfa,profile}.service.ts` | Identity/session enforcement, challenge, expiry, revocation và DTO hồ sơ |
| `services/auth-service/validates/admin/account.validate.ts:7,23` | Validation login: email và password, rememberPassword |
| `services/auth-service/dto/request/auth-features.request.ts:5,38` | Validation strict cho MFA: challengeToken và đúng một factor |
| `services/auth-service/helpers/error.helper.ts:20` | Failure `{code,message,reasonCode?}`, không shared fieldErrors |
| `contracts/openapi/auth-account.v1.yaml` | Login 200/202, MFA, `/me`, logout và schema/error Auth; thiếu operation `/csrf` |
| `infrastructure/gateway/kong/kong.yml`, `opa/policies/authz.rego` | Gateway chưa có Auth mới; protected policy deny mặc định |
| `infrastructure/sandbox/compose.yaml:124` | Auth sandbox, Origin mẫu và cấu hình chưa truyền MFA vars |
| `test/auth-features.integration.ts`, `services/auth-service/test/security.integration.test.ts` | Regression backend về session, MFA, Origin/CSRF; không phải browser gateway E2E |

## 5. Hiện trạng và conventions cần theo

### 5.1. Transport và bản sửa đã review

- **Verified:** `requestApi<T>` hiện chỉ chấp nhận `{successful,data,error}`. `credentials: include` được ép tại fetch; path phải tương đối và giữ origin của gateway. Base lấy từ option, `VITE_PUBLIC_API_BASE_URL`, hoặc `window.location.origin`. Generic `T` không validate payload nghiệp vụ. [Source](../../../apps/web/src/shared/api/apiClient.ts).
- **Verified:** ở main, dòng 61 xử lý generic HTTP trước business failure ở dòng 62 nên mất `errorCode/message/fieldErrors` của failure envelope trên non-2xx. Fetch abort bị gom thành network; abort khi đọc body bị gom thành invalid-response. [Source](../../../apps/web/src/shared/api/apiClient.ts), [tests main](../../../apps/web/src/shared/api/apiClient.test.ts).
- **Verified:** worktree `../thanh-tam-tam-linh-fe-api-errors` có fix đúng ba file shared API: bảo toàn business failures, kind `aborted`, safe HTTP fallback và test ma trận status/cancellation. Đã đọc source và `git diff 365ca45 -- apps/web/src/shared/api/...` trực tiếp tại worktree đó. Fix còn là diff chưa commit, chưa có trên main. Review lịch sử (`2026-11-27-frontend-backend-readiness-review.md`, chưa từng được commit vào repo).
- **Verified:** review 27/11 ghi **APPROVE chỉ slice A**, historical 77 Vitest, typecheck/build và 6 Chromium demo E2E pass. Đây không phải kết quả chạy lại của Scout hiện tại. Plan cũ chỉ duyệt A; B–F vẫn chưa duyệt. Plan (`frontend-backend-readiness.md`, chưa từng được commit vào repo).
- **Verified:** cả main và fix cũ vẫn từ chối envelope Auth; fix transport không tự tạo adapter Auth. `rg` trên `apps/web/src` chỉ thấy `requestApi` trong implementation và tests, chưa có caller nghiệp vụ.
- **Recommendation để BA/Analyze đánh giá:** giữ shared decoder strict; tách cơ chế gửi HTTP dùng chung khỏi decoder theo dịch vụ hoặc có decoder được chỉ định rõ. Auth adapter cần giữ HTTP status/headers và validate từng DTO, đặc biệt 200 đối với 202; không union tự đoán mọi envelope.

### 5.2. Auth contract dùng cho tài khoản đã cấp

**Verified — paths tương đối với `/api/v1/auth`; `/admin/account` là alias backend, chưa phải bằng chứng route gateway.** [Mount](../../../services/auth-service/app.ts), [router](../../../services/auth-service/routes/admin/account.route.ts), [contract](../../../contracts/openapi/auth-account.v1.yaml).

| Operation | Input | Output và điều kiện |
| --- | --- | --- |
| `POST /login` | `{email,password,rememberPassword?: boolean}` | 200 `{code:"success",message,csrfToken}` + cookie; hoặc 202 `{code:"success",data:{mfaRequired:true,challengeToken,expiresIn:300}}`, chưa cấp cookie/CSRF mới |
| `POST /login/2fa` | `{challengeToken,otp}` **hoặc** `{challengeToken,recoveryCode}` | 200 như login hoàn tất; không nhận email, role hoặc rememberPassword ở bước này |
| `GET /me` | Cookie session | 200 `{code:"success",message?,account}`; account có `id,email,fullName,platformRole,isSuperAdmin,mfaEnabled`, optional phone/description/avatar |
| `GET /csrf` | Cookie session | Handler trả `{code:"success",csrfToken}`; chưa có operation OpenAPI |
| `POST /logout` | Origin hợp lệ; cookie hợp lệ cần `X-CSRF-Token` | Thu hồi session server rồi clear cookie. Cookie thiếu/sai/hết hạn vẫn clear idempotent; DB failure trả lỗi, không giả logout thành công |

- **Verified — validation:** backend email trim/lowercase, tối đa 254; password login 1–128 ký tự, không áp min 12 của tạo/reset mật khẩu lên login. `rememberPassword` mặc định false. Challenge 43 ký tự base64url; OTP là chuỗi 6 chữ số; recovery code 22 ký tự base64url; gửi đúng một factor. [Login validation](../../../services/auth-service/validates/admin/account.validate.ts), [MFA validation](../../../services/auth-service/dto/request/auth-features.request.ts).
- **Verified — MFA:** challenge hết hạn sau 300 giây, tối đa 5 lần thử trong service; factor/challenge được tiêu thụ khi thành công. OTP sai, challenge hết hạn/đã dùng hoặc vượt lần thử đều có thể trả 401 `MFA_CHALLENGE_INVALID`. FE không có reason riêng để suy ra chính xác từng trường hợp. [MFA service](../../../services/auth-service/services/mfa.service.ts), [config](../../../services/auth-service/configs/auth-feature.config.ts).
- **Verified — errors:** failure `{code:"error",message,reasonCode?}`; một số lỗi credential/session/Origin/CSRF không có reasonCode. Validation MFA có `VALIDATION_FAILED`, invalid session record có `SESSION_INVALID`. Không có fieldErrors theo shared schema. 401 login/MFA không đồng nghĩa session bootstrap hết hạn; 500/503 là lỗi dịch vụ, không phải chỉ thị logout. [Error helper](../../../services/auth-service/helpers/error.helper.ts), [auth middleware](../../../services/auth-service/middlewares/admin/auth.middleware.ts), [contract responses](../../../contracts/openapi/auth-account.v1.yaml).
- **Verified — rate limit:** router login 15/900 giây, MFA 20/900 giây; middleware đặt `Retry-After` khi 429. Auth CORS cho credentials, Content-Type và X-CSRF-Token nhưng chưa cấu hình `exposedHeaders` cho Retry-After. Nếu chọn gateway khác origin, cần xác minh khả năng đọc header này tại public edge. [Router](../../../services/auth-service/routes/admin/account.route.ts), [security middleware](../../../services/auth-service/middlewares/security.middleware.ts), [CORS](../../../services/auth-service/app.ts).

### 5.3. Session và ranh giới danh tính

- **Verified:** JWT nằm trong cookie HttpOnly `tokenAdmin`, `SameSite=Strict`, `Path=/`, `Secure` khi `NODE_ENV=production`; không trả JWT trong login body. Mặc định expiry 1 ngày hoặc 7 ngày nếu remember, cấu hình được bằng env. Không có refresh operation trong router/contract đã đọc. [Cookie](../../../services/auth-service/controllers/admin/account.controller.ts), [session issue](../../../services/auth-service/services/session.service.ts), [router](../../../services/auth-service/routes/admin/account.route.ts).
- **Verified:** JWT phải khớp record session active, chưa hết hạn, securityVersion, authVersion và credential binding; logout thu hồi server session. `/csrf` tái tạo token theo JWT hiện tại, hỗ trợ reload. [Identity](../../../services/auth-service/services/auth.service.ts), [session](../../../services/auth-service/services/session.service.ts).
- **Verified:** `/me` có `platformRole: user | platform_admin`; không trả tenant, student/lecturer role, enrollment hoặc courseIds. `DemoUser` hiện dùng student/teacher/admin và courseIds fixture. Tenant sở hữu membership; code `my-tenants` trả roles từ membership, nhưng Auth profile không cung cấp chúng. [Profile schema](../../../contracts/openapi/auth-account.v1.yaml), [demo types](../../../apps/web/src/shared/domain/types.ts), [Tenant service](../../../services/tenant-service/services/tenant.service.ts), [ownership](../../architecture/tenant-membership-ownership.md).
- **Verified:** FE chỉ có `useState<DemoUser|null>`; không bootstrap `/me`, không lấy CSRF, không logout server. Query cache đã clear khi vào/thoát demo; helper query key có scope user/tenant/course và retry tắt. Không tìm thấy localStorage/sessionStorage/document.cookie trong `apps/web/src`. [App:163](../../../apps/web/src/app/App.tsx), [query setup](../../../apps/web/src/shared/query/queryClient.ts).
- **Recommendation để BA/Analyze chốt:** session thật cần trạng thái bootstrap, anonymous, login pending, MFA pending, authenticated, logout pending và lỗi có thể thử lại; giữ account/CSRF/challenge trong bộ nhớ, dùng cookie do browser quản lý. Bootstrap `/me` và `/csrf` cần hoàn tất trước protected mutation. Phân biệt mất phiên với lỗi mạng/5xx; chặn stale response ghi lại state sau logout/đổi người dùng và hủy request/cache theo scope. Client abort không xác nhận server đã rollback login/logout; cần quy tắc khôi phục trạng thái rõ ràng.

### 5.4. Form và conventions FE

- **Verified:** form đang dùng label, email/password input, autocomplete, required, aria-busy, submit disabled và alert tổng. Submit chỉ tìm demoAccounts sau timer 280ms; quick-entry bỏ qua xác thực. Signup tự gán demo role/courseIds. AuthPage (`apps/web/src/features/auth/components/AuthPage.tsx`, đã xóa ở `204d99c`).
- **Verified:** email input hiện giới hạn 120, chưa khớp max 254 của backend; password chưa có maxLength 128, placeholder vẫn nói ít nhất 8 ký tự. Chưa có remember/MFA/recovery/bootstrap/network/server error flow. AuthPage:118 (`apps/web/src/features/auth/components/AuthPage.tsx`, đã xóa ở `204d99c`), [validation backend](../../../services/auth-service/validates/admin/account.validate.ts).
- **Recommendation:** tái dùng layout, label, autocomplete và trạng thái accessibility hiện hữu; form tài khoản đã cấp phải nhận kết quả adapter bất đồng bộ, chống submit trùng, giữ email khi thất bại, xử lý OTP như chuỗi để giữ số 0 đầu. Demo quick-entry và signup cần boundary rõ ràng với phiên thật; không gán role/courseIds fixture cho account thật.
- **Verified — conventions:** Node conventions áp dụng `services/`, không thiết lập một kiến trúc form React mới. FE hiện chia `app/`, `features/`, `shared/`; chưa có form library hay Auth provider. [Node conventions](../../development/coding-conventions.md), [FE README](../../../apps/web/README.md), [FE dependencies](../../../apps/web/package.json).
- **Recommendation — specialist cho Plan:** `frontend-api-integration`, `frontend-architecture`, `frontend-forms`, `frontend-security`, `frontend-ui-engineering`, `frontend-testing`; mở và áp dụng tại stage tương ứng. Chưa chọn thêm dependency.

## 6. Commands và baseline

**Verified từ manifests/config và lệnh đã chạy:**

| Lệnh | Vai trò / kết quả lượt này |
| --- | --- |
| `node --version`, `npm --version` | `v24.14.0`, `11.9.0` |
| `node apps/web/node_modules/typescript/bin/tsc --noEmit --incremental false -p apps/web/tsconfig.json` | **PASS**, exit 0; baseline chỉ đọc, không tạo tsbuildinfo hoặc dist |
| `npm run typecheck --prefix apps/web` | Script `tsc -b --pretty false`; có sẵn, không chạy trong Scout |
| `npm run build --prefix apps/web` | `tsc -b && vite build`; có sẵn, không chạy trong Scout |
| `npm test --prefix apps/web -- --run` | Vitest; có sẵn, không chạy mới trong Scout |
| `npm test --prefix apps/web -- --run src/shared/api/apiClient.test.ts` | Focus transport khi triển khai; không chạy mới trong Scout |
| `npm run test:e2e --prefix apps/web` | Playwright Chromium; config chạy Vite tại `127.0.0.1:4173`; chưa chạy live Auth |
| `npm run dev` | Root chuyển tiếp sang Vite FE; chưa khởi động |
| Root `npm run build`, `npm run typecheck`, `npm test` | Node workspace checks, không bao phủ FE; root test còn gọi integration Auth/Tenant/actor delegation; chưa chạy |
| `npm run test:auth-features` | Backend unit/integration Auth/MFA/session, không chứng minh gateway/browser; chưa chạy |

- **Verified:** manifest FE không có lint script. Không cài dependency, chạy build, khởi động service, fixture/migration hoặc ghi output test mới.
- **Verified — phạm vi bằng chứng:** đã đọc các test backend về cookie/CSRF, revocation, MFA challenge/replay/expiry và startup prerequisites, cùng tests demo FE. Scout không xác nhận các test này pass tại HEAD hiện tại. Kết quả lịch sử ở review cũ không thay thế Test của slice mới.

## 7. Constraints, risks, assumptions và câu hỏi mở

**Verified — các gap từ source/config:**

| Gap / rủi ro | Owner / điều kiện giải quyết |
| --- | --- |
| Fix transport đã review còn ở worktree cũ, chưa commit; staged demo import trộn trong cùng worktree | FE đối chiếu/port đúng diff lên baseline hiện hành; bảo toàn công việc cũ |
| Shared decoder không nhận Auth; Auth có nhiều shape và login 202 chưa authenticated | FE thiết kế adapter DTO theo operation và giữ semantics status/cancellation/errors |
| `GET /csrf` có handler nhưng chưa có OpenAPI operation | Auth/Platform bổ sung hoặc bàn giao contract versioned gồm response/errors/security; fixture từ source chỉ là tạm thời được ghi nhãn |
| Kong chưa map `/api/v1/auth`; OPA protected policy vẫn deny mặc định | Platform cung cấp route public, upstream path đúng, browser cookie/Origin/CORS/preflight và CSRF qua gateway |
| Auth startup bắt buộc `getMfaConfig()`, sandbox compose không truyền ba MFA env vars | Platform/Auth cấu hình vận hành key/keyId/issuer và Mongo replica set; chưa xác nhận boot stock sandbox tại HEAD |
| Sandbox Origin mẫu là `http://localhost:3000`; Playwright FE dùng `http://127.0.0.1:4173`; Vite config chưa có API proxy | Chốt URL/origin dev và cookie topology. Không mặc định `credentials: include` tự giải quyết được các khác biệt này |
| Account thật chưa có tenant role/courseIds từ `/me` | Product/FE chọn trang account trung lập hoặc mở rộng slice có Tenant contract; chưa đủ chứng cứ để tự chuyển account thật vào role workspace demo |
| Hướng dẫn discovery/API-map và handoff FE cũ lệch live tree | FE cập nhật docs trong kế hoạch sau; Scout chỉ ghi sai lệch |

**Unknown — chưa có bằng chứng trong lượt này:**

- URL public gateway dev/staging đang chạy ngoài repo, cấu hình origin/cookie thực tế và browser E2E tại SHA này.
- Bộ account được cấp cho test, trạng thái active/MFA, quyền và cách cung cấp credential ngoài repo. Có fixture/test credentials trong source không chứng minh account triển khai thật; không đọc `.env` hay yêu cầu password cho Scout.
- Chọn mở login thật ở `/login`, thêm entry riêng hay cấu hình chế độ, cùng cách giữ truy cập demo và xử lý `/signup`.
- Trang đích sau login; chính sách phiên giữa nhiều tab, khôi phục lỗi bootstrap/logout và UX 429/MFA khi server không phân biệt chi tiết nguyên nhân.

**Assumption:** scope trước mắt là Auth foundation cho account active đã cấp; không yêu cầu làm trọn luồng account initial/activation. Nếu account được bàn giao còn initial, cần xác nhận activation đã hoàn tất hoặc đưa thành scope riêng.

## 8. Bước tiếp theo đề xuất

**Recommendation — tiếp `$brainstorm` (BA + Analyze của workflow FE)** dựa trên report này để chốt boundary phiên thật/demo, trang đích sau login, session/error states và cách tách HTTP transport/decoder Auth. Chưa đủ cơ sở bỏ qua các quyết định này để vào Cook.

Đầu vào ưu tiên cho stage sau:

1. Dùng main hiện hành; tái sử dụng bounded diff transport đã review sau khi đối chiếu, giữ shared parser strict.
2. Giới hạn slice account đã cấp: login → MFA khi cần → account/CSRF bootstrap → logout; xác định retry/recovery theo operation, không auto-logout mọi 401 hoặc 5xx.
3. Có thể chuẩn bị adapter/session/form với fixture theo contract; live activation cần `/csrf` versioned, public gateway và browser evidence cookie/CSRF/Origin.
4. Acceptance cần bao phủ login 200/202, MFA sai/hết hạn, reload, invalid session, network/5xx/429, logout/revocation, abort/stale responses, cache isolation và giữ demo độc lập. Đây là đề xuất cho BA, chưa phải acceptance đã duyệt.

**Verified — kết thúc Scout:** chỉ thêm report này và [handoff](../../handoffs/2026-12-05-fe-transport-auth-session-login.md). Kiểm tra Git sau ghi cho thấy tracked/staged diff tại root vẫn trống; source/config và worktree transport không được sửa. Không tạo nhánh, commit, push, merge, PR hoặc triển khai.
