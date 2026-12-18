# Plan — Thay bộ prompt Linh

Task ID: 2026-12-18-linh-cleanup
Status: APPROVED (ủy quyền thực hiện liên tục ngày 18/12/2026)

## 1. Mục tiêu
Giảm trùng lặp theo [Scout](../../reports/2026-12-18/2026-12-18-linh-cleanup-scout.md) và [Brainstorm](../../reports/2026-12-18/2026-12-18-linh-cleanup-brainstorm.md).
## 2. Phạm vi
Tài liệu local. Không đổi runtime, branch, worktree hay remote.
## 3. Baseline
2026-12-16/publish-local-state tại 1975fa0. Main mới b9139ef thêm PR #46, không đổi Document, Retrieval hoặc prompts so với 6d4dc02.
## 4. Thiết kế
README chung, L01–09, H11–13, lịch sử trỏ SHA.
## 5. Tệp
docs/prompts/ai01, liên kết review upload 27/10, phân công 03 và tài liệu nhiệm vụ.
## 6. Thứ tự
T1 tạo mục lục và prompt. T2 chuyển liên kết và rà BRD. T3 loại 47 tệp gói cũ đã theo dõi sau T1–2.
## 7. Điều kiện
SHA gốc có trên origin. Chỉ thay file đang sạch. Giữ cả hai file reference.
## 8. Kiểm tra
AC1 đếm mã và đọc nội dung. AC2 kiểm link và đối chiếu Git. AC3 git diff --check và status.
## 9. Rủi ro
Main còn bản 01–15 ở gốc. Khi tích hợp phải đối chiếu tránh khôi phục bản trùng.
## 10. Nghiệm thu
AC1 đúng 12 prompt có phụ thuộc và tiêu chí. AC2 link hợp lệ, BRD còn nguyên. AC3 chỉ sửa docs dự kiến.
## 11. Phục hồi
Đọc git show 1975fa0:<path> cho từng tệp cũ. Kiểm tra thay đổi người dùng trước khi khôi phục.
## 12. Hoàn tất
Ghi T1–T3, Test và Review tại [handoff](../../handoffs/2026-12-18-linh-cleanup.md).
