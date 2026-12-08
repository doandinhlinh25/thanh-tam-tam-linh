# Plan: Signup thật và cấu hình gateway cho FE

- Task ID: `2026-12-07-fe-signup-gateway-config`.
- Status: **APPROVED (by user, 2026-12-07) — Cook authorized by `$cook`**.
- Date: 07/12/2026, `Asia/Ho_Chi_Minh`.
- Inputs: [Scout và FE follow-up](../../reports/2026-12-07/2026-12-07-gateway-auth-fe-readiness-scout.md), [handoff mới](../../handoffs/2026-12-07-fe-signup-gateway-config.md), Auth OpenAPI và DTO trên main, FE foundation Test/Review ngày 05/12.
- Baseline: `feat/frontend-auth-foundation@204d99ccadda7ef061f702b5d732fe1b6af145fe`, từ verified `origin/main@7792d1e`.
- Existing PR: [#33 — FE Auth foundation](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/33), Draft/open, auto-merge tắt.
- Direction: user chỉ làm FE, đã yêu cầu push/tạo PR không merge rồi tiếp tục các ưu tiên signup/config/tests. Direction được dùng lại; không lặp Scout/BA/Analyze đã có. User đã duyệt implementation plan bằng `$cook` ngày 07/12/2026. Cook bắt đầu ở `e399afd` (chỉ thêm plan/handoff so với source baseline `204d99c`).

## 1. Objective and background

Hoàn thiện FE Auth để khi public gateway bàn giao đúng contract, người phát triển có thể cấu hình môi trường, chạy FE và kiểm chứng đăng ký → đăng nhập/MFA → account → reload → logout. Tái sử dụng nền Auth/session đã được kiểm thử; giữ boundary tài khoản thật và demo rõ ràng.

Mốc FE preparation hoàn thành bằng contract fixtures và kiểm tra cấu hình. Mốc live chỉ được công nhận sau browser smoke qua gateway thật, không interception. User không cần triển khai backend/gateway trong task này.

## 2. Scope and non-goals

**Trong scope:** `apps/web` cho registration adapter/types/validation/form/page/routes, config public gateway, Vite dev proxy, FE Docker/Nginx configuration, tests và tài liệu FE. Giữ dependencies hiện có.

**Ngoài scope:** services, shared backend packages, OpenAPI sửa đổi, gateway/OPA policy, database/migrations, `.github/workflows/auth-features.yml`, branch rules/reviewer approval, live deployment, tự bật Auth ở môi trường chung, signup email verification, tenant/course onboarding và chuyển workspace/chat/upload sang dữ liệu thật.

Giữ `/account` làm đích sau login. Giữ `/demo/login` và `/demo/signup`; `/signup` sẽ trở thành route signup thật theo direction mới. Không có role picker trong signup thật và không suy tenant role từ platformRole.

## 3. Findings at the pre-Cook baseline

- **Verified:** foundation đã push tại `204d99c`, PR #33 Draft/open, head khớp remote và không có auto-merge. Các thay đổi local cũ ở worktree `feat/fe-auth-session` được giữ nguyên.
- **Verified:** 65 file src/e2e/config foundation trùng hoàn toàn snapshot đã typecheck/build và chạy 148 Vitest PASS ngày 07/12. Đây là baseline kế thừa, không phải test mới cho tính năng signup chưa triển khai.
- **Verified:** `AuthApi` hiện chỉ có login/MFA/me/csrf/logout (`apps/web/src/features/auth/api/authApi.types.ts`); `App.tsx:211` chuyển `/signup` sang demo. `Providers.tsx:14` cũng đang phân signup vào demo family.
- **Verified:** `httpTransport.ts:17` dùng nullish fallback, nên API URL rỗng không fallback về browser origin dù `.env.example` mô tả như vậy. Transport đã buộc credentials và không follow redirects.
- **Verified:** Vite config chưa có dev proxy. Nginx cố định `http://kong:8000`; Dockerfile chỉ có build ARG cho Auth flag. Bundle dùng `import.meta.env`, chưa có runtime JS config loader.
- **Verified:** registration contract đã vào main: `contracts/openapi/auth-account.v1.yaml`, `services/auth-service/dto/request/registration.request.ts`, `dto/response/registration.response.ts`.
- **Verified:** PR #33 không conflict nhưng `REVIEW_REQUIRED`; main ruleset yêu cầu 1 approving review. CI run `47853765700`, job `146749096130` fail tại `Enforce Auth and Actor dependency scope` với `Outside dependency scope: apps/web/.dockerignore`; npm install/build/typecheck/tests đều bị skip. Đây là workflow scope gate, không phải kết quả FE build/test.
- **Unknown:** public gateway topology/TLS, `/csrf` versioned operation và real browser evidence cuối cùng. Những dependency này không được giả lập thành live PASS.

## 4. Proposed design

### 4.1 Registration theo contract có thật

- Thêm request/response types riêng và `register` vào Auth adapter. Gọi đúng `POST /api/v1/auth/register`, JSON chỉ gồm `fullName`, `email`, `password`, `confirmPassword`.
- Validate fullName trim 2–120, email trim/lowercase tối đa 254; password không trim, tối thiểu 12 và tối đa 128 ký tự, đồng thời tối đa 72 UTF-8 bytes; confirm phải khớp. Không áp giới hạn password signup mới lên login tài khoản cũ.
- Chỉ coi registration thành công khi HTTP 201 và payload đúng: code success, message string, account có id 24 hex, fullName/email, platformRole user, status active, emailVerifiedAt null. Copy các field cho phép; không dùng kiểu profile `/me` để decode registration.
- 201 không tạo AuthSession, cookie hoặc tenant membership. Chuyển về `/login` bằng replace, kèm email và thông báo không nhạy cảm trong route state. Password/confirmation chỉ ở form, không đi vào URL/query/cache/persistent storage.
- Form có labels/autocomplete/errors/focus/pending lock theo pattern sẵn có. Route signup thuộc real-account family; Auth disabled hiển thị unavailable và demo link, không gọi API. Nếu account đã authenticated, chuyển `/account`, không thay tài khoản ngầm.
- Xử lý riêng 400/413 validation, `403 REGISTRATION_DISABLED`, Origin 403 khác, `409 REGISTRATION_EMAIL_UNAVAILABLE`, 429 cùng Retry-After, malformed/proxy/5xx và network outcomes. Không hiển thị raw server details.
- Nếu POST mất phản hồi hoặc payload không xác nhận được kết quả, hiển thị chưa rõ kết quả cùng hành động đăng nhập/thử lại chủ động; không tự replay, auto-login hoặc dùng `/me` để suy ra register đã commit.

### 4.2 Cấu hình gateway tối thiểu, nhất quán

- Giữ `VITE_REAL_AUTH_ENABLED=false` mặc định. Giữ `VITE_PUBLIC_API_BASE_URL` là public origin tùy chọn; unset/empty/whitespace dùng browser origin. Parse/normalize ở một helper thuần, không phụ thuộc DOM tại module load.
- Chấp nhận origin http/https hợp lệ, không credential/query/hash/path prefix. Địa chỉ sai phải báo lỗi cấu hình trước fetch; các operation paths vẫn theo contract, không tự sửa path để che contract mismatch.
- Vite có server-only `DEV_GATEWAY_UPSTREAM` cho `/api` proxy khi cần same-origin dev. Không đưa credential hoặc CA/private-key content vào VITE variables. Hỗ trợ đường dẫn cert/key dev theo cặp nếu cần HTTPS browser origin; thiếu/sai cặp phải báo lỗi rõ.
- FE Docker nhận rõ hai build ARG tương ứng VITE variables. Tài liệu ghi rõ thay build-time config cần restart dev server/rebuild image. Runtime JS config loader được hoãn vì chưa có yêu cầu cùng một image đổi URL không rebuild.
- Thay Nginx upstream cố định bằng template và server-only `GATEWAY_UPSTREAM`, mặc định local tương thích `http://kong:8000`. Có thể cấu hình HTTPS origin/port theo gateway bàn giao; giữ nguyên path, Origin, Cookie, X-CSRF-Token và Set-Cookie semantics. Render placeholder được kiểm soát, giữ literal Nginx runtime variables, từ chối upstream config không hợp lệ.
- HTTPS upstream phải giữ kiểm chứng TLS và hỗ trợ trust CA hợp lệ; không dùng verify-off, xóa Secure/SameSite, hoặc rewrite Origin để làm test xanh. Public HTTPS FE có thể do edge hiện có terminate TLS; ghi rõ owner/topology và không coi proxy backend HTTPS là chứng cứ browser cookie đã hoạt động.

### 4.3 Tests và bàn giao live

- Unit/component/contract-shaped tests cho registration, config defaults/invalids và regression session/demo. Fixture browser journey bao phủ signup mới và giữ password/MFA/logout/reload hiện có.
- Thêm một Playwright config/spec live lấy base URL và isolated test-account inputs bằng server-side environment, không `page.route`/fake transport, không auto-retry POST và không tạo account trên target chưa opt-in. Không có environment thì ghi BLOCKED, không báo một lượt live PASS.
- Live traces/video/screenshots chứa secrets tắt mặc định; báo cáo chỉ ghi safe outcome/status. Giữ các checks keyboard/focus/mobile và manual screen-reader/native zoom rõ trạng thái.

## 5. Files and components affected

| Path | Change | Task |
| --- | --- | --- |
| `apps/web/src/features/auth/api/authApi.types.ts`, `authApi.ts`, `authApi.test.ts` | Registration DTO/operation/strict success and failure decoding; update typed test doubles | T1 |
| `apps/web/src/features/auth/components/RegistrationForm.tsx`, `RegistrationForm.test.tsx` (new) | Fields/validation/pending/error/cooldown and sensitive-value lifecycle | T2 |
| `apps/web/src/features/auth/pages/SignupPage.tsx`, `SignupPage.test.tsx` (new), `LoginPage.tsx`, `AuthPages.test.tsx` | Signup outcome and safe login email notice; focused page coverage | T3 |
| `apps/web/src/app/App.tsx`, `routes.ts`, `Providers.tsx` | Real signup route, links and real/demo query lifetime | T3 |
| `apps/web/src/shared/api/gatewayConfig.ts`, `gatewayConfig.test.ts` (new), `httpTransport.ts`, `httpTransport.test.ts` | Pure config normalization/validation and request boundary | T4 |
| `apps/web/vite.config.ts`, `src/vite-env.d.ts`, `.env.example` | Dev server proxy/TLS inputs and public env docs/types | T5 |
| `apps/web/Dockerfile`, `nginx.conf` to `nginx/default.conf.template`, `docker-entrypoint.d/15-gateway-config.envsh` (new) | Build args, parameterized verified upstream and sourced config validation | T6 |
| `apps/web/test/gateway-deployment.test.mjs` (new) | Server/container config generation/failure tests | T6 |
| `apps/web/src/test/authFixtures.ts`, Auth typed test doubles, `e2e/auth.fixture.spec.ts`, `e2e/auth.disabled.spec.ts` | Registration fixtures/journey plus preserved baseline assertions | T7 |
| `apps/web/playwright.live.config.ts`, `e2e/auth.live.spec.ts` (new), existing Playwright configs | Isolated real-target smoke; exclude live from default/fixture runs | T8 |
| `apps/web/src/shared/theme/styles.css` | Only registration-specific adjustment if existing form styles are insufficient | T2/T7 |
| `apps/web/README.md`, `docs/engineering/frontend-api-map.md`, task handoff/reports | Config commands, operation map, readiness/limits/evidence | T9 |

Không đổi package dependencies/lockfile hoặc root scripts. Nếu cần file phụ nhỏ trong cùng feature/config surface, ghi rõ lý do trong Cook; thay đổi semantics/scope lớn quay lại direction/plan.

## 6. Ordered implementation tasks

| ID | Task | Files | Verify with | Expected | Depends on |
| --- | --- | --- | --- | --- | --- |
| T1 | Registration types/decoder/request | Auth API group | Targeted Auth API Vitest | Exact 4-field POST, only valid 201 accepted, correct failure metadata | Plan approval |
| T2 | Registration form | Form/validation tests | Component tests keyboard/pending/errors/UTF-8 boundaries | No role field, one pending POST, 72-byte guard, passwords not persisted | T1 |
| T3 | Real signup and login success handoff | Signup/Login pages, app/routes/providers | AuthPages tests and disabled/demo regressions | Signup stays real, success returns login without session, account/demo lifetimes correct | T2 |
| T4 | Public config normalization | Pure helper + transport tests | Targeted config/transport Vitest | Empty fallback works, invalid origins fail before credentialed fetch | Plan approval |
| T5 | Dev proxy/HTTPS inputs | Vite config/env docs/types | Vite startup/config probes with local disposable upstream | Correct public path/target/Origin/cookies, invalid config refuses startup | T4 |
| T6 | Container gateway configuration | Docker/Nginx/template/entrypoint + deployment tests | Node deployment tests, FE image build, nginx -t and disposable proxy probe where supported | Both HTTP-local and TLS-verified upstream configuration valid, no credential files in image | T4 |
| T7 | Complete fixture journey and regressions | Fixtures/Playwright/component tests | Full typecheck/build/Vitest; default and Auth fixture Chromium | Register→login/MFA→account→reload→logout and demo remain correct | T1–T6 |
| T8 | Prepare/live smoke and accessibility evidence | Live config/spec + manual record | Existing E2E command with explicit live config; keyboard/AT/native zoom probes | No interception, clear PASS/FAIL/BLOCKED; no secret traces or implicit account writes | T7 + environment for live |
| T9 | Update docs/handoff; record exact diff/checks | FE docs/task records | Diff/secret/scope check; links and env instructions | FE preparation separate from live, no backend/CI-policy changes | T7/T8 |

Một owner thực hiện tuần tự. T1/T4 về kỹ thuật độc lập nhưng không cần agent/branch song song; tasks còn lại chia sẻ adapter/routes/config nên đồng bộ theo bảng. Không tạo coordination record nếu không có multi-agent work.

## 7. Dependencies and prerequisites

- **Trước Cook:** user duyệt plan cụ thể này. Tiếp tục branch/worktree sạch của PR #33; recheck current remote/head/source before writes. Không reset/rebase/force-push user work hoặc merge PR.
- **Contracts đủ cho preparation:** registration/login/MFA/me/logout trên main. `/csrf` runtime handler đã biết nhưng versioned operation vẫn là Auth-owner handoff cho live.
- **Local tooling:** FE dependencies theo existing lockfile; Node đáp ứng Vite engines (baseline Node 24.14). Playwright browser/Docker/OpenSSL chỉ cần cho những checks tương ứng; không có tool thì ghi BLOCKED thay vì bỏ thành PASS.
- **Live:** public FE/gateway origins, TLS/CA/topology, Origin/CORS/cookie/CSRF setup, Mongo/MFA startup và isolated accounts/factors ngoài Git do owner bàn giao. Registration gate do backend owner bật ở target được duyệt, không phải frontend flag.
- **Repository CI/review:** main ruleset cần 1 review; Auth workflow whitelist đang chặn FE PR trước build/test. Maintainer sở hữu workflow scope/FE CI; task này không đổi rule hoặc nới whitelist. Đây không cản viết FE sau approval, nhưng phải ghi là unresolved CI gate cho PR.

## 8. Testing and verification strategy

| Acceptance criterion | Check | Level |
| --- | --- | --- |
| AC1 registration request/success boundary | API tests on 201, wrong status/shape/enums/id, exact payload and no token persistence | Unit/contract fixtures |
| AC2 client validation | Whitespace/email normalization, 11/12 character boundaries, ASCII/multibyte 72/73-byte cases, confirm mismatch | Unit/component |
| AC3 errors/concurrency | Double click/Enter, 400/413, disabled vs Origin 403, 409, 429 deadline, proxy/5xx/malformed/network; no POST auto-replay | Component/model |
| AC4 route/session outcome | Signup 201→login notice/email, no authenticated state; disabled and already-signed-in paths; demo regression | Component/browser fixtures |
| AC5 gateway public config | Unset/empty/whitespace, valid http/https origin, invalid/credentialed/path/query/hash; include credentials/no redirect | Unit |
| AC6 dev/container config | Generated Nginx variables/path/header preservation, validation failures, TLS trust and Vite startup/proxy probes | Node/config/local integration |
| AC7 source regressions | Existing scripts below; keep previous session/MFA/Retry-After/isolation assertions | Type/build/unit/browser |
| AC8 live browser | Real target, no interception, register opt-in or issued-account flow, reload/logout/old session rejection | Live E2E or BLOCKED |
| AC9 accessibility | Labels/error associations, focus, keyboard, narrow/wide/long errors; native zoom/screen reader separately | Automated/browser/manual |
| AC10 docs/scope/publication | Git diff/secret scan, env/build instructions, unchanged backend/deps/rules, PR status/no merge | Inspection |

Commands hiện có:

```sh
npm run typecheck --prefix apps/web
npm run build --prefix apps/web
npm test --prefix apps/web -- --run
npm run test:e2e --prefix apps/web -- --workers=1
npm run test:e2e --prefix apps/web -- --config=playwright.auth.config.ts --workers=1
```

Sau khi T6/T8 tạo files mới, thêm kiểm tra tương ứng bằng `node --test apps/web/test/gateway-deployment.test.mjs` và existing E2E command với `--config=playwright.live.config.ts`. Không mô tả các lệnh cho file chưa tạo là đã chạy. App tsconfig hiện chỉ include src; Vite/server/container config cần check riêng, không suy từ app typecheck. Không có npm lint script hiện tại để báo PASS.

## 9. Risks and mitigations

- **Signup bị hiểu là auto-login/quyền học tập:** dedicated Registered type, explicit success→login, không DemoUser/role picker/membership giả.
- **UTF-8 password khác character count:** kiểm byte thực theo contract, giữ raw password, tests multibyte; không thay login validation.
- **Unknown POST outcome gây tạo lại:** không automatic retry; UI nêu kết quả chưa rõ và cho hành động chủ động.
- **Thay signup family làm lẫn real/demo cache:** route/provider tests kiểm cả hai hướng và regression 148-test foundation.
- **Đổi env nhưng bundle giữ URL cũ:** build-time semantics và build args rõ; runtime JS loader được hoãn có chủ ý.
- **Proxy che lỗi TLS/Origin/cookie:** không TLS bypass/cookie rewrite; HTTPS browser topology cần real smoke riêng.
- **CI/review status bị gọi nhầm lỗi FE:** giữ exact failing step/log và trạng thái chưa chạy build/test; không nới rule trong task FE.
- **Scope creep sang Tenant/security management/BE:** path allowlist và non-goals; chỉ đưa thêm theo direction/plan được duyệt.

## 10. Acceptance criteria

- [x] AC1: exact payload/strict 201/DTO và no-session handoff có API/page/browser fixture evidence.
- [x] AC2: normalization, UTF-16/UTF-8 boundaries và unchanged login có component/regression evidence.
- [x] AC3: validation/403/409/429/pending/uncertain/no-replay có unit và browser evidence.
- [x] AC4: real signup, default-disabled/demo/account routes và login handoff có page/browser evidence.
- [x] AC5: origin helper/transport matrix và actual proxy path/header/cookie probes PASS.
- [x] AC6: actual Vite/Nginx HTTP/verified HTTPS/untrusted-certificate probes, image build PASS; không TLS bypass.
- [x] AC7: typecheck/build, 217 unit/component, 7 demo + 13 Auth Chromium, 8 deployment tests PASS trong Cook.
- [ ] AC8: **BLOCKED live** — suite/preflight đã chuẩn bị nhưng chưa có public target/isolated accounts; Auth vẫn false mặc định.
- [ ] AC9: **PARTIAL** — labels/error/focus/keyboard, narrow/wide layout và fixture text-zoom có evidence; screen-reader/native zoom **BLOCKED**, không gọi PASS.
- [x] AC10: changed-path/dependency/artifact checks và docs hoàn tất; source `e9eaae5` đã push, PR33 read-back OPEN/Draft/no-auto-merge. CI Auth scope gate/review-required vẫn chưa giải quyết; chi tiết tại handoff.

Cook evidence, limitations và exact commands nằm trong [Cook report](../../reports/2026-12-07/2026-12-07-fe-signup-gateway-config-cook.md). Formal [Test ngày08/12](../../reports/2026-12-08/2026-12-07-fe-signup-gateway-config-test.md) đã chạy trên `d72c08a`: **PARTIAL**, FE checks pass, live/manual accessibility blocked và CI scope gate pre-existing. Review chính thức cho diff mới chưa chạy.

## 11. Rollback or recovery

- Giữ commit foundation `204d99c` và WIP cũ nguyên trạng. Sau Cook có thể revert bounded follow-up commits theo phê duyệt; không reset/clean/force-push hoặc xóa worktree/volumes.
- Auth flag mặc định false. Đổi frontend flag hoặc hủy fetch không thu hồi cookie/session trên server; logout chỉ theo Auth operation đã có.
- Nếu proxy/env có regression, phục hồi frontend config version trước và giữ feature disabled theo quy trình môi trường; không đổi gateway/CSRF/DB để che lỗi.
- Test registration trên target thật không tự xóa account/DB khi cleanup; quản lý isolated data theo owner handoff. Không đặt secrets vào traces, repo hoặc PR.
- Giữ Draft và không auto-merge PR #33 trong mọi bước của task này.

## 12. Completion checklist

- [x] Source/contract hiện tại và existing Scout/Test/Review đã đủ để lập plan, không lặp stages.
- [x] User direction FE-only và lệnh push/PR/no-merge được ghi; PR #33 đã tạo, head 204d99c.
- [x] Plan có scope, files, ordered tasks, dependencies, AC/check mapping và recovery.
- [x] User duyệt implementation plan bằng `$cook`; status APPROVED và approval ghi trước Cook.
- [x] Cook mở/follow specialist skills: frontend-api-integration, frontend-forms, frontend-security, frontend-ui-engineering, frontend-testing; frontend-git-flow cho publication/branch checks.
- [x] T1–T9 implementation/preparation hoàn tất; T8 live/manual checks ghi BLOCKED trong Cook report.
- [x] Test có exact evidence/AC mapping cho diff mới: 217 unit/component, 20 Chromium, 8 proxy tests và supplemental production probe; overall PARTIAL với blockers ghi rõ.
- [ ] Review có decision cho diff mới; không dùng baseline 148 hoặc fixture PASS để chứng nhận live readiness.
- [x] Handoff/docs/config examples cập nhật; CI scope/review/live gaps vẫn ghi đúng trạng thái; không merge.

Plan đã được user duyệt bằng `$cook`; T1–T9 FE implementation/preparation đã hoàn tất. User gọi `$test` ngày08/12, kết quả PARTIAL; stage đề xuất tiếp theo là `$review`, không tự merge PR.
