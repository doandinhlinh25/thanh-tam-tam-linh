# Tenant service

Workspace thuộc project saas-platform, dùng Express, TypeScript, MongoDB/Mongoose. Quản lý tenant, thành viên, lời mời, course và quota.

## Chạy local

1. Dùng Node.js 22+, chạy npm ci và npm run build tại thư mục gốc repository.
2. Sao chép services/tenant-service/.env.example thành .env trong cùng thư mục và điền cấu hình.
3. Khởi động Auth trước, sau đó chạy npm run start --workspace @saas/tenant-service (mặc định cổng 4002).
4. Kiểm tra biên dịch bằng npm run build --workspace @saas/tenant-service.

MongoDB cần replica set hoặc Atlas để dùng transaction. MONGODB_URI phải trỏ tới database riêng của Tenant. AUTH_SERVICE_URL trỏ tới Auth; AUTH_TENANT_TOKEN phải giống Auth và dài ít nhất 32 ký tự. Không sao chép JWT_SECRET hoặc mật khẩu Super Admin sang Tenant.

Điền ALLOWED_ORIGINS và APP_URL theo frontend; SMTP_URL và MAIL_FROM dùng để gửi lời mời. DOCUMENT_SERVICE_TOKEN và CHAT_SERVICE_TOKEN là credential riêng cho các API nội bộ tương ứng.

API quản trị dùng prefix /admin/tenant. Danh tính lấy qua Auth; quyền trong tenant lấy từ membership. Browser gửi cookie tokenAdmin, Origin hợp lệ và X-CSRF-Token cho thao tác ghi. Tài khoản platform admin không tự động có quyền truy cập course của tenant.

Thành viên và lời mời đang chờ còn hạn được kiểm tra theo maxUsers; quota được kiểm tra lại khi nhận lời mời. Owner cuối cùng được bảo vệ. Course và quota chat có transaction để xử lý yêu cầu đồng thời; requestId tránh trừ quota hai lần khi retry. API nội bộ /internal chỉ dành cho service được cấp credential.

Auth nằm trong services/auth-service của cùng repository. Cài dependencies và build cả project từ thư mục gốc; không cần ghép nhánh để chạy hai service.

.env là file riêng tư, đã được gitignore. Chỉ .env.example được commit.

## Cookie-free actor checks

`POST /internal/authorization/actor-delegation` nhận service bearer Retrieval/Document,
`X-Actor-Delegation` và body tenantId/courseId/action=chat:ask; không cần hoặc forward Cookie.
Actor lấy từ Auth, audience từ credential caller, sau đó dùng nguyên CourseService.canAccessCourse.
Mỗi lần kiểm tra đọc lại quyền hiện tại; không cache kết quả cho phép và không cấp quyền từ userId/header.
Bật ACTOR_DELEGATION_ENABLED và cung cấp RETRIEVAL_SERVICE_TOKEN riêng; bốn service credentials phải khác nhau.
Xem [ma trận credential/errors và hướng dẫn tích hợp](../../docs/architecture/actor-delegation-v1.md),
[OpenAPI](../../contracts/openapi/actor-delegation.v1.yaml) và [JSON mẫu](../../contracts/examples/actor-delegation.v1.json).

## Scoped dashboard and reporting

`DASHBOARD_ENABLED` defaults closed. Dashboard composes Document/Chat APIs using
short-lived management proofs and current Tenant/CourseService permissions;
partial responses contain unavailable/null sections. Internal reporting checks
never trust browser actor IDs. Configure the Auth/Chat/Document URLs and separate
credentials documented in the [operations guide](../../docs/architecture/backend-operations-v1.md).
Contracts: [dashboard](../../contracts/openapi/dashboard.v1.yaml) and
[reporting authorization](../../contracts/openapi/reporting-authorization.v1.yaml).

Document-only `POST /internal/authorization/personal-documents` resolves verified
user/active selected tenant for the private library. Optional courseId uses current
course:read for a label; it never shares the owner's file. Existing Chat context
credential policy is unchanged. See [private library contract](../../contracts/openapi/personal-documents.v1.yaml)
and [privacy/identity guide](../../docs/architecture/personal-document-library-v1.md).
