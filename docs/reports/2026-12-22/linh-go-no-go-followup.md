# Kết quả kiểm tra G1–G3 ngày 22/12/2026

Baseline `31ac1a539e6d35df92e0a4119590750bffebb399` của `origin/main`.
Đã đọc bốn tệp yêu cầu trong `docs/prompts/ai01/linh/new/`. Những tệp này
được cung cấp ngoài Git và vẫn được giữ nguyên trong workspace.

## Kết quả có thể tái lập trên máy cục bộ

- G1-6: MongoDB 8.0 có xác thực, container Compose riêng trên loopback
  `27019`, dùng credential tổng hợp của fixture. Chạy
  `python -m pytest tests/integration/test_mongodb_principal_isolation.py -q`
  trong `services/chat-service` với `MONGODB_AUTH_TEST_URI` trỏ vào fixture.
  Kết quả **2 passed, 0 skipped**. Fixture tạo hai user và database ngẫu nhiên,
  kiểm tra đọc ghi chéo bị từ chối, rồi tự dọn. Container thử đã được dừng.
- G3 E-R3, test tự động thay thế phần proof chéo tenant. Chạy pytest với ba
  selector `test_actor_binding_mismatch_fails_before_provider_call`,
  `test_cross_tenant_document_candidate_rejects_whole_response` và
  `test_tenant_denial_fails_before_document_and_valid_empty_remains_success`
  trong `services/retrieval-service`. Kết quả **6 passed**, tính các biến thể
  tham số. Đây là test tự động, không phải phép thử mạng staging.
- Tại baseline này, `infrastructure/gateway/kong/kong.yml` đã khai báo route
  course-chat, conversations và feedback. `VectorSearchController` có
  `/internal/v1/documents/vector-search` và `/internal/v1/documents/index-status`.
  Hai mô tả thiếu mã trong README yêu cầu được viết cho `fbde8df` đã cũ. Sự
  hiện diện của mã không xác nhận route hay index đã hoạt động trên staging.

## Quyết định theo yêu cầu

| Cổng | Kết quả | Bằng chứng còn thiếu |
|---|---|---|
| G1 | No-Go | Chưa truy cập được staging, principal và secret store để xác nhận role, migrate, readiness, negative test và thu hồi credential DB-02. G1-6 đã đạt cục bộ. |
| G2 | No-Go | Chưa có quyền vào kho backup định kỳ và staging để restore Chat, Document, S3, đối soát R1–R6 và đo RTO. |
| G3 | No-Go | Chưa có Gateway staging, tài khoản và fixture hai tenant để chạy ma trận với side-effect snapshots. Các test Retrieval cục bộ đã đạt. |

Không có cấu hình staging hoặc backup trong biến môi trường của phiên làm việc.
Kubernetes chỉ liệt kê context `docker-desktop`. Không sử dụng cluster hoặc dữ
liệu cục bộ làm bằng chứng staging, không đổi credential và không restore.
Chưa có bằng chứng để ký Go. Thực hiện các runbook gốc khi có quyền và môi trường
được xác định, giữ bí mật và dữ liệu thật ngoài Git.
