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
- `POST /api/v1/admin/tenant/owner-invitation/{id}` `{email}` cho platform admin gửi lại lời mời owner.
- Môi trường local hiện chưa đặt `SMTP_URL`/`MAIL_FROM` cho auth/tenant → mời/ownerEmail/quên mật khẩu sẽ lỗi cho tới khi cấu hình SMTP (ví dụ Mailpit cho dev); `APP_URL` phải là địa chỉ người nhận truy cập được.

## Test — PASS
`docs/reports/2026-12-23/2026-12-23-tenant-onboarding-test.md`

## Review (độc lập, vòng 1) — APPROVE WITH CONDITIONS
Báo cáo: `docs/reports/2026-12-23/2026-12-23-tenant-onboarding-review.md`. Không có Critical/High. Bảo mật/quyền riêng tư: không thấy lỗi.

## Fix sau review
- M1: thêm `POST /api/v1/admin/tenant/owner-invitation/{id}` (platform admin): phát hành lại lời mời owner cho tenant chưa có owner (409 nếu đã có), thu hồi lời mời platform cũ; route Kong + hợp đồng + test.
- M2: bù trừ bọc try/catch giữ lỗi gốc; xóa cả bản ghi audit của tenant vừa bị xóa; test giả lập SMTP từ chối người nhận `mailfail` → 5xx, không còn tenant, tạo lại cùng code thành công.
- L1: tenant được ghi trước; provision Auth và gửi mail chỉ chạy sau khi tạo tenant thành công (trùng code/quota không còn tạo tài khoản thừa).
- L2: lời mời owner do platform phát hành enqueue thông báo trong app (theo `NOTIFICATION_EVENTS_ENABLED`) giống `createInvitation`.
- L3: README/.env.example nói rõ `SET_PASSWORD_TOKEN_SECONDS` áp cho mọi token đặt mật khẩu lần đầu (kể cả tài khoản admin tạo); giá trị sai → 500.
- L4: các lô lookup chạy song song.
- L5: `ownerInvitation` có `tenantId`; `account` là trường bắt buộc (nullable) trong Membership/Enrollment/LecturerAssignment.
- L6: test thêm `account: null`, hạn `password_reset`, bù trừ, phát hành lại. Chưa có test riêng cho "Auth sập → 503".
- L7: email mời nhắc dùng "Quên mật khẩu" khi link đặt mật khẩu hết hạn.

## Review (độc lập, vòng 2) — APPROVE WITH CONDITIONS
Báo cáo: `docs/reports/2026-12-23/2026-12-23-tenant-onboarding-review-2.md`. M1, M2, L1–L3, L5, L7 đã xử lý; không có Critical/High.

## Fix sau review vòng 2
- N1/N3: `issueOwnerInvitation` provision Auth trước (Auth lỗi thì lời mời cũ vẫn hợp lệ); một transaction tăng `revision` của tenant, kiểm lại "chưa có owner", thu hồi lời mời platform cũ rồi tạo mới; `acceptInvitation` chặn lời mời owner của platform khi tenant đã có owner (409). Test: 2 lần phát hành lại đồng thời → 1 pending; mutation chốt accept.
- N2: hợp đồng không còn bắt buộc `account` (chỉ có ở members/list, students, course detail; không có ở members/add, role, assign-lecturer, enroll — ghi trong schema `Account`).
- N4: ghi log (tenant id, loại lỗi) khi bù trừ lỗi.
- N5: thông báo trong app chỉ enqueue sau khi gửi mail thành công (giống `createInvitation`).
- N6: lookup tối đa 4 lô song song.
- N7: phát hành lại cho tenant không `active` → 409.
- N8: JSDoc về đúng `tenantEdit`; mô tả accept trong hợp đồng nêu cả `owner-invitation/{id}`.
- Còn lại (không chặn): chưa có test riêng "Auth sập → 503" và > 100 id.

## Review (độc lập, vòng 3) — APPROVE
Báo cáo: `docs/reports/2026-12-23/2026-12-23-tenant-onboarding-review-3.md`. N1–N8 đã xử lý; không còn Critical/High/Medium. Reviewer xác nhận reissue/accept/đổi trạng thái tuần tự hóa qua xung đột ghi trên document tenant (`withTransaction` thử lại).
Chấp nhận (Low, không sửa):
- Gửi mail lỗi khi phát hành lại: lời mời cũ đã bị thu hồi trong transaction → không còn lời mời pending; platform admin phát hành lại lần nữa.
- Hai lần phát hành lại đồng thời: bên thua vẫn có thể gửi mail với token đã bị thu hồi (link trả 403); không ảnh hưởng bảo mật.
- Test 409 chưa kiểm nội dung lỗi; test đồng thời chỉ yêu cầu ít nhất một 200.

## Bổ sung sau APPROVE (yêu cầu người dùng: "chưa qua kong thì sao gọi được, bổ sung nhé")
- Kong: route `tenant-management-reads` cho `GET my-tenants`, `{tenantId}/detail`, `list`, `detail/{id}`, `stats/{id}`; hợp đồng thêm 5 operation (30); test gateway/platform cập nhật. Kiểm chứng qua Kong thật tạm (xem báo cáo test).
- Merge `main` có #115 (mục 1.3 do nhánh FE làm): giữ `lookup-many`/`withAccounts` của #115 (không lỗi danh sách khi Auth không trả lời; giảng viên chỉ có `fullName`); bỏ bản trùng của nhánh này (route Joi, `getAccounts`, làm giàu trong service, stub test). Hợp đồng dùng `AccountSummary`/`AccountName` của #115; README auth và test onboarding chỉnh theo.
- Phần còn lại của PR: mục 1.4 (email mời, `SET_PASSWORD_TOKEN_SECONDS`), mục 1.5 (`ownerEmail`, `owner-invitation`), route đọc Kong.

## Review (độc lập, vòng 4) — APPROVE WITH CONDITIONS → đã sửa
Báo cáo: `docs/reports/2026-12-23/2026-12-23-tenant-onboarding-review-4.md`.
- F1 (Medium): `my-tenants` và `{tenantId}/detail` (mới mở qua Kong) trả document tenant thô cho mọi thành viên → thêm `memberTenantView`: chỉ `_id, name, code, domain, description, logo, status, createdAt, updatedAt, role`; `plan`/`quota` hiệu lực chỉ cho owner/admin; không trả `quotaOverrides`, `createdBy`, `search`, `revision`, `deleted`… Hợp đồng: schema `MemberTenant`, bỏ câu "Same data as /api/v1/tenants". FE chưa gọi hai route này.
- F2: `TenantStats` có `tenant`; `byRole`/`byStatus` là mảng `[{_id, count}]`.
- F3: `list` mặc định 10 bản ghi.
- F4: fixture giảng viên tên "Onb Lecturer" → test kiểm `{fullName}` không email.

## Review (độc lập, vòng 5) — APPROVE WITH CONDITIONS → điều kiện đã xử lý
Báo cáo: `docs/reports/2026-12-23/2026-12-23-tenant-onboarding-review-5.md`. F1, F2, F4 đã giải quyết; F3 còn lại (tham số `limit` của `list` mặc định 20 trong hợp đồng) → `list` dùng tham số `courseLimit` (mặc định 10). S1: `TenantStats.tenant` trỏ `Tenant`. S2: test so đúng tập khóa của member view cho student.
Ghi nhận để làm sau (có từ trước nhánh này): `PATCH {tenantId}/settings` trả document tenant thô cho owner; FE đang đọc phản hồi này nên không đổi trong PR này.
Kiểm lại: gateway/scope 24/24, `test:platform` 16/16, scope check OK.
