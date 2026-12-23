# Review: Kong password/forgot và password/reset

Reviewer độc lập (agent chỉ đọc). Kết luận: APPROVE WITH CONDITIONS. Kong regex đúng, chỉ mở đúng 2 route.

| Điều kiện | Xử lý |
| --- | --- |
| `infrastructure/local-auth/kong.yml` còn regex cũ | Đã cập nhật cùng regex |
| Rate limit phụ thuộc `AUTH_TRUSTED_PROXY_CIDRS` | Ghi trong gateway README và plan |
| Mô tả "không thể dò tài khoản" quá mạnh (timing) | Đã làm nhẹ trong hợp đồng, plan ghi rủi ro chấp nhận |
| Tên route lân cận trong test tự đặt | Lấy từ `account.route.ts`; thêm path hoa/thường, `//`, `;`, khoảng trắng |
| Thiếu ca e2e Kong thật | Thêm vào `test/gateway-auth.e2e.mjs` (chạy trong CI) |
| `frontend-api-map.md`, `Failure400` thiếu | Đã cập nhật (thêm giới hạn 72 byte, reset kích hoạt tài khoản `initial`) |

Ghi nhận, không sửa: rate limit theo email cho phép khóa `forgot` của người khác 15 phút;
thời gian xử lý khác nhau (gửi mail bất đồng bộ là việc của Auth); `hashPassword` chạy trước khi tra token.
