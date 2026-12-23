# Test — chạy toàn bộ hệ thống trên máy (`infrastructure/local-full/`)

Ngày: 2026-12-23. Nhánh `chore/local-full-stack` (commit `d6a3e44`, `9123f9d`), tách từ `main` `3e27540`.

**Kết quả: PASS cho phần không có AI.** Phần `--ai` chưa chạy.

## Tiêu chí

1. Thành viên chỉ có repo dựng được toàn bộ hệ thống và dùng được các luồng chính.
2. Không có mật khẩu, token, khóa hay chứng chỉ nào vào Git.

## Đã chạy

| Kiểm tra | Kết quả |
|---|---|
| `node --test test/*.test.js` | 86/86 pass |
| Từ volume trống: `init`, `build`, `up` | pass; mọi service healthy, các bước một lần thoát 0 |
| Đăng nhập quản trị, tạo tổ chức, `init-storage`, tạo môn | pass |
| Đăng ký thành viên, quản trị thêm bằng mã tài khoản | pass |
| Tải PDF cho môn học qua gateway | pass; trạng thái "Chờ xử lý" vì không có phần AI |
| Tổng quan, Tài liệu, Báo cáo AI, Nhật ký, Thông báo, Lịch sử hội thoại | pass, không có lỗi 5xx |
| `down` rồi `up`, và `up` lặp lại khi đang chạy | pass; dữ liệu còn nguyên |
| `init` lần hai khi volume cũ còn | bị từ chối kèm hướng dẫn |
| `JWT_SECRET` export trong shell khi `up` | không lọt vào container |
| Địa chỉ trong mạng gateway | OPA `.3`, Kong `.50`, service khác từ `.128` |
| Clone sạch: `init`, `docker compose config`, tệp mount và Dockerfile | pass, không thiếu tệp (không build) |
| Quét 56 giá trị riêng từ tệp env trên máy trong các tệp thay đổi | chỉ trùng `sk-placeholder`, là giá trị mặc định công khai trong code |

## Lỗi tìm được khi chạy thử và đã sửa

- Chưa có API key thì `chat-service` không sẵn sàng, kéo theo web không mở: `init` điền giá trị giữ chỗ.
- Thiếu bước khởi tạo bộ đếm hạn mức (Báo cáo AI trả 503) và sổ dung lượng (ô lưu trữ trả 503):
  thêm vào `migrate` và lệnh `init-storage`.

## Chưa kiểm tra

- Phần AI (`--ai`, `download-model`, lập chỉ mục, trả lời theo tài liệu).
- Build khi không có cache Docker (các lần build ở trên dùng cache của máy này).
- Windows, macOS; khởi động lại máy; gửi email thật.

Bản chạy thử (container, volume, image `eduassist-local`) đã xóa sau khi kiểm tra.
