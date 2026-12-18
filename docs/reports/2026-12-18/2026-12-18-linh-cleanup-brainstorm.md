# Brainstorm — Prompt Linh

## Vấn đề và mục tiêu

Hai cách đánh số trong cùng thư mục gây trùng việc. Người dùng yêu cầu chỉ giữ phần còn thiếu và cho phép thay bộ cũ, tiếp tục qua nhiều giai đoạn. Phạm vi là tài liệu và đề xuất dọn, không triển khai dịch vụ.

## Yêu cầu và lựa chọn

- Đã xác nhận qua [Scout](2026-12-18-linh-cleanup-scout.md) và yêu cầu người dùng: bảo toàn phần việc D05, tránh giao lại chức năng đã có, phân biệt main và local.
- Cách 1 giữ cả hai tracker và thêm ghi chú. Ít đổi đường dẫn nhưng vẫn có thể chạy nhầm.
- Cách 2 dùng một mục lục, mỗi yêu cầu một file và lưu lịch sử qua Git. Chọn cách 2 theo phạm vi được phép. Tách H khỏi MVP. Giả định người dùng muốn có thể gọi từng prompt bằng đường dẫn.

## Trường hợp biên và nghiệm thu

Giữ bản BRD do người dùng cung cấp. Trỏ liên kết lịch sử tới đúng SHA. Không sửa lời trích dẫn trong báo cáo cũ. Kiểm đủ 9 L, 3 H, liên kết và phạm vi diff. Các quyết định provider, dữ liệu, định nghĩa C còn mở cho chủ sở hữu.
