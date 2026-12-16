# D07 — ACL và vòng đời tài liệu

## Điều kiện bắt đầu

Chỉ sau `APPROVED: D06`. Phải có contract được Auth/Tenant/Document xác nhận về danh tính, quyền hiện hành, course membership, trạng thái publish và phiên bản hiện hành. Thiếu nguồn quyền đáng tin cậy thì dừng `BLOCKED`.

## Thực hiện

Áp dụng tenant/course/document ACL pre-filter trước Top-K. Quyền đến từ security context đã xác thực và authorization hiện hành; không tin client-supplied ACL, không chỉ lọc sau khi vector DB đã chọn Top-K. Fail closed khi authorization unavailable. Chỉ candidate READY/published/current-version được trả theo policy đã duyệt; loại PROCESSING/FAILED/deleted/unpublished, tenant khác và quyền đã bị thu hồi. Đồng bộ thay đổi quyền/xóa/version theo lifecycle.

## Tiêu chí/gate

Kiểm thử cô lập tenant, course không được phép, document bị thu hồi quyền, deleted/unpublished/old version, authorization outage và filter-before-topK. Không có trường hợp rò rỉ candidate. Báo cáo bằng chứng và SHA. Kết thúc `D07: PASS` hoặc `BLOCKED/FAIL`; chờ `APPROVED: D07` trước D08.

