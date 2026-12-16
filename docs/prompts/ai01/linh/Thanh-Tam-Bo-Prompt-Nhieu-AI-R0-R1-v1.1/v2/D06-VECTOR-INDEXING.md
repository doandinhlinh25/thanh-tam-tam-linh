# D06 — Vector store và indexing

> **Ghi chú trạng thái (16/12/2026):** Repo hiện chưa có vector store; Document dùng MongoDB. Lựa chọn vector store phải được chốt bằng ADR, không mặc định Qdrant hay pgvector.

## Điều kiện bắt đầu

Chỉ sau `APPROVED: D05`. Xác minh công nghệ vector store thực tế trong repo và plan đã duyệt. Không tự thay Qdrant/PostgreSQL hay thêm dịch vụ mới.

## Thực hiện

Hoàn thiện ingest/upsert/search/delete theo adapter và cấu hình hiện hữu. Xác định schema, vector dimension, metric, index parameters từ quyết định được duyệt. Bảo đảm idempotent upsert, chống dữ liệu trùng, xử lý lỗi/partial failure, xóa/vô hiệu hóa và versioning. Ghi rõ trạng thái index và cách rebuild/re-index an toàn. Metadata đủ để pre-filter và dựng candidate; không lấy metadata index cũ làm nguồn duy nhất cho quyền hiện hành.

## Tiêu chí/gate

Provider contract tests và kiểm tra schema/filter/idempotency/version/delete. Migrations có thể đảo ngược nếu phù hợp repo; không chạy trên production. Báo cáo config, diff, kết quả, SHA. Kết thúc `D06: PASS` hoặc `BLOCKED/FAIL`; chờ `APPROVED: D06` trước D07.

