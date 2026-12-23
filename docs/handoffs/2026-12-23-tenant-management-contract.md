# Handoff: Hợp đồng + test gateway cho route quản trị Tenant (mục 1)

- Task ID: `2026-12-23-tenant-management-contract`
- Plan: `docs/plans/2026-12-23/tenant-management-contract.md` (APPROVED). Chỉ BE; chưa đụng 1.3–1.5.
- Baseline: `origin/main` @ `40e37cc`; nhánh `docs/tenant-management-contract`

## Cook
- `contracts/openapi/tenant-management.v1.yaml`: 24 operation `/api/v1/admin/tenant/*` đi qua Kong (#107), đúng method của tenant-service.
- `test/gateway-tenant-course-config.test.js`: test hợp đồng ↔ Kong ↔ route Express.
- Pin hợp đồng mới trong `check-auth-scope.sh` + hash trong `auth-features.yml`.

## Phát hiện cho FE / các nhóm
- Body JSON **chạy được** (ghi chú "JSON cũng 400" trong handoff FE không đúng); chỉ form-urlencoded bị 400. `quota` lồng chỉ gửi được bằng JSON.
- Luồng mời đã có phía BE: email trỏ `{APP_URL}/accept-invitation#token=<token>`; FE đọc fragment rồi POST `invitations/accept`; Auth tự provision tài khoản cho email chưa có; email phiên phải khớp lời mời. Còn cần chốt phía sản phẩm/FE (1.4): trang đó, và người mới đặt mật khẩu thế nào.
- Danh sách thành viên chỉ trả `userId`, `search` chỉ khớp `userId` → FE không hiển thị được tên/email (liên quan 1.3).
- Route đọc `my-tenants`, `{tenantId}/detail`, `list`, `detail/{id}`, `stats/{id}` và `account-admin` không đi qua Kong.
- Kong regex của #107 rộng hơn route thật (DELETE trên route tenant, `settings` không có tenantId, GET trên `members/add|role|revoke`…) → backend trả 404; đề xuất nhóm Gateway thu hẹp.

## Test — PASS
`docs/reports/2026-12-23/2026-12-23-tenant-management-contract-test.md`

## Review
(chờ reviewer độc lập)
