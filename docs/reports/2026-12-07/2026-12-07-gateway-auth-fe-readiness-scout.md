# Scout — Gateway, đăng nhập/đăng ký và khả năng test FE local

- Task ID: `2026-12-07-gateway-auth-fe-readiness`.
- Ngày kiểm tra: **07/12/2026**, khoảng 21:30–21:45, `Asia/Ho_Chi_Minh`.
- Stage: **Scout — DONE**. Chỉ điều tra; không sửa source/config, cài dependency, checkout/fetch vào repository hiện tại, commit, push, merge hoặc khởi động stack.
- Quy ước: **Verified** = đã đọc source, kết quả lệnh hoặc artifact; **Unknown** = chưa có kiểm chứng trong lượt này; **Recommendation** = việc đề nghị, chưa triển khai.

## 1. Request and scope as understood

> check main trên github, và các nhánh mới, xem phần gateway và luồng đăng nhập đăng ký đã đầy đủ chưa, đã có thể build local để test fe đươc chưa

Kiểm tra trực tiếp GitHub, phân biệt `main` remote với checkout local, xem nhánh/PR mới liên quan, đọc implementation và CI artifacts, rồi chạy baseline FE trong bản sao tạm. Đây không phải phê duyệt triển khai hay review toàn bộ code của các PR operations/Chat.

**Kết luận đã kiểm chứng:** FE build/test local được ở mức demo; backend đăng ký cơ bản đã vào `main`; luồng FE đăng ký → đăng nhập → session → logout qua public gateway **chưa hoàn chỉnh**. PR gateway còn mở và CI xanh đang che một lỗi Kong thật. FE Auth thật hiện là WIP local riêng, chưa có signup thật.

## 2. Project overview

- **Verified:** Node/TypeScript workspaces là `packages/*`, `services/*`; Auth/Tenant dùng Express và MongoDB, session/MFA/registration cần replica set. Bằng chứng: `package.json`, `services/auth-service/package.json`, `index.ts`, registration repository.
- **Verified:** `apps/web` hiện có React 19, TypeScript, Vite 8, Vitest và Playwright. Thông tin “apps/web rỗng” trong `AGENTS.md`/discovery cũ đã lỗi thời; không dùng làm kết luận hiện tại. Bằng chứng: manifests và source tại remote `main@7792d1e`.
- **Verified:** root `npm run build/typecheck/test` không bao gồm FE; phải chạy riêng với `--prefix apps/web`.
- **Verified:** public gateway là Kong + custom OPA plugin. Business policy vẫn deny-all; Auth core chưa được route trên `main`.

## 3. Git state and base commits

### Local

- **Verified:** checkout gốc `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh`, branch `main`, HEAD và cached `origin/main`: `365ca45a34c609962f05836fb3ecd0b0118258b4`.
- `git status --short --branch`: không có tracked/staged diff ở checkout gốc. Có untracked user work từ trước: `apps/web/test-results/`, `docs/decisions/`, các handoff/report/plan tháng 11–12 và `thanh_assignment/`. Không di chuyển/xóa/ghi đè các phần này.
- `git branch -vv`, `git log -10 --oneline`, `git worktree list` đã đọc. Worktree Auth đang hoạt động: `../thanh-tam-tam-linh-fe-auth-session`, branch `feat/fe-auth-session`, base `365ca45`, có nhiều tracked/untracked FE/local-container changes. Nó đang track `origin/main`; không có remote branch `feat/fe-auth-session` trong `git ls-remote --heads origin`.
- Các worktree khác được giữ nguyên: BT3, FE API errors, frontend upload và demo-chat (một số đường dẫn `/tmp` được Git đánh dấu prunable). Không prune/remove worktree.

### GitHub hiện tại

- **Verified:** `git ls-remote --heads origin` và GitHub GraphQL/API cùng xác nhận `main` tại **`7792d1eea5e583e4ff5d31eb41b9f1e72d8fca03`**, commit lúc **15:34:20 ngày 07/12/2026 UTC+7**.
- [PR #25](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/25) đã merge; local đứng sau 3 commits (`b51c955`, `406cc4a`, merge `7792d1e`). Không có thay đổi FE/gateway config trong delta này.
- Các snapshot source được tải bằng GitHub API vào `/tmp/thanh-gateway-auth-scout-20261207-bT6oXg/{main,gateway}`, tại SHA chính xác; không đổi Git refs/index/worktree của người dùng.

| Nhánh / PR | Head đã kiểm tra | Trạng thái GitHub | Ý nghĩa cho FE |
| --- | --- | --- | --- |
| `feat/duy-tam-auth-registration-20261205` / [#25](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/25) | `406cc4a` | MERGED 07/12 | Có API đăng ký tài khoản thường trên main |
| `feat/duy-tam-gateway-auth-integration-20261205` / [#26](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/26) | `176cd0e` | OPEN | Có code route Auth HTTPS; runtime đang lỗi, chưa vào main |
| `feat/duy-tam-dashboard-feedback-document-20261206` / [#27](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/27) | `7a1b382` | OPEN / DRAFT | Operations/dashboard; dựa trên #26 |
| `feat/duy-tam-search-filter-pagination-20261206` / [#28](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/28) | `6a05c57` | OPEN / DRAFT | Search/filter/pagination; dựa trên #27 |
| `feat/duy-tam-document-tracking-reprocess-20261206` / [#29](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/29) | `8f61a20` | OPEN / DRAFT | Tracking/retry; dựa trên #28 |
| `feat/duy-tam-feedback-review-20261206` / [#30](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/30) | `11cf7ea` | OPEN / DRAFT | Feedback review; dựa trên #29; gateway artifact vẫn FAIL |
| `feat/chat-eval-abc` / [#31](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/31) | `867999b` | OPEN | Evaluation runner, không bổ sung gateway/Auth FE |
| `fix/chat-refusal-without-citation` / [#32](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/32) | `bfbe4b1` | OPEN | Chat refusal fix, không bổ sung gateway/Auth FE |

Các PR #27–#30 là chuỗi phụ thuộc, không phải bốn phần độc lập đã sẵn sàng trên main. Một số PR body/handoff còn ghi #25 pending; API hiện tại xác nhận #25 đã merge. Không dùng mô tả lịch sử thay cho trạng thái hiện tại.

## 4. Relevant files and modules

Các đường dẫn remote sau phải đọc ở SHA ghi kèm; checkout gốc vẫn ở `365ca45`.

| Tệp / phạm vi | Vai trò và evidence |
| --- | --- |
| `main@7792d1e:services/auth-service/routes/admin/account.route.ts:17–57` | Origin, register/login/MFA/logout/me/csrf và thứ tự middleware |
| `main:services/auth-service/controllers/admin/account.controller.ts:9–68` | Cookie HttpOnly/Secure/Strict, MFA 202, CSRF, me và logout |
| `main:services/auth-service/configs/registration.config.ts:2–20` | Gate mặc định đóng, user/active, rate/password limits |
| `main:services/auth-service/dto/request/registration.request.ts:14–54` | Strict request validation và guard |
| `main:services/auth-service/repositories/registration.repository.ts:15–40` | Account + audit transaction, duplicate-email handling |
| `main:services/auth-service/database/migrations/20261205-registration-email-readiness.mjs` | Read-only preflight và apply unique email index |
| `main:contracts/openapi/auth-account.v1.yaml` | DTO Auth; chưa có operation `/csrf` |
| `main:infrastructure/gateway/kong/kong.yml:4–55` | Chưa có upstream/route `auth-service` hoặc `/api/v1/auth` |
| `gateway@176cd0e:infrastructure/gateway/kong/kong.yml:5–27` | Sáu exact Auth HTTPS paths, methods, timeout và retries=0 |
| `gateway:infrastructure/gateway/compose.yaml:13` | Giá trị router flavor không hợp lệ |
| `gateway:infrastructure/gateway/test/compose.yaml:80` | Fixture lặp lại cùng router flavor sai |
| `gateway:.github/workflows/gateway-auth.yml:37–41` | Lệnh test qua tee, không bật pipefail ở step này |
| `gateway:scripts/gateway-auth.mjs` | Runner, phase recording, cleanup và FAIL report |
| `main:apps/web/src/features/auth/components/AuthPage.tsx:31–79` | Login/signup chỉ thao tác fixture và in-memory DemoUser |
| `main:apps/web/src/shared/api/apiClient.ts:16–33` | Decoder shared envelope không hiểu Auth envelope |
| Worktree FE: `apps/web/src/features/auth/api/authApi.ts` | Adapter thật cho login/MFA/me/csrf/logout; không có register |
| Worktree FE: `apps/web/src/app/App.tsx:204–212` | `/login`, `/account` thật; `/signup` redirect demo |
| Worktree FE: `infrastructure/local/{README.md,compose.yaml,kong.yml}` | Overlay local riêng, khác cấu hình PR #26 HTTPS |

## 5. Existing implementation and findings

### A. Backend login/registration cơ bản: có, với giới hạn rõ ràng

**Verified:** API đã có `POST /api/v1/auth/register`, `/login`, `/login/2fa`, `/logout`, `GET /me`, `/csrf` trong Auth service. Login dùng JWT trong cookie HttpOnly cùng session server-side. MFA trả 202 trước khi cấp session; logout revoke session và clear cookie. Browser mutations kiểm tra Origin; logout/session writes kiểm tra CSRF theo middleware.

Registration nhận `fullName`, `email`, `password`, `confirmPassword`; từ chối field thừa. Password tối thiểu 12 ký tự, tối đa 72 UTF-8 bytes. Account và audit commit cùng transaction; email unique index chống duplicate race. Bằng chứng: các file Auth trong mục 4 và CI test artifact ở mục 6.

**Verified:** mặc định registration bị đóng. Chỉ `AUTH_REGISTRATION_ENABLED=true` mở gate. Cần Mongo replica set và email canonical/unique-index readiness; có script `--dry-run`, không chạy migration/apply lên dữ liệu hiện tại trong lượt này.

**Verified, giới hạn theo thiết kế:** register trả 201 với `platformRole=user`, `status=active`, `emailVerifiedAt=null`; không xác minh email, cấp session hoặc tenant/course membership. Phải đăng nhập riêng. Role picker student/teacher trong demo không thể biến thành quyền thật bằng payload register.

### B. Main chưa nối public gateway Auth

**Verified:** `main@7792d1e` vẫn chỉ có identity-public route `/api/identity/auth` và business routes cũ gắn OPA deny-all. Không có mapping `/api/v1/auth/*` đến Auth service. Vì vậy chỉ cập nhật main không tạo được vòng browser Auth qua public gateway.

### C. PR gateway có lỗi runtime chặn khởi động

**Verified, blocker:** production Compose và fixture đều đặt:

```yaml
KONG_ROUTER_FLAVOR: traditional_compat
```

Artifact CI tại đúng head `176cd0e` ghi:

```text
Step: run --rm --no-deps kong kong config parse /etc/kong/kong.yml
Error: router_flavor has an invalid value: 'traditional_compat' (traditional, traditional_compatible, expressions)
```

Kong dừng tại config parse, trước mọi functional/MFA/CSRF/fault phase. Theo lỗi của binary đang dùng, giá trị tương ứng hợp lệ là `traditional_compatible`. **Recommendation:** sửa cả production lẫn fixture rồi chạy lại đầy đủ; chưa thể giả định sau sửa này mọi phase khác sẽ qua.

### D. CI xanh không phản ánh kết quả integration

**Verified, blocker:** run [47537729354](https://github.com/doandinhlinh25/thanh-tam-tam-linh/actions/runs/47537729354), job `145728841799`, kết luận GitHub là success. Nhưng artifact `gateway-auth-47537729354-1` có `head.txt=176cd0e...` và:

```json
{"result":"FAIL","phases":[],"cleanup":"PASS"}
```

Lệnh test được chạy trong `/usr/bin/bash -e {0}` qua `npm run test:gateway-auth 2>&1 | tee ...`, không có pipefail. Tee trả 0 nên step được đánh success dù runner thất bại. Cùng pattern tee có trong workflow Auth; artifact Auth được đọc riêng, không chỉ dựa badge.

**Verified:** run [47661960370](https://github.com/doandinhlinh25/thanh-tam-tam-linh/actions/runs/47661960370) ở head mới hơn `11cf7ea` của #30 cũng có `result=FAIL`, `phases=[]`, cùng lỗi router flavor. Các nhánh operations mới chưa khắc phục blocker này.

**Recommendation:** dùng shell có pipefail/kiểm tra exit code pipeline và xác nhận `report.result=PASS`, đủ phase cùng cleanup. Chưa sửa workflow trong Scout.

### E. FE trên GitHub vẫn là demo; WIP local mới có Auth thật

**Verified:** main AuthPage dùng `demoAccounts.find`, `setTimeout`, in-memory `DemoUser`; không gọi backend register/login. Signup demo cho chọn student/teacher, password 8 ký tự và mở phiên ngay, khác contract backend. Generic API client main đòi `{successful,data,error}`, trong khi Auth trả `{code,message,account/csrfToken}`; chỉ đổi base URL không hoàn tất tích hợp.

**Verified:** worktree `feat/fe-auth-session` có login thật, MFA OTP/recovery, bootstrap me/csrf, logout và adapter riêng; real Auth mặc định false. `/signup` vẫn redirect sang demo, không có register method/form thật. Những thay đổi này chưa commit/push; base backend vẫn là `365ca45`, chưa có registration mới.

**Verified:** local overlay từng có handoff smoke ngày 05/12 nhưng dùng Kong config riêng ở `infrastructure/local/kong.yml`, Auth prefix route và môi trường local khác PR #26 HTTPS. Không coi lịch sử đó là chứng cứ cho gateway PR mới hoặc luồng signup hiện tại. Lượt này `docker ps` không có container đang chạy; không khởi động lại stack.

### F. Contract và các giới hạn ngoài Auth core

- **Verified:** `/csrf` có handler nhưng không có path operation trong OpenAPI `auth-account.v1.yaml`, cả main lẫn head gateway. Metadata có nhắc csrf không thay thế operation/schema/errors.
- **Verified:** main sandbox Compose chưa truyền các biến `AUTH_MFA_*` cần cho startup Auth; user không nên hiểu `sandbox:up` mặc định là một môi trường Auth FE hoàn chỉnh. Local overlay riêng có bổ sung các biến này.
- **Verified:** Chat contract hash pin trên main còn `8fe22b35...`, file actor contract hiện có SHA-256 `e2d67333...`. Hai PR Chat mới cũng ghi nhận vấn đề này. Chưa chạy Python suite trong Scout; không tuyên bố toàn hệ thống xanh.
- **Unknown:** browser E2E với public HTTPS gateway đúng topology, signup + login + MFA + reload + logout/revocation, rejected Origin/CSRF trên một bộ code tích hợp mới. Các baseline FE dưới đây không thay thế bằng chứng đó.

## 6. Commands available and baseline results

### Baseline chạy trong lượt này

Dùng source snapshot tạm và symlink `apps/web/node_modules` đã có trên máy; package-lock FE snapshot khớp bản dependency đang dùng. Không chạy npm install/ci. Source/config của người dùng không bị build đè. Node `v24.14.0`, npm `11.9.0`; Vite khai báo Node `^20.19.0 || >=22.12.0`.

| Target | Lệnh | Kết quả |
| --- | --- | --- |
| GitHub main `7792d1e` | `npm run typecheck --prefix apps/web` | PASS, exit 0 |
| GitHub main `7792d1e` | `npm run build --prefix apps/web` | PASS, exit 0, Vite tạo dist |
| GitHub main `7792d1e` | `npm test --prefix apps/web -- --run` | PASS, 5 files / **58 tests** |
| Snapshot WIP `feat/fe-auth-session` | Cùng ba lệnh trên | PASS typecheck/build; 11 files / **148 tests** |

Raw logs: `/tmp/thanh-gateway-auth-scout-20261207-bT6oXg/fe-{main,auth}-{typecheck,build,tests}.log`. Đây là kiểm chứng với dependency có sẵn, không phải chứng nhận fresh-install trên máy sạch. Không chạy Playwright/browser hoặc Docker E2E mới trong lượt này. Không chạy root backend build local vì checkout root không có Node backend dependencies đầy đủ.

### CI backend đã đọc artifact, không chỉ badge

- Run [47534573861](https://github.com/doandinhlinh25/thanh-tam-tam-linh/actions/runs/47534573861), artifact `auth-actor-session-47534573861-1`, head **`406cc4a`**: `npm test` gồm build và sáu nhóm, tổng **78 pass, 0 fail, 0 skipped**; typecheck log không có lỗi. Có test real registration → separate login → no tenant privilege → session revocation, duplicate race, audit rollback và index readiness.
- Đây là CI trên head registration đã merge; merge commit `7792d1e` không có check-run riêng khi kiểm tra. Không gán CI gateway false green thành PASS E2E.
- Evidence đã tải vào các thư mục `ci-registration`, `ci-gateway-26`, `ci-gateway-30` dưới audit temp. Chỉ đọc report/log được workflow sanitize, không tải `.env`/TLS key.

### Có thể chạy FE demo ngay

Tại checkout hiện tại, dependency FE đã có. Các lệnh sẵn có:

```sh
npm run dev --prefix apps/web -- --host 127.0.0.1 --port 5173
npm run typecheck --prefix apps/web
npm run build --prefix apps/web
npm test --prefix apps/web -- --run
```

Mở `http://127.0.0.1:5173/login` sau khi dev server khởi động. Đây là demo trên main hiện tại; không phải real signup/login. Với máy mới cần cài dependency FE từ lockfile riêng trước; root npm ci không bao phủ apps/web.

Muốn thử Auth thật bằng overlay có sẵn, đọc `../thanh-tam-tam-linh-fe-auth-session/infrastructure/local/README.md`; bộ này còn WIP, backend cũ và chưa có signup thật. Không pull/rebase/reset lên các thay đổi đó một cách mù quáng.

## 7. Constraints, risks, assumptions and open questions

- **Verified:** có user work chưa commit ở hai checkout; phải giữ nguyên trước mọi bước tích hợp. Không tự merge cả chuỗi PR operations để lấy gateway.
- **Verified:** gate register mặc định đóng; cần môi trường local riêng, Origin đúng, Mongo replica set, unique index và MFA key hợp lệ. Không chạy migration/apply, mở gate hoặc sử dụng dữ liệu thật trong Scout.
- **Verified:** register không cấp tenant/course roles; cần một bước membership/invitation/enrollment riêng trước khi mở workspace dữ liệu thật. Cách onboarding mong muốn là quyết định product, chưa được suy ra từ demo role picker.
- **Unknown:** quy trình verify-email mong muốn, mapping tenant/course/role cho account vừa tạo, TLS/site topology cuối cùng và gateway browser evidence sau sửa lỗi.
- **Unknown:** lỗi tiếp theo có thể xuất hiện khi Kong qua config parse; cần chạy functional/fault phases thực sự để biết.
- **Verified:** tài liệu cũ và một số PR body không còn phản ánh trạng thái merge/CI mới; dùng exact SHA và artifact làm evidence.

## 8. Recommended next step

**Recommendation, chưa thực hiện:** một bước `$brainstorm` ngắn để chốt mục tiêu local Auth core và onboarding sau signup; sau đó `$plan` và Cook theo phê duyệt riêng. Công việc kỹ thuật đã định vị:

1. Sửa router flavor cả hai Compose, sửa propagation mã lỗi CI/tee, rồi chạy lại gateway HTTPS E2E đến đủ phase PASS.
2. Tích hợp thay đổi gateway đã kiểm chứng với main mới một cách an toàn, giữ WIP FE. Không cần kéo toàn bộ #27–#30 chỉ để test Auth core.
3. Ghép FE Auth adapter/login đang WIP và bổ sung register theo contract thật; không reuse behavior signup demo. Hoàn thiện OpenAPI `/csrf`.
4. Test browser thật trên cùng môi trường: register 201 không cookie → login 200 hoặc MFA 202→200 → me/csrf → reload → logout → old session 401; kiểm wrong/missing Origin/CSRF và duplicate/gate/rate-limit.

**Điểm quyết định hiện tại:** test giao diện/demo local **được**; coi `main` hoặc các nhánh mới là bộ FE–gateway–Auth end-to-end đã đầy đủ **chưa được**.

Sau khi ghi report/handoff, xác minh `git diff --exit-code` ở checkout gốc vẫn sạch. Chỉ hai tài liệu Scout mới được thêm; source và user WIP được giữ nguyên.

## 9. Follow-up: chỉ làm FE, chuẩn bị để nối gateway bằng cấu hình

User làm rõ: “mình chỉ làm fe thôi thì luồng fe hiện tại đã ổn chưa, phải cải thiện thêm gì để khi mà có gateway hoàn chỉnh thì có thể config vào luôn không”. Đây là phần mở rộng đánh giá FE của Scout hiện tại; không chạy lại các stage đã hoàn tất hoặc triển khai sửa lỗi.

### Đánh giá nền FE đang có

**Verified:** bản cần tiếp tục là WIP trong `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-fe-auth-session`, không phải chỉ các file đã có trên main. Baseline typecheck/build và 148 Vitest ở mục 6 là kết quả đã chạy trong lượt kiểm tra trước; không chạy lại trong follow-up này.

**Verified:** nền login cho tài khoản được cấp có đủ adapter password/MFA, cookie credentials, bootstrap me+csrf, reload/visibility/pageshow revalidation, logout, phân biệt lỗi 401/403/429/5xx/proxy, chống double-submit, stale reads và automatic POST replay. CSRF/challenge ở memory; query/component lifetime của real/demo riêng. Bằng chứng: `apps/web/src/features/auth/{api/authApi.ts,model/authSession.ts,model/AuthSessionProvider.tsx}`, `src/shared/api/httpTransport.ts`, `src/app/Providers.tsx` và các regression tests hiện có. Review R1 ngày 05/12 chấp nhận có điều kiện cho FE preparation, chưa công nhận live/accessibility đầy đủ.

### Các việc FE nên làm trước khi gateway bàn giao

| Ưu tiên | Việc FE | Evidence / kết quả cần đạt |
| --- | --- | --- |
| Cao | Hoàn thiện signup thật theo contract đã có | `authApi.types.ts:8–14` chưa có register; `App.tsx:211` còn redirect signup sang demo. Cần form/adapter/route, validation, pending/error/success và chuyển về login sau 201; không tự tạo phiên hoặc nhận role student/teacher từ form. |
| Cao | Chuẩn hóa gateway config và sửa empty URL | `.env.example` nói empty dùng browser origin, nhưng `httpTransport.ts:17` dùng `??` nên chuỗi rỗng đi vào `new URL("")` và bị reject. Thử biểu thức URL bằng Node trả `ERR_INVALID_URL`. Cần quy định rõ unset/empty/whitespace, default same-origin và báo URL sai; thêm regression cho chính boundary này. |
| Cao | Làm cấu hình dev/build/container nhất quán | `vite.config.ts` hiện chưa có dev proxy. `nginx.conf:9` cố định `http://kong:8000`; `Dockerfile:6–8` chỉ nhận ARG cho Auth flag, không có public API URL ARG hoặc runtime config loader. Cần chọn/document đường đi same-origin qua proxy hoặc public API origin trực tiếp, cấu hình upstream scheme/host/port/TLS phù hợp môi trường; không sửa gateway/backend trong FE task. |
| Trung bình | Bổ sung coverage signup và test nhận gateway thực | Test signup success, duplicate 409, registration-disabled 403, validation 400, rate 429, unavailable/malformed và ambiguous network outcome; không tự gửi lại register khi chưa rõ kết quả. Có thể làm bằng fixtures theo contract ngay. Chuẩn bị một browser smoke có target từ môi trường và không dùng `page.route` để chạy khi được bàn giao gateway; đánh dấu thiếu môi trường là chưa kiểm chứng. |
| Trung bình | Đóng các kiểm tra UX/accessibility còn mở | Review R1 C2 còn thiếu screen reader và native browser zoom; có thể kiểm phần này trước khi gateway xong. Giữ các assertions keyboard/focus/responsive đã có. |

**Contract signup đã có để FE làm độc lập:** `POST /api/v1/auth/register`; `fullName`, `email`, `password`, `confirmPassword`; tối thiểu 12 ký tự và tối đa 72 UTF-8 bytes; 201 trả account không cookie/session. `REGISTRATION_DISABLED` và `REGISTRATION_EMAIL_UNAVAILABLE` có trong contract/source tại remote main đã khảo sát. Không áp giới hạn signup mới vào login của tài khoản cũ. Bằng chứng: snapshot `main/services/auth-service/dto/request/registration.request.ts`, `controllers/admin/registration.controller.ts`, `contracts/openapi/auth-account.v1.yaml`.

**Verified:** Docker hiện build static FE tại `RUN npm run build`; các VITE flags được dùng trong `import.meta.env`. Chỉ đổi environment của container Nginx đang chạy không sửa bundle đã tạo. Cần document rõ restart dev server/rebuild cho mô hình build-time, hoặc bổ sung runtime config nếu yêu cầu vận hành thật sự là một image đổi URL không rebuild. Runtime config là lựa chọn có điều kiện, không phải bắt buộc phải thêm ngay.

**Recommendation:** thêm request deadline/recovery có kiểm chứng để UI không pending quá lâu khi gateway/network không trả lời. Với POST, timeout phải được coi là chưa biết chắc server đã xử lý hay chưa; giữ nguyên nguyên tắc không auto-replay hiện có. Đây là cải thiện UX/resilience, không phải một lỗi đã tái hiện trong runtime của lượt này.

### Đích sau đăng nhập và giới hạn của “chỉ config”

**Verified:** login hiện đi tới `/account`; chỉ hiển thị account và logout. Các route student/teacher/admin vẫn dùng DemoUser. `/me` chỉ có platformRole, không cung cấp tenant/course membership để suy ra vai trò đó. Bằng chứng: `LoginPage.tsx:12`, `AccountPage.tsx`, `authApi.types.ts:1–4`, `App.tsx:166–212`, `docs/engineering/frontend-api-map.md` trong worktree FE.

Nếu mục tiêu là Auth core cho tài khoản được cấp, nền hiện tại gần đạt mốc cấu hình và smoke test. Nếu mục tiêu gồm signup, cần hoàn thiện phần signup FE nêu trên. Nếu mục tiêu là vào workspace và dùng khóa học/upload/chat/feedback thật, còn cần adapter và state theo từng contract; một gateway URL không biến fixture thành dữ liệu thật. Có thể chuẩn bị adapter/tests cho contract đã xác minh và UI loading/empty/error/denied, nhưng không tự tạo endpoint/membership hoặc coi fixture là server authorization.

Để kết thúc một slice FE có thể nối gateway: build/typecheck/tests đạt; route signup thật không mở demo; config dev/build/container có hướng dẫn rõ; không có URL nội bộ/secrets trong bundle; fixture journey register → login/MFA → account → reload → logout đạt. Khi gateway sẵn sàng vẫn cần smoke browser thật để xác nhận cookie/Origin/CORS/CSRF và phiên bị thu hồi. Phần xác nhận này không thể thay bằng cấu hình hoặc mock tests.

Source/config không được sửa trong follow-up này; chỉ bổ sung kết quả khảo sát và khuyến nghị vào report/handoff.
