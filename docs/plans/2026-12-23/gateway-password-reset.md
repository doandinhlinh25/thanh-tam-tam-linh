# Plan: mở password/forgot và password/reset qua Kong

Trạng thái: đã duyệt (người dùng: "chỉ mở 2 đường thôi nhé", 2026-12-23).

## Vấn đề
Email mời/đặt mật khẩu trỏ tới `{APP_URL}/reset-password#token=…` và nút "Quên mật khẩu" của FE cần
`POST /api/v1/auth/password/forgot` và `POST /api/v1/auth/password/reset`. Hai route đã có trong
auth-service nhưng Kong chưa mở nên trình duyệt nhận 404.

## Phạm vi (chỉ 2 đường, không mở thêm tính năng tài khoản khác)
1. `infrastructure/gateway/kong/kong.yml`: thêm `password/forgot|password/reset` vào route
   `auth-mutations` (POST, OPTIONS, HTTPS, không plugin).
2. `contracts/openapi/auth-account.v1.yaml`: thêm 2 operation `forgotPassword`, `resetPassword`,
   schema `ForgotPassword`, `ResetPassword`; cập nhật mô tả/`mutationPaths`.
3. `test/gateway-auth-config.test.js`: 2 path được nhận (POST/OPTIONS), GET bị từ chối, các path
   lân cận (`password`, `password/forgot/x`, `password/change`, `change-password`) không được route;
   contract ↔ Kong khớp.
4. `infrastructure/gateway/README.md`, `contracts/examples/gateway-auth.v1.json`: cập nhật bảng/ví dụ.

## Không làm
`change-password`, `profile`, `sessions`, `logout-all`, `2fa/*`, `email-change/*`, `login-history`.

## Bảo mật
- Kong không thêm logic; Auth giữ Origin check, rate limit (`forgot` 10/15', `reset` 15/15').
- `forgot` luôn trả cùng status/body (Super Admin bỏ qua). Thời gian xử lý khác nhau giữa email có và
  không có tài khoản (chấp nhận, bị chặn bởi rate limit; gửi mail bất đồng bộ là việc của Auth, ngoài PR này).
- Rate limit khóa theo IP client + email: cần `AUTH_TRUSTED_PROXY_CIDRS` = IP Kong, nếu không mọi
  người dùng dùng chung bộ đếm của Kong. Ghi trong gateway README.
- `infrastructure/local-auth/kong.yml` (stack local của FE) dùng cùng regex nên được cập nhật.
- `reset` một lần dùng, thu hồi phiên cũ, xóa cookie.

## Kiểm thử
- Test cấu hình gateway (node:test).
- Gọi thử qua Kong thật tạm trên network của stack: forgot 200 (email lạ), reset token sai 400,
  GET 404, path lân cận 404.
- `npm test`, kiểm tra phạm vi CI, review độc lập.
