# Linh · 21/12/2026 · Biên bản sandbox

Nhánh `2026-12-21-linh/e1` từ `de7d16d5e89c1f73674f5404fb4c062042d2dd22`.
E1 `13d90d4`, CI `b7dacad`, hướng dẫn `8845532`, pin cuối `8e67e97`. Xem [runbook](../runbooks/linh-index.md).
Chưa nghiệm thu. Chưa có xác nhận của Tâm về contract hoặc chủ Notification về sự kiện.

## E1

- `mvnw.cmd -B -ntp test` thành công, 160 ca gồm 38 bỏ qua. Suite Mongo cần URI riêng.
- `mvnw.cmd -Dtest=CourseVectorSearchIntegrationTest test` trên Mongo 7.0.24 replica set riêng đạt 9/9. MockMvc kiểm Bearer, profile, model lỗi và generation lệch. Provider giả lập.
- `python -m pytest -q` từ retrieval-service đạt 1.028, bỏ qua 5. Ruff đạt. HTTP loopback kiểm 200, 503 khi sai profile, ACL false và ready false. Chưa nối hai service thật.
- OpenAPI Document PASS bằng openapi_spec_validator.validate_url với URI file cục bộ.
- Scope check chạy bằng Git Bash trên diff từ origin/main. Chưa có review độc lập hoặc CI remote.

## D · Migration và xóa

Lệnh host `node scripts/operations-migrate.mjs document --dry-run` thiếu URI.
Mongo sandbox chỉ truy cập nội bộ. Chạy cùng mã qua stdin của Node trong container
auth của sandbox, thay phần khởi tạo CLI để chọn document_sandbox trên mongo,
replica set sandbox-rs. Không ghi thông tin kết nối ra log.

| Thao tác | Kết quả |
|---|---|
| document --dry-run | 15 index thiếu |
| document --apply | Đã tạo 15 index |
| document --dry-run | ready=true, missing=[] |
| GET document-sandbox-private?versioning ký SigV4 | HTTP 200, VersioningConfiguration trống |
| DELETE lecturer được gán | Chưa chạy |
| DELETE admin | Chưa chạy |
| DELETE owner | Chưa chạy |
| DELETE student | Chưa xác nhận bị chặn |
| DELETE tenant khác | Chưa xác nhận bị chặn |
| DELETE course lưu trữ | Chưa chạy |
| Search sau xóa và đếm document_chunk_vectors | Chưa chạy |
| Quota hoàn một lần và deletionId khi lặp | Chưa chạy |
| Purge version và 0 vector | Chưa chạy |

Container Document hiện có dùng biến DATABASE và stack cũ có postgres. Không thay thế stack đó.
Compose sandbox trên main không có Kong. Giữ các cờ xóa, purge và thông báo ở trạng thái chưa bật.
Dùng DELETE /api/v1/courses/{courseId}/documents/{documentId} không body,
x-tenant-id và actor hợp lệ, GET cùng đường dẫn thêm /deletion để theo dõi.

## C, G3 và G2

Chưa có upload Redis/MinIO, redelivery, đối chiếu trang và tokenizer trên index thật.
Docker pull vLLM lỗi DNS hai lượt, dừng lượt sau khi máy thiếu RAM. Chưa chọn máy demo.
Chưa chạy qwen_smoke.py --benchmark hoặc A trên index thật. Không có Recall@20,
MRR@8, nDCG@8 hoặc latency end-to-end. Chưa đổi chiều production.
G2 còn thiếu route Kong Q&A, xem [ma trận](../runbooks/go-no-go/03-e2e-two-tenants.md).

### G3 · Quét MongoDB cục bộ, commit d6dd549

Chạy `mvnw.cmd -Dtest=CourseVectorSearchLoadIT -Dload.dimension=1024 test` rồi
đổi thành 512, JVM test -Xmx192m -XX:ActiveProcessorCount=2, Maven -Xmx176m.
Mỗi mốc 3 lượt làm nóng và 30 lượt đo với vector giả lập. Cả hai suite PASS.
Lần đầu không giới hạn heap lỗi Mongo 251 tại mốc 5.000 khi thiếu RAM.
Máy vẫn chịu áp lực bộ nhớ, không dùng số liệu làm SLA.

| Chiều | Vector | p50 ms | p95 ms |
|---:|---:|---:|---:|
|1024|100|71.81|141.18|
|1024|1000|388.11|779.46|
|1024|5000|2936.47|9978.33|
|512|100|83.39|184.03|
|512|1000|171.62|423.66|
|512|5000|1136.28|1878.86|

Riêng quét 1024 ở 5.000 vector vượt 5 giây. Ưu tiên đánh giá 512 trên máy demo,
gồm cả probe, inference, ACL và chất lượng. Chưa đủ bằng chứng chốt profile.

## F · Phiếu độc lập bằng AI

Tạo bằng `python -X utf8 -m evaluation.review_sheet`, lọc test, chấm [60 cặp](linh-e1-blind-ai.csv)
trước khi đọc nhãn v0.2. Phiếu AI không thay thế người chấm thứ hai.
So với bản v0.2 đã phân xử của Tâm, đồng thuận điểm 50/60, nhị phân 59/60,
hard negative 52/60. Các cặp trực tiếp gồm vi-009/process-03 (ưu tiên rủi ro),
vi-012/test-02 (giao diện), vi-015/quality-04 (mutation testing). vi-018/debt-04
so sánh trực tiếp hai chiến lược. vi-010 và vi-020 không có số liệu cần hỏi.

Đề xuất phân xử, chưa sửa benchmark

- Giữ 1 theo v0.2 cho vi-009/process-02,04, vi-010/process-04, vi-012/test-01,03,
  vi-015/test-01, vi-018/debt-01,02,05. Các đoạn này cùng chủ đề nhưng thiếu câu trả lời.
- vi-012/test-05 là lệch duy nhất qua ngưỡng. Đề xuất 1 vì tháp kiểm thử chỉ nêu
  tỷ lệ các loại test, không giải thích lỗi giao diện. Cần người thứ hai xác nhận trước đổi nhãn.
- Giữ hard negative theo v0.2 cho các cặp lệch vì đoạn gần chủ đề có thể gây nhầm,
  riêng vi-015/test-05 và vi-020/ai-03 không đưa ra chỉ số mà câu hỏi cần.
- Giữ nguyên q-013 trong v0.2 để tái lập. Đề xuất scenario_application cho bản kế
  vì test-04 đủ cả hành động và kết quả mong đợi. Chưa phát hành v0.3.

## L09 · Điều kiện phân công 03

| Tiêu chí | Trạng thái |
|---|---|
| Upload đến READY, trang citation, lỗi PDF scan | Thiếu G2 |
| ACL tenant/course, xóa và retry không trùng | Có test cô lập, thiếu D và C thật |
| Tái lập A/B/C | Thiếu A thật và C. B tắt, H11–H13 chưa triển khai |
| Upload, retry, xóa giữa job, ACL, lệch profile và Node | Lệch profile đạt, còn thiếu xóa giữa job thật. Lần đầu build, typecheck và test exit 2. Đã bổ sung otpauth@9.6.0 theo lockfile bằng npm install --no-save. Typecheck PASS. Lần chạy sau phát hiện pin benchmark cũ. Sau cập nhật pin, npm test (gồm build) PASS, 178 đạt và 0 lỗi, có ca bỏ qua |

## Tài nguyên

Phiếu F ở commit 78ffe82. Lịch sử và danh sách file theo từng commit xem `git log --format="%H %P" --name-only origin/main..HEAD`.

Linh E1 quản lý nhánh trên workspace hiện tại, môi trường .venv do uv tạo theo lock,
và container tttl-2026-12-21-linh-e1-mongo tạo ngày 21/12/2026 từ mongo:7.0.24
trên loopback 27193 với tmpfs, chỉ dùng cho test. KEEP tới khi review.
Sandbox dùng chung SHARED_IN_USE, giữ nguyên index bổ sung. Không xóa tài nguyên. Sandbox:init bổ sung cấu hình .env cục bộ, không commit. Giữ cache tải dở vLLM để thử lại trên máy đủ tài nguyên.
