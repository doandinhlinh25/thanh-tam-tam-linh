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

## Public Tenant/course reads v1 — direct service

PR 2A bổ sung bốn API đọc dưới đây. Contract/handler direct-service và service gateway entries đã được cấu hình, kiểm thử qua fixture Auth/Tenant/Kong HTTPS trong PR 2B. Chưa có nghĩa production deployment hoặc browser/SameSite đã được xác minh; FE adapter/live activation vẫn thuộc PR riêng.

| GET path | `data` trong shared `ApiResponse` | Query |
| --- | --- | --- |
| `/api/v1/tenants` | `{ tenants, pagination }` | `page`, `limit` |
| `/api/v1/tenants/{tenantId}` | `{ tenant }` | Không có |
| `/api/v1/tenants/{tenantId}/courses` | `{ courses, pagination }` | `page`, `limit`, `search`, `status` |
| `/api/v1/tenants/{tenantId}/courses/{courseId}` | `{ course }` | Không có |

Xem [OpenAPI v1](../../contracts/openapi/tenant-course.v1.yaml),
[JSON examples](../../contracts/examples/tenant-course.v1.json) và
[quyết định boundary](../../docs/decisions/0002-public-tenant-course-read-boundary.md).
Response mới dùng `{ successful, data, error }`; API `/admin/tenant` giữ response legacy.

GET/HEAD cần cookie `tokenAdmin` được Auth xác minh trực tiếp. Chỉ tenant active,
chưa xóa và membership hiện tại active/chưa xóa được đọc. Owner/admin đọc course
chưa xóa trong tenant; lecturer chỉ course active có assignment; student chỉ course
active có enrollment active. Platform admin không bypass membership. Role trả theo
từng tenant, không lấy từ `X-User-Id`, `X-Tenant-Id`, `X-Role` hoặc body.

Tenant DTO chỉ có `id`, `code`, `name`, `description`, `status`, `role`, `createdAt`,
`updatedAt`. Course DTO thay `role` bằng `tenantId`. ID trả lowercase 24 hex,
timestamp UTC ISO 8601; không trả raw Mongo metadata, danh sách người khác,
quota/plan hay metrics. Metadata này không cấp thêm quyền Chat, upload hoặc ghi.

Pagination mặc định `page=1`, `limit=20`; page tối đa 1,000,000, limit tối đa 100.
`pagination` gồm `page`, `limit`, `total`, `totalPages`; total đã lọc quyền trước
phân trang, trang vượt cuối trả empty 200. Sort `createdAt DESC, id DESC`, không
cam kết snapshot giữa các request. Course search trim tối đa 100 ký tự và tìm
literal name/code; status `active|draft|archived` giao với quyền hiện tại. Unknown,
duplicate, array/operator query, ID sai và body GET/HEAD bị 400 sau authentication.

| HTTP | `error.errorCode` | Client handling |
| --- | --- | --- |
| 400 | `VALIDATION_FAILED` | Sửa request theo fieldErrors, không echo raw input |
| 401 | `SESSION_INVALID` | Thiếu session hoặc Auth xác nhận session không hợp lệ |
| 404 | `RESOURCE_NOT_FOUND` | Scoped resource không tồn tại hoặc không được phép; cùng safe body |
| 405 | `METHOD_NOT_ALLOWED` | Direct-service method ngoài GET/HEAD/OPTIONS; không ghi dữ liệu |
| 503 | `AUTH_SERVICE_UNAVAILABLE`, `AUTH_SERVICE_CREDENTIAL_INVALID`, `AUTH_RESPONSE_INVALID`, `DEPENDENCY_UNAVAILABLE` | Lỗi dependency; không biến thành logout hay empty success |
| 500 | `INTERNAL_ERROR` | Lỗi đã sanitize, không trả stack hoặc DB details |

HEAD áp dụng cùng session/ACL/status/headers như GET, không body. OPTIONS trả 204,
không introspect/query DB; origin cấu hình mới nhận credentialed CORS cho
GET/HEAD/OPTIONS. Các response này có `Cache-Control: no-store`, không Set-Cookie.
Router chỉ nhận đúng bốn shapes, không chặn dashboard, admin hay internal routes.
Các reads mới bỏ qua `If-None-Match` và `If-Modified-Since`: verified success vẫn
trả 200 (GET có shared envelope, HEAD không body), không dùng implicit 304.

Mỗi request đọc snapshot Tenant, kiểm Auth lần nữa rồi đọc snapshot mới toàn bộ
rows/count trước trả. Session/actor binding phải giữ nguyên. Không có transaction
atomic xuyên Auth/Tenant; revoke sau lần kiểm cuối không thu hồi bytes đã trả,
request kế tiếp luôn kiểm lại. Ngân sách xử lý 8s, từng Auth call tối đa 3s và
Mongo theo phần ngân sách còn lại; driver/network cleanup có thể tăng latency,
không coi đây là SLA production. Query explain trên fixture 304 courses đã kiểm
rows/count bounded; chưa chứng minh hiệu năng trên dữ liệu thật.

Từ root sau `npm ci` và build, chạy `npm run test:tenant-course`: boundary unit →
Mongo policy/race/timeout → spawned Auth/Tenant/Mongo HTTP, tuần tự; hai suite có
DB dùng replica set riêng. `npm test` đã bao gồm lệnh này và build các Node workspaces lần
lượt. Fixture chỉ quản lý DB/process/temp directory của chính nó.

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
