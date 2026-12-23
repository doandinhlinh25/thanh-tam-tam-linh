# Handoff: Hợp đồng + test gateway cho route quản trị Tenant (mục 1)

- Task ID: `2026-12-23-tenant-management-contract`
- Plan: `docs/plans/2026-12-23/tenant-management-contract.md` (APPROVED). Chỉ BE; chưa đụng 1.3–1.5.
- Baseline: `origin/main` @ `40e37cc`; nhánh `docs/tenant-management-contract`

## Cook
- `contracts/openapi/tenant-management.v1.yaml`: 24 operation `/api/v1/admin/tenant/*` đi qua Kong (#107), đúng method của tenant-service.
- `test/gateway-tenant-course-config.test.js`: test hợp đồng ↔ Kong ↔ route Express.
- Pin hợp đồng mới trong `check-auth-scope.sh` + hash trong `auth-features.yml`.

## Phát hiện cho FE / các nhóm
- Body JSON **chạy được** (ghi chú "JSON cũng 400" trong handoff FE không đúng); chỉ form-urlencoded bị 400. Multipart gửi `quota` lồng bằng khóa dạng `quota[maxUsers]` (đã tái hiện).
- Luồng mời đã có phía BE: email trỏ `{APP_URL}/accept-invitation#token=<token>`; FE đọc fragment rồi POST `invitations/accept`; Auth tự provision tài khoản cho email chưa có; email phiên phải khớp lời mời. Khi provision tài khoản mới, Auth gửi email đặt mật khẩu (`services/auth-service/services/auth.service.ts`). Còn cần chốt phía sản phẩm/FE (1.4): trang `/accept-invitation` và thứ tự đặt mật khẩu → đăng nhập → nhận lời mời. Lưu ý: tài khoản vừa provision chưa `active` nên `members/add`/`ownerId` trả 404 cho tới khi người đó đặt mật khẩu.
- Danh sách thành viên chỉ trả `userId`, `search` chỉ khớp `userId` → FE không hiển thị được tên/email (liên quan 1.3).
- Route đọc `my-tenants`, `{tenantId}/detail`, `list`, `detail/{id}`, `stats/{id}` và `account-admin` không đi qua Kong.
- Kong regex của #107 rộng hơn route thật (DELETE trên route tenant, `settings` không có tenantId, GET trên `members/add|role|revoke`…) → backend trả 404; đề xuất nhóm Gateway thu hẹp.

## Test — PASS
`docs/reports/2026-12-23/2026-12-23-tenant-management-contract-test.md`

## Review (độc lập) — APPROVE WITH CONDITIONS
Báo cáo: `docs/reports/2026-12-23/2026-12-23-tenant-management-contract-review.md`. Không có Critical/High. Reviewer phát lại regex Kong trên mọi route Express: đúng 24 route đi qua `tenant-management-service`, trùng 24 operation của hợp đồng.

## Fix sau review
- M1: thêm 503 cho mọi operation (mọi request gọi Auth kiểm phiên; createTenant/addMember gọi lookup).
- M2: `acceptInvitation` — token lạ/đã dùng/hết hạn/bị thu hồi, email lệch, tenant không hoạt động, người mời mất quyền → 403; 409 chỉ khi đã là thành viên, accept đồng thời, hoặc vượt quota; bỏ 404.
- L1: E503 chỉ còn Auth; thêm 500 (lỗi gửi mail/cấu hình) cho mọi operation.
- L2: thêm 413 (JSON > 32 KB) cho operation có body.
- L3: bỏ khẳng định sai "quota chỉ gửi bằng JSON" — đã tái hiện multipart `quota[maxUsers]` → object lồng, 200.
- L4: `limit` của danh sách môn học mặc định 10.
- L5: listCourses (lecturer chỉ thấy môn được phân công, student chỉ môn đã ghi danh, status buộc active); getCourse/listCourseStudents trả 403 cho môn thiếu/đã xóa; students yêu cầu lecturer được phân công và môn active.
- L6: `Tenant.domain`, `Tenant.logo` nullable.
- L7: ghi quy tắc tenant_admin (không cấp/quản lý/mời/gửi lại owner/admin → 403), owner cuối → 409, tạo lời mời thu hồi lời mời pending cũ cùng email, resend giới hạn theo IP dùng chung bộ đếm, tài khoản Auth phải `active` (404).
- S1: ghi email đặt mật khẩu của Auth vào phát hiện 1.4.
- T1: test kiểm chiều ngược (route Express Kong mở phải có trong hợp đồng), GET không có Origin, `index.route.ts` gắn 3 router sau `verifyOrigin, verifyToken, verifyCsrf`. Mutation: xóa một operation khỏi hợp đồng → test fail.
- Ngoài phạm vi (hành vi có sẵn, báo nhóm Tenant): tạo/gửi lại lời mời thu hồi lời mời pending cũ trong transaction; nếu provision/mail sau đó lỗi chỉ lời mời mới bị rollback, lời mời cũ vẫn bị thu hồi.
