# Gateway và luồng Auth — Scout 2026-12-05

## 1. Yêu cầu và phạm vi

“rebase lại dự án và xem đã có gateway và luồng đăng nhập đăng ký hoàn thiện chưa”.

Rebase được thực hiện riêng theo yêu cầu. Sau đó chỉ khảo sát, không triển khai tính năng, không sửa frontend, không push hoặc merge. Áp dụng `.agents/skills/scout/SKILL.md` và hướng dẫn root `AGENTS.md`; mô tả frontend trống trong AGENTS đã lỗi thời so với source hiện tại.

## 2. Tổng quan và kết luận

**Verified: đã có cấu hình gateway, nhưng luồng đăng nhập/đăng ký thật xuyên suốt frontend → gateway → backend chưa hoàn thiện.** Frontend React/Vite đang là demo; Auth backend đã có đăng nhập và quản lý phiên thật. Gateway Kong/OPA vẫn là khung cấu hình, chưa route API Auth thật. Không xác nhận runtime Docker hoặc production readiness.

## 3. Git và rebase

- Fetch trực tiếp `origin/main` thành công; base mới: `365ca45a34c609962f05836fb3ecd0b0118258b4`.
- Nhánh ban đầu `feat/duy-tam-actor-session-handoff-20261130` tại `47c5ae57e0c6f2a96c09e08118b0f49f026f61d8` được giữ nguyên.
- Nhánh kiểm tra mới: `audit/duy-tam-gateway-auth-20261205`.
- Worktree: `D:/SoftwareEngeering/duy-tam-gateway-auth-audit`.
- Rebase thành công, HEAD `b51c955bcb6d94c030f799adb60d84ca706a318a`.
- Bảy conflict được xử lý, giữ phần handoff Actor/Session; giữ package.json của main và khóa MFA sinh ngẫu nhiên trong integration fixture của main.
- `git diff --exit-code origin/main -- apps/web infrastructure/gateway services/auth-service/services/auth.service.ts services/auth-service/routes/admin/account.route.ts` trả exit 0. Những phần chính được khảo sát giống main.
- Không rewrite nhánh đã publish, không thay đổi main/Linh hay remote. Trước khi viết báo cáo, worktree sạch.

## 4. Các thành phần đã xác minh

| Phần | Hiện trạng | Bằng chứng |
| --- | --- | --- |
| Gateway | Có Kong DB-less, custom plugin OPA và compose | `infrastructure/gateway/compose.yaml`, `kong/kong.yml`, `README.md` |
| Route đăng nhập tại gateway | Route `/api/identity/auth` đi identity-service; chưa khai báo route `/api/v1/auth` đến auth-service | `infrastructure/gateway/kong/kong.yml` |
| Identity service | Entry point chỉ đăng ký health và error handler; chưa có route đăng nhập/đăng ký | `services/identity-service/index.ts`, `routes/health.route.ts` |
| Gateway authorization | Policy hiện tại mặc định từ chối, không có rule allow; cấu hình Kong chưa có plugin authentication cung cấp consumer cho OPA | `infrastructure/gateway/opa/policies/authz.rego`, `kong/kong.yml`, plugin `handler.lua` |
| Auth backend | Có login, MFA HTTP 202, cookie JWT tokenAdmin HttpOnly, logout thu hồi session, me/CSRF, reset/đổi mật khẩu, session/profile/email/MFA/history | `services/auth-service/app.ts`, `routes/admin/account.route.ts`, `controllers/admin/account.controller.ts`, `services/auth.service.ts` |
| Đăng ký công khai | Chưa thấy endpoint signup/register trong router và service Auth hiện tại | `services/auth-service/routes/admin/account.route.ts`; tìm kiếm `register|signup|sign-up` trong routes/controllers/services chỉ thấy hàm đăng ký health |
| Frontend đăng nhập | So email/mật khẩu với demoAccounts trong bộ nhớ, không gọi Auth API | `apps/web/src/features/auth/components/AuthPage.tsx:41` |
| Frontend đăng ký | Sinh DemoUser và gọi onSignup; không gửi dữ liệu lên server, không lưu tài khoản | `apps/web/src/features/auth/components/AuthPage.tsx:78` |
| Frontend phiên/đăng xuất | React state DemoUser, logout xóa state và query cache; không gọi logout backend, không khôi phục phiên qua me | `apps/web/src/app/App.tsx:163` |
| Web E2E hiện có | Các smoke case kiểm tra demo, không chứng minh đăng ký/đăng nhập thật qua gateway | `apps/web/e2e/demo.smoke.spec.ts` |

## 5. Mẫu hiện có cần tái sử dụng

Auth gắn router ở `/api/v1/auth` và alias admin. Giữ xác thực JWT cùng session ở backend, cookie HttpOnly, kiểm tra Origin và CSRF theo router; không cấp quyền theo vai trò frontend tự chọn. Khi nối client cần hỗ trợ nhánh MFA HTTP 202 trước khi coi đăng nhập thành công. Gateway phải đưa request tới đúng service và giữ contract cookie/CSRF/CORS phù hợp.

## 6. Kiểm tra và giới hạn

- Đã xác minh fetch/rebase, Git diff và đọc entry point, router, controller/service, Kong route, policy, frontend auth/session và smoke test.
- Có workflow `.github/workflows/auth-features.yml` và `document-r1.yml`; chưa kiểm chứng kết quả CI của HEAD mới trong lần khảo sát này.
- Root scripts build/typecheck/test bao phủ Node workspaces; web có scripts riêng trong `apps/web/package.json`.
- Chưa chạy lại build, integration hoặc E2E. Không cài dependency trong giai đoạn Scout.
- `Get-Command docker,node,npm` tìm thấy Node/npm, không tìm thấy Docker trong PATH. Chưa thể xác minh stack Docker và hành trình thật qua gateway ở môi trường hiện tại. Không suy diễn điều này thành không tồn tại Docker ở môi trường khác.
- Các test Auth integration trong repository là bằng chứng có test source, không phải kết quả chạy mới.

## 7. Phần còn thiếu và quyết định

1. Route gateway tới Auth thật; quyết định vai trò identity-service và nguồn authenticated identity cho OPA. Không tắt deny-all để bỏ qua xác thực.
2. Contract đăng ký thật: email/name/password, trạng thái xác minh, chính sách tenant/membership và chống tự nâng quyền teacher/admin.
3. Backend đăng ký, kiểm tra email trùng và lưu tài khoản an toàn theo contract đã duyệt.
4. Nối frontend login/signup/me/logout và MFA vào API; việc này cần yêu cầu riêng vì hiện người dùng muốn giữ nguyên toàn bộ frontend. Chỉ bổ sung backend sẽ không biến giao diện demo hiện tại thành luồng đăng nhập thật.
5. E2E frontend → gateway → Auth/Tenant với đăng ký, đăng nhập sai/đúng, MFA, reload, logout/revoke, tenant và CSRF/Origin; xác nhận CI trên đúng HEAD trước khi kết luận hoàn thiện.

Unknown: cấu hình deploy ngoài repository và runtime hiện tại. Không có bằng chứng để khẳng định hệ thống đang chạy ngoài repo đã nối gateway thành công.

## 8. Bước tiếp theo

Lập kế hoạch phần backend/gateway trước; thống nhất contract đăng ký và trách nhiệm identity/auth/OPA. Frontend giữ nguyên cho tới khi được cho phép tích hợp. Không bắt đầu triển khai trong lần khảo sát này.
