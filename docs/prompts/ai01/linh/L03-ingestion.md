# L03 · Đưa tài liệu đến READY

Đọc [quy tắc chung](README.md) trước khi làm. Kiểm tra bằng chứng từ L02.

## Đầu vào

Theo dấu một PDF qua upload, Redis, worker extraction, trang, ChunkingService và worker embedding. D03 và D04 đã merge. Tìm đoạn nối còn thiếu trước khi viết code.

## Công việc

Đối chiếu DocumentOperationsController và API personal với Tenant. Chỉ chuyển READY cho generation hiện hành đã đủ chunk và vector. Tách trạng thái xử lý khỏi xuất bản. Giữ guard thiếu provenance. Phân loại lỗi có thể thử lại, giới hạn retry và điều kiện ACK hoặc chuyển hàng đợi lỗi.

## Điều kiện bàn giao

Bàn giao sơ đồ trạng thái và test đọc processing/reprocess khi đủ quyền, mất quyền, scan không có text, event trùng, crash trước ACK và lỗi provider. Xác nhận trang đúng, không trùng chunk, không READY giả, không lộ metadata.
