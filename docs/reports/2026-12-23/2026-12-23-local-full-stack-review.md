# Review — chạy toàn bộ hệ thống trên máy (`infrastructure/local-full/`)

Ngày: 2026-12-23. Reviewer độc lập, chỉ đọc.

**Kết luận: APPROVE.** Vòng 1 (`d6a3e44`) là APPROVE WITH CONDITIONS, không có lỗi Critical/High,
không có bí mật trong diff. Vòng 2 (`9123f9d`) duyệt sau khi sửa.

| Mức | Phát hiện ở vòng 1 | Xử lý |
|---|---|---|
| Medium | IP tĩnh của Kong/OPA có thể bị container khác chiếm | Đã sửa: `ip_range` nửa trên |
| Medium | Clone trên Windows: entrypoint của web thành CRLF | Đã sửa: `.gitattributes` |
| Medium | `up` không nạp cấu hình gateway mới | Đã sửa: tạo lại `opa`, `kong` |
| Medium | `init` lại khi volume cũ còn | Đã sửa: từ chối và hướng dẫn |
| Low | Chứng chỉ 1 năm; `migrate` chạy khi tenant đang ghi; `download-model` che lỗi; biến shell đè `.env`; tham số lạ bị bỏ qua; Kong log query string; test thiếu khóa | Đã sửa |
| Low | Một số tính năng backend đang tắt | Ghi trong README |

Vòng 2 thêm một lỗi Low: chép thư mục cấu hình sang chỗ khác thì đường dẫn chứng chỉ vẫn trỏ chỗ cũ.
Đã sửa ở `40879db` cùng hướng dẫn đổi dải mạng trong README; phần sửa này kiểm bằng test và
`docker compose config`, chưa qua reviewer.

Còn lại, không chặn: nếu `up` lỗi sau khi đã dừng `tenant-service` thì service đó nằm tắt đến lần
`up` thành công tiếp theo; phần `--ai` chưa chạy.
