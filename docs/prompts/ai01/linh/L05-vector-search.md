# L05 · Tìm kiếm vector trong Document

Đọc [quy tắc chung](README.md) trước khi làm. Kiểm tra bằng chứng từ L01, L02, L03, L04.

## Đầu vào

Dùng hợp đồng L01 và index L02. Chỉ triển khai phần Document. Xác thực service và kiểm chứng actor qua Tenant, không tin các ID trong JSON làm bằng chứng quyền.

## Công việc

Áp điều kiện tenant, course, ACL, trạng thái xử lý, xuất bản và version đang hoạt động trước khi lấy top K. Trả nguồn, trang, chunk, snippet, điểm và version theo schema. Giữ thứ tự ổn định khi bằng điểm.

## Điều kiện bàn giao

Dùng index thật với ứng viên trái quyền có điểm cao nhất. Thử K vượt giới hạn, index cũ, sai dimension, mất Tenant, timeout và tập hợp lệ rỗng. Xác nhận lỗi phụ thuộc không thành kết quả rỗng thành công.
