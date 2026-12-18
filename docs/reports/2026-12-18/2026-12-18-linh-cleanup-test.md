# Test — Bộ prompt Linh

PASS cho thay đổi tài liệu local trên 1975fa0, Windows PowerShell ngày 18/12/2026.

| Tiêu chí | Kiểm tra | Kết quả |
|---|---|---|
| AC1 | python - đọc UTF-8, kiểm một file cho từng mã L01–09, H11–13, mục lục và ba tiêu đề bắt buộc | PASS 12/12 |
| AC2 | python - duyệt liên kết Markdown trong file M và file mới ở docs, kiểm đích bằng Path.exists và git cat-file -t cho hai liên kết lịch sử | PASS 43 liên kết local trong 21 tài liệu trước khi ghi Test và Review |
| AC3 | git diff --check, git status -sb, git diff --diff-filter=M --stat, đếm file D và loại trừ reference | PASS 47 file bỏ, 4 file sửa, không đổi mã |

Lệnh kiểm tra trả 0. Git thông báo chuyển LF sang CRLF theo cấu hình cho README tham chiếu. Không phát hiện lỗi link trong phạm vi kiểm. Không kiểm quyền truy cập web. Không chạy build hay test dịch vụ vì thay đổi chỉ là Markdown và bỏ manifest gói prompt. Các số liệu D05 trong Scout là lịch sử.
