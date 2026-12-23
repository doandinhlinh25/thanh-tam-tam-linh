# Handoff: Đưa người dùng vào tổ chức (mục 1.3–1.5)

- Task ID: `2026-12-23-tenant-onboarding`
- Plan: `docs/plans/2026-12-23/tenant-onboarding.md` (APPROVED). Chỉ BE; không sửa `apps/web`.
- Nhánh `feat/tenant-onboarding`, đã merge `origin/main` @ `96aff71` (#98)

## Cook
- Auth: `POST /internal/account/lookup-many`; `SET_PASSWORD_TOKEN_SECONDS` (mặc định 24h) cho `set_password`; README, `.env.example`.
- Tenant: `AuthClient.getAccounts` + `withAccounts`; `account` trong members/list, students, lecturers (student chỉ thấy tên giảng viên); email mời mô tả rõ; `createTenantWithOwner` + `ownerEmail` (xor `ownerId`), lời mời `tenant_owner` `platformIssued`; accept bỏ kiểm tra người mời cho lời mời đó; bù trừ khi gửi mail lỗi.
- Hợp đồng `tenant-management.v1.yaml` cập nhật; test `test/platform.integration.ts` (test mới dùng tài khoản riêng); stub `getAccounts` trong `services/tenant-service/test/internal.integration.test.ts`; pin CI (`tenant.service.ts`, hợp đồng).
- Lệch plan: thêm stub trong `internal.integration.test.ts` (test cũ stub Auth); FE #98 đã merge vào `main` trước khi review — thay đổi BE chỉ cộng thêm trường.

## Ghi chú cho FE
- `members/list`, `courses/{id}/students`, `courses/detail/{id}.lecturers[]` có `account: {fullName, email} | null` (student chỉ có `fullName` cho lecturer).
- `POST /api/v1/admin/tenant/create` nhận `ownerEmail`; response có `ownerInvitation` khi dùng.
- Email đặt mật khẩu giờ hết hạn sau 24 giờ (cấu hình `SET_PASSWORD_TOKEN_SECONDS`).

## Test — PASS
`docs/reports/2026-12-23/2026-12-23-tenant-onboarding-test.md`

## Review
(chờ reviewer độc lập)
