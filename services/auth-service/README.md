# Auth service

Workspace thuộc project saas-platform, dùng Express, TypeScript, MongoDB/Mongoose. Login/logout JWT theo nhánh duy-tam.

## Chạy local

1. Dùng Node.js 22+, chạy npm ci và npm run build tại thư mục gốc repository.
2. Sao chép services/auth-service/.env.example thành .env trong cùng thư mục và điền cấu hình.
3. Chạy npm run start --workspace @saas/auth-service (mặc định cổng 4001).
4. Kiểm tra biên dịch bằng npm run build --workspace @saas/auth-service.

JWT_SECRET và AUTH_TENANT_TOKEN cần ít nhất 32 ký tự; AUTH_TENANT_TOKEN phải giống cấu hình Tenant. Điền ALLOWED_ORIGINS và APP_URL theo frontend. Super Admin dùng SUPER_ADMIN_ID (24 ký tự hex), SUPER_ADMIN_EMAIL, SUPER_ADMIN_PASSWORD; không cần document tài khoản MongoDB.

Login/logout dùng JWT HS256 trong cookie HttpOnly tokenAdmin, mặc định 1 ngày hoặc 7 ngày khi ghi nhớ. Logout xóa cookie; bản sao JWT vẫn còn hiệu lực đến khi hết hạn. Đổi/reset mật khẩu thành công vô hiệu JWT cũ. Yêu cầu quên mật khẩu không thu hồi JWT. Tài khoản initial kích hoạt bằng email; tài khoản active không nhận lại email thiết lập mật khẩu khi được mời vào tenant.

Các API browser có prefix /admin/account hoặc /api/v1/auth. Thao tác ghi cần Origin hợp lệ; các thao tác được bảo vệ cần X-CSRF-Token lấy từ login hoặc GET /admin/account/csrf. API quản lý tài khoản dùng /admin/account-admin. API nội bộ /internal cần credential service; không công khai qua gateway.

MongoDB standalone dùng được cho login/logout; nghiệp vụ dùng transaction như đổi/reset mật khẩu và cập nhật tài khoản cần replica set hoặc Atlas. SMTP_URL và MAIL_FROM cần được điền để gửi email. Database của Auth tách riêng database Tenant.

.env là file riêng tư, đã được gitignore. Chỉ .env.example được commit.

## Actor Delegation

Auth cấp opaque reference ngắn hạn cho Chat tại `POST /internal/actor-delegations`, ràng buộc
actor/tenant/course/chat:ask từ JWT và CSRF gốc. Chỉ Chat credential được cấp/thu hồi;
chỉ Tenant credential được introspect. Retrieval/Document không nhận JWT_SECRET hoặc cookie browser.
Feature mặc định tắt; cấu hình ACTOR_DELEGATION_ENABLED, CHAT_SERVICE_TOKEN và tùy chọn
AUTH_ACTOR_DELEGATION_TTL_SECONDS ngoài Git. Reference có hash/TTL/revoke trong DB Auth,
không phải quyền course cache. Main logout chỉ xóa cookie; phải revoke rõ ràng khi hoàn tất/hủy.
Xem [contract/runbook](../../docs/architecture/actor-delegation-v1.md) và
[OpenAPI](../../contracts/openapi/actor-delegation.v1.yaml). Không import PR17 hoặc deploy production trong thay đổi này.
