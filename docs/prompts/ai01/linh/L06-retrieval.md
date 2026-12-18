# L06 · Kết nối Retrieval với Document

Đọc [quy tắc chung](README.md) trước khi làm. Kiểm tra bằng chứng từ L05.

## Đầu vào

Đọc services/retrieval-service/app/main.py, app/clients/document_client.py và document_provider.py. Tái sử dụng điều phối Variant A và xác minh Tenant trước và sau truy vấn.

## Công việc

Cùng chủ Retrieval nối provider thật vào startup, readiness và shutdown. Bảo toàn ngân sách timeout, cancellation, xác minh indexVersion và ánh xạ evidence. Không truy cập DB chéo hoặc mở API nội bộ ra gateway.

## Điều kiện bàn giao

Ghi trace đã ẩn dữ liệu nhạy cảm từ Chat qua Retrieval tới Document. Chứng minh citation đúng trang, tập rỗng hợp lệ, thu hồi quyền giữa truy vấn và readiness khi provider lỗi. Nếu thiếu quyền sửa service khác, bàn giao fixture và ghi BLOCKED cho tích hợp.
