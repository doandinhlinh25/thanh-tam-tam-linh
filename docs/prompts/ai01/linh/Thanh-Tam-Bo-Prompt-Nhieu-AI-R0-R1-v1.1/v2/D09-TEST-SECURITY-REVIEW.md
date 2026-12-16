# D09 — TEST, bảo mật và REVIEW

## Điều kiện bắt đầu

Chỉ sau `APPROVED: D08`. Dùng đúng một phiên/AI. Trước tiên chốt SHA cần kiểm tra; không sửa code trong lượt review/test này. Nếu phát hiện lỗi cần sửa, báo cáo và dừng; tạo kế hoạch sửa tuần tự cần phê duyệt, không tự sửa rồi tự review.

## TEST

Chạy test liên quan extraction/chunking/embedding/index/search và provider contract. Integration test dùng PDF fixture tổng hợp, không chứa dữ liệu nhạy cảm. Bắt buộc chứng minh: không rò tenant/course/document; quyền thu hồi có hiệu lực; loại deleted/unpublished/non-current; không tạo chunk/index trùng khi retry; metadata/score/rank/Candidate-K đúng contract; lỗi provider/vector/auth, timeout và cancellation đúng semantics. Chạy lệnh dự án hỗ trợ, ghi lệnh/kết quả và test không chạy được.

## REVIEW

Đọc diff toàn bộ so với base đã xác định; rà bảo mật ACL-before-topK, fail-closed, lifecycle, secret/logging, migration/re-index, compatibility, OpenAPI-code parity và test gaps. Phân loại phát hiện theo severity, kèm file:dòng và cách tái hiện. Không tuyên bố PASS nếu blocker/high chưa xử lý.

## Gate

Kết thúc `TEST: PASS/FAIL` và `REVIEW: PASS/CHANGES REQUIRED`; ghi SHA và bằng chứng. Nếu thay đổi cần thiết, khóa D10, lập yêu cầu sửa có phê duyệt và thực hiện ở phiên tuần tự tiếp theo; sau sửa phải lặp test/review. Chỉ khi có `APPROVED: D09` và không có blocker mới mở D10.

