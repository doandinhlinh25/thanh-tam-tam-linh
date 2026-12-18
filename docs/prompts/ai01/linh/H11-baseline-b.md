# H11 · Đánh giá reranker B ngoại tuyến

Đọc [quy tắc chung](README.md) trước khi làm. Chỉ thực hiện sau khi phạm vi ngoài MVP được duyệt. Kiểm tra bằng chứng từ L08, L09.

## Đầu vào

Đọc ADR 0002 trên main và xác minh trạng thái phê duyệt. Kiểm tra module B và runner đã có trong Retrieval trước khi bổ sung.

## Công việc

Chạy A và B trên cùng tập test và cùng tập ứng viên có quyền. B chỉ được sắp xếp lại. Ghi checkpoint, candidate limit, timeout và xử lý lỗi theo hợp đồng.

## Điều kiện bàn giao

So sánh cùng metrics L08, độ trễ và ca thất bại. Chứng minh B không thêm tài liệu ngoài quyền. Không tự bật B trong runtime.
