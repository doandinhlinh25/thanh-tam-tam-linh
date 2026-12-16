# D05 — Embedding pipeline

## Điều kiện bắt đầu

Chỉ sau `APPROVED: D04`. Model AI phải xác nhận chính xác model name, immutable version/revision, vector dimension, query/document encoding, normalization và metric; nếu chưa có thì `BLOCKED`, không tự chọn model.

## Thực hiện

Tích hợp embedding provider theo abstraction và config hiện có. Xác thực số chiều, finite values và lỗi provider; có timeout/retry chỉ theo policy đã duyệt. Bảo vệ secret; không ghi raw text nhạy cảm vào log. Gắn model version và dimension để index/query không trộn vector không tương thích. Môц tả idempotency và kế hoạch re-embedding/re-index khi model đổi; không chạy migration diện rộng nếu chưa duyệt riêng.

## Tiêu chí/gate

Provider contract/unit tests cho thành công, dimension sai, lỗi/timeout; cấu hình deterministic; không hardcode secret/model version ngoài nơi kiến trúc quy định. Báo cáo SHA, test, cấu hình cần thiết. Kết thúc `D05: PASS` hoặc `BLOCKED/FAIL`; chờ `APPROVED: D05` trước D06.

