# Test report: Kong password/forgot và password/reset

Ngày: 2026-12-23. Plan: `docs/plans/2026-12-23/gateway-password-reset.md`.

## Kết quả
| Kiểm tra | Kết quả |
| --- | --- |
| `node --test test/gateway-auth-config.test.js` | 12/12 đạt (neighbours lấy từ `account.route.ts` thật) |
| Cùng test trên `kong.yml` cũ (chứng minh test bắt lỗi) | 2 test fail (route Kong, khớp hợp đồng) |
| `npm test` toàn bộ | đạt, 0 fail |
| `check-auth-scope.sh` trên diff | đạt |
| Gọi thử qua Kong thật tạm (auth-service thật, Mongo của stack local) | xem dưới |

## Gọi thử qua Kong thật (HTTPS, `kong.yml` của nhánh)
- `password/forgot`: email lạ 200 (thông điệp chung); email sai định dạng 400; field thừa 400; Origin lạ 403.
- `password/reset`: token lạ 400 ("đã hết hạn hoặc đã được sử dụng"); xác nhận mật khẩu không khớp 400; token sai dạng 400.
- OPTIONS preflight cả hai path: 204.
- 404 từ Kong: GET/PUT trên hai path, `password`, `password/change`, `change-password`,
  `password/forgot/x`, `/admin/account/password/forgot`, `sessions`.

## Chưa kiểm
- Đường reset thành công với token thật qua Kong: stack local chưa có SMTP và không ghi token vào DB
  đang chạy. Hành vi service (một lần dùng, thu hồi phiên) đã có test tích hợp Auth trong `npm test`.
- Fixture HTTPS `gateway-auth.yml`: đã thêm ca forgot/reset và 404 của path lân cận vào `test/gateway-auth.e2e.mjs`
  (kiểm cú pháp local), chỉ chạy được trong CI.

Container tạm (`pw-kong`, `pw-auth`, mạng `pw-net`) và file env tạm đã xóa.
