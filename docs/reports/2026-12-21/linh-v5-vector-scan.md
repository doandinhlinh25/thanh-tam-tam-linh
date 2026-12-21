# L05 · Đo độ trễ tìm kiếm cosine trên MongoDB

Ngày 21/12/2026, nhánh codex/linh-v5-cleanup. Mã xử lý tìm kiếm ở 9dc0fd8, kiểm tra sau d393bd0. Chạy trong services/document-service bằng JDK 21, MongoDB 8.0 replica set một node qua loopback. Đặt DOCUMENT_PAGES_TEST_MONGODB_URI trỏ tới database thử nghiệm d03_pages_fixture, chạy `.\mvnw.cmd -q "-Dtest=CourseVectorSearchLoadIT" test`. Chỉ dùng fixture dùng một lần.

| Tài liệu | Vector hợp lệ | p50 (ms) | p95 (ms) |
|---:|---:|---:|---:|
| 1 | 100 | 42,11 | 55,70 |
| 10 | 1.000 | 117,04 | 180,54 |
| 50 | 5.000 | 518,77 | 614,93 |

Mỗi mức có 3 lượt làm nóng và 30 lượt đo tuần tự, percentile theo nearest rank. Seed 20261221, 384 chiều tổng hợp, chuẩn hóa L2, 100 chunk/tài liệu, top 10. Mỗi lượt kiểm tra đủ số kết quả và chunk đúng ở vị trí đầu. Chạy CourseVectorSearch với giao dịch MongoDB, xếp hạng và kiểm tra lại tài liệu. Mô phỏng Tenant và embedding. Không đo HTTP, tải đồng thời, model thật hoặc thời gian Chat.

Ngân sách mặc định của pha Document trong services/retrieval-service/app/core/config.py là 5 giây. Ở mức 5.000 vector, riêng phần đo tiêu tốn khoảng 12,3% ngân sách tại p95. Chưa có căn cứ yêu cầu ANN cho demo ở mức này. Không ngoại suy kết quả cho production. Chạy lại với dimension đã duyệt, corpus đúng quy mô và lưu lượng đồng thời dự kiến trước khi chọn ANN. Nếu vượt ngân sách, đo riêng chi phí gọi MongoDB theo từng tài liệu, inference và Tenant trước khi thay thuật toán. Mọi phương án phải duy trì ACL trước top-K.
