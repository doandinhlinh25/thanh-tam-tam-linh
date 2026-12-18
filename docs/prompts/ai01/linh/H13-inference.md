# H13 · Phục vụ mô hình đã chọn

Đọc [quy tắc chung](README.md) trước khi làm. Chỉ thực hiện sau khi phạm vi ngoài MVP được duyệt. Kiểm tra bằng chứng từ H12.

## Đầu vào

Cùng chủ Retrieval và Model xác nhận mô hình được chọn và nhu cầu API riêng. Nếu không cần service riêng, ghi quyết định cùng bằng chứng và dừng ở đó.

## Công việc

Nếu được duyệt, triển khai inference nội bộ theo contract có phiên bản. Xác thực service, giới hạn batch, timeout và checkpoint. Chỉ chấm ứng viên hợp quyền. Trả score, thứ tự, model version, request ID và lỗi có cấu trúc.

## Điều kiện bàn giao

Kiểm tra readiness với model thật, checkpoint sai, timeout, ứng viên ngoài tập, fallback và rollback. Bàn giao cách chạy local/container, giới hạn và báo cáo A/B/C cập nhật.
