# Sandbox Qwen3 và worker tự động

Nhánh `codex/linh-auto-ready` từ `430c205` (PR #85). Xem [runbook](../runbooks/linh-index.md).
Hai thay đổi đã qua review độc lập cho nhánh riêng. Chưa nghiệm thu D03 hay MVP.

## Kết quả chạy trên CPU

Sandbox thử nghiệm riêng dùng MongoDB 8 replica set, Redis 7.4 AOF và MinIO. Máy 8 GB RAM,
Intel UHD. Đã dừng lần thử vLLM trước khi health sẵn sàng vì RAM trống còn khoảng 133 MB.
Transformers đọc cache offline của Qwen/Qwen3-Embedding-0.6B ở revision
`97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3` trong cùng image, giới hạn container 1350 MiB.
Smoke một đầu vào qua loopback mất 9.370 ms ở lượt cuối, chưa đo p95 hoặc tải đồng thời.

- Test tạo PDF tổng hợp một trang, ghi MinIO, đăng ký metadata bằng DocumentsRepository và
  ghi sự kiện lên Redis. Spring tự đọc consumer group, trích trang, ACK sau khi xác minh commit,
  chạy IndexPublication và kiểm tra CourseVectorSearch.indexStatus bằng lượt nhúng thứ hai.
- Truy vấn Mongo xác nhận document `cdc555e3-915b-40ee-8a1f-7e710dc11fb8` có status COMPLETED,
  indexStatus READY, index `qwen3e-0.6b-1024-v1`, 1 attempt, 1 trang và 1 vector 1024 chiều.
  Probe trong Document trả ready=true, PEL của group trống.
- Hai ca phục hồi dùng embedding giả. Một ca giao trước markQueued, một ca dừng giữa
  XREADGROUP và ghi audit rồi lỗi kết nối S3 lượt đầu. Cả hai tự phục hồi.
- Đã dừng các container thử nghiệm, giữ cache model. Không có tài liệu thử chạy thường trực.
  Chưa kiểm thử qua API upload, Tenant, Retrieval HTTP, Chat hay Kong trong lượt này.
  Giữ worker mặc định tắt. Dùng group đã cấp, consumer ổn định và môi trường riêng theo runbook.

## Kiểm tra và phạm vi

| Commit | Parent | Tệp thay đổi | Kết quả |
| --- | --- | --- | --- |
| f7b461c | 430c205 | AutomaticExtractionWorker.java, PendingExtractionRecovery.java, AutomaticExtractionWorkerTest.java, .env.example, application.properties, linh-index.md | Java 62 PASS, 1 SKIP Qwen khi chạy hồi quy. Chạy riêng AutomaticExtractionWorkerTest với Qwen thật 4 PASS, 0 SKIP |
| eb1ea8d | f7b461c | qwen_cpu_fixture.py, test_qwen_cpu_fixture.py, linh-index.md | Smoke PASS, Python 9 PASS, tích hợp Qwen thật PASS |
| 49bb729 | eb1ea8d | check-auth-scope.sh, auth-features.yml, ci-approved-d03-scope.test.js | Bash PASS, Node 6 PASS và 10 SKIP trên Windows |

Bộ hồi quy Java gồm `AutomaticExtractionWorkerTest`, `RedisExtractionWorkerTest`, `SafeExtractionAcknowledgerTest`, `IndexPublicationIntegrationTest`, `VersionedEmbeddingWorkerIntegrationTest`, `CourseVectorSearchIntegrationTest`, `OpenAiEmbeddingProviderTest`, `EmbeddingConfigurationTest`.
Chạy trên fixture dùng một lần. Lần đầu các index unique của Spring làm trùng khóa trong dữ liệu
D03 cũ. Đã tách database từng ca worker. Khi dùng lại Mongo cho bộ search, index demo còn từ
lần trước làm probe trả true. Chạy lại với database sạch đã qua. Không hạ điều kiện kiểm tra.

Phần Kong, quyền xóa thật và hoàn quota được kiểm ở lượt sau: [linh-live-index-e2e](2026-12-22/linh-live-index-e2e.md).
