# Auth public registration — implementation và kiểm chứng local

- Ngày: 2026-12-05.
- Kế hoạch đã được duy-tam duyệt: `docs/plans/2026-12-05/auth-public-registration.md`.
- Nhánh mới: `feat/duy-tam-auth-registration-20261205`.
- Nền: `b51c955bcb6d94c030f799adb60d84ca706a318a`; code hiện ở working tree, chưa commit hoặc push.
- Phạm vi: Auth backend, contract, tests, docs và CI allowlist; không thay frontend/gateway/Tenant source.

## Hành vi đã triển khai

`POST /api/v1/auth/register` và alias `/admin/account/register` nhận fullName, email,
password, confirmPassword. Guard Origin được giữ trước gate. Đăng ký mặc định đóng;
chỉ AUTH_REGISTRATION_ENABLED=true mới mở. Giới hạn 5 request/IP và normalized
email/900 giây, kể cả request sai validation; lỗi rate limit giữ Retry-After.

DTO từ chối trường thừa và byte limit của bcrypt; service validate lại rồi chặn
email hiện có và email Super Admin. Password được hash bằng helper hiện tại.
Repository chỉ tạo mới, không upsert/overwrite/resurrect. Unique email index xử lý
race; account và success audit cùng transaction. Lỗi audit rollback cả account.

Tài khoản mới platformRole=user, status=active, emailVerifiedAt=null, authVersion=0,
deleted=false. Public response HTTP 201 chỉ chứa account allowlist, không token,
cookie, CSRF, hash hoặc security state. Không tự tạo membership hoặc session.
Login/logout/MFA/revocation vẫn theo các API hiện có; account chưa có membership
không có quyền document:upload hoặc chat:ask trên course đang tồn tại.

Migration readiness có dry-run/apply, kiểm tra replica set/canonical email/collision
và unique index non-partial/non-sparse. Apply chỉ tạo index thiếu; không sửa account.
Không chạy migration trên database thật trong lượt này.

## Files theo kế hoạch

- T1: `contracts/openapi/auth-account.v1.yaml`, `contracts/examples/auth-registration.v1.json`.
- T2: `services/auth-service/configs/registration.config.ts`, `dto/request/registration.request.ts`.
- T3: `dto/response/registration.response.ts`, `repositories/registration.repository.ts`, `services/registration.service.ts` trong Auth.
- T4: `controllers/admin/registration.controller.ts`, `routes/admin/account.route.ts` trong Auth.
- T5: migration `20261205-registration-email-readiness.mjs`, `database/auth-models.md` trong Auth.
- T6: hai test files hiện có của Auth và `test/auth-features.integration.ts`.
- T7: Auth README/.env.example, CI allowlist và handoff.
- T8: checks local và báo cáo này. Review độc lập chưa diễn ra, không tự đánh dấu đã review độc lập.

## Kiểm tra thực tế

`npm ci --no-audit --no-fund` cài đúng lockfile; không có dependency/version mới.
Build shared packages là prerequisite cho typecheck trên worktree mới.

| Command/check | Kết quả |
| --- | --- |
| npm test | PASS, bao gồm npm run build và 78 test |
| Root node test files | 11/11 |
| packages/common và packages/http tests | 4/4 và 1/1 |
| Platform Auth/Tenant integration | 15/15 |
| Auth feature/unit/security/integration | 39/39 |
| Actor Delegation integration | 8/8 |
| npm run typecheck | PASS sau build |
| npm run typecheck --workspace @saas/auth-service | PASS sau chỉnh format cuối |
| Parse OpenAPI + internal refs, JSON examples, email example và workflow YAML | PASS |
| git diff --check | PASS |
| git diff --exit-code HEAD -- apps/web package-lock.json services/tenant-service infrastructure/gateway | PASS, không có diff |

Mongo integration dùng MongoDB 7.0.24 replica set tạm và HTTP app/service thật.
Database migration readiness được chạy trên database tạm riêng, gồm missing index,
dry-run, apply và collision không đổi account data. Test mới kiểm chứng chuẩn hóa,
UTF-8 boundary, spoofed role/permissions, duplicate/race, reserved/deleted/inactive
email, gate/Origin/rate limit, transaction rollback và full API session lifecycle.

Các lỗi trong quá trình kiểm tra đã xử lý: typecheck chạy trước shared build bị
thiếu dist; một test mới dùng courseId chưa được tạo dẫn đến 400, đã thay bằng
tenant/course thật và xác minh 403 theo ACL. Sau đó npm test hoàn tất exit 0.
Không dùng kết quả thất bại ban đầu để kết luận tính năng đạt.

## Tương thích, giới hạn và rollout

- Giữ nguyên frontend demo và API cũ; chưa có hành trình browser → gateway → Auth.
- Chưa triển khai email verification: việc đăng ký không chứng minh sở hữu email.
- HTTP 409 cho biết email không sẵn sàng nhưng không lộ loại/trạng thái tài khoản.
- .env.example thêm tên gate, không đưa secret hoặc .env thật vào Git.
- Gate vẫn mặc định đóng; chưa cấu hình production, chạy CI remote hoặc deploy.
- Trước khi mở gate: xác minh migration/index và canonical data trong maintenance
  window, pause các account writers, cấu hình trusted proxy/IP đúng môi trường,
  kiểm chứng staging và được phê duyệt rollout. Không tắt Origin/CSRF để tích hợp.
- Rollback bằng đóng gate, giữ accounts/audit/index/session hiện có.
- Chưa có reviewer độc lập. Lần kiểm tra này là local implementation verification.
- Không commit, push, mở PR hoặc thay nhánh của thành viên khác.
