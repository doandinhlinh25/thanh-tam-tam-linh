# Kiểm thử tích hợp Document và Retrieval ngày 19/12/2026

**PARTIAL** trên nhánh `codex/linh-ingestion-retrieval`, nền `cbfc1fff`. Mã và commit theo [handoff](../../handoffs/2026-12-19-linh-implementation.md). Mọi fixture đều dùng dữ liệu tổng hợp trên loopback. Không sử dụng dịch vụ embedding trả phí hoặc dữ liệu thật.

## Document

Chạy từ `services/document-service` bằng JDK 21, Maven Wrapper 3.9.11. Cấu hình fixture bằng biến môi trường chỉ trong tiến trình test.

- `DOCUMENT_TEST_MONGODB_URI` trỏ tới database document_sandbox của replica set rs0. `DOCUMENT_PAGES_TEST_MONGODB_URI` trỏ tới d03_pages_fixture trên replica set d03c01. MongoDB 8.0. Bật `DOCUMENT_MONGO_FAULT_TEST=true` duy nhất trên replica set thử nghiệm có enableTestCommands.
- `P03_REDIS_PORT` dùng Redis 7.4 với appendonly yes và appendfsync always. `D03_REDIS_NO_AOF_PORT` chỉ tới instance riêng không bật AOF.
- Build MinIO bằng `docker build --target minio -t linh-02fd-minio:fixture -f infrastructure/sandbox/S3.Dockerfile infrastructure/sandbox` (exit 0). Test lỗi S3 yêu cầu container riêng d03-c01-s3, nhãn d03-sandbox=c01, cổng loopback 19090. Dùng `D03_S3_TEST_ENDPOINT`, `D03_S3_TEST_ACCESS`, `D03_S3_TEST_SECRET` của fixture dùng một lần. Test sẽ dừng và khởi động lại container.

| Lệnh | Trạng thái | Phạm vi |
| --- | --- | --- |
| `./mvnw.cmd -q "-Dtest=DocumentOperationsMongoTest,ExtractionCommitServiceTest,ChunkingServiceTest" test` | PASS 35, exit 0 | Baseline có MongoDB |
| `./mvnw.cmd -q "-Dtest=CommittedChunkReaderIntegrationTest,ChunkingServiceTest,ExtractionCommitServiceTest,ExtractionProcessorRecoveryTest" test` | PASS 35, exit 0 | Bốn ca mới dùng PDFBox, tokenizer và Mongo thật, giả lập đọc object |
| `./mvnw.cmd -q "-Dtest=DocumentOperationsMongoTest#deletion*" test` | FAIL 4/4 trước sửa, exit 1 | Claim và completion được chấp nhận khi đang xóa hoặc đã xóa |
| `./mvnw.cmd -q "-Dtest=DocumentOperationsMongoTest,IngestionAuthorityRepositoryTest,StorageQuotaMongoTest" test` | PASS 28 sau sửa, exit 0 | Bao gồm xóa trong lúc đọc manifest. Các ca quota hiện có chưa chứng minh hoàn quota cho course delete |
| `./mvnw.cmd -q "-Dtest=WorkerProcessRestartTest" test` | PASS 3, exit 0 | Ba điểm dừng JVM ở reservation, chuẩn bị ghi và sau commit trang |

Lần chạy toàn bộ đầu tiên thiếu S3, 284 PASS, 1 FAIL, 20 SKIP (exit 1). Ca khởi động lại sau PREPARED không nhận được xác nhận từ JVM thứ hai. Lỗi không lặp lại khi chạy riêng và chạy lại toàn bộ. Chưa xác định nguyên nhân. Không thay đổi timeout, scheduler hay recovery. Lần sau có S3, 293 PASS, 1 ERROR, 11 SKIP (exit 1). Test mất kết nối không tìm thấy tên container d03-c01-s3. Đã điều chỉnh fixture.

Đối chiếu baseline trong worktree riêng tại `cbfc1fff` với Redis riêng, `./mvnw.cmd -q "-Dtest=WorkerProcessRestartTest#killedPreparedWorkerIsFencedByNewJvmScheduler" test` PASS 1, exit 0.

**Lần cuối** trên mã `57c74c8`, `./mvnw.cmd -q test` exit 0. Báo cáo Surefire của 51 lớp có 305 ca, **294 PASS, 0 FAIL, 0 ERROR, 11 SKIP**. Hai ca MongoReplicaFailoverTest cần binary và thư mục riêng cho nhiều tiến trình Mongo. Chín ca RedisAclPersistenceTest cần Redis native hoặc Linux theo cấu hình của bộ test. Không tính GatewayUploadExtractionIT ngoài mẫu test mặc định của Surefire.

DurableUploadExtractionIntegrationTest chạy HTTP upload PDF và gửi lại cùng khóa qua MinIO, Redis Streams, MongoDB, PDFBox, D04. Mô phỏng HTTP cấp quyền course. Test gọi reader trực tiếp sau khi Redis được ACK, kiểm tra cùng nội dung, nguồn, trang và trạng thái PROCESSING. AutomaticStorageRetryIntegrationTest PASS sau hai lần ngắt MinIO. WorkerProcessRestartTest PASS 3/3. MongoCommitResponseLossTest PASS 2/2. Đã thử lỗi giao dịch Mongo và Redis không có AOF.

## Retrieval

Trong `services/retrieval-service`, Python 3.13.7, `uv sync --frozen --extra dev` (exit 0). Dùng Python và Ruff trong .venv.

| Lệnh | Kết quả |
| --- | --- |
| `python -m pytest -q --tb=short` | PASS 954 trước thay đổi, 961 sau wiring và 962 sau bổ sung evaluation, exit 0 |
| `python -m pytest tests/evaluation -q --tb=short` | PASS 287, exit 0 |
| `ruff check .` và `ruff format --check .` | PASS, exit 0, 123 file đúng định dạng sau khi sửa test_vi_review.py |
| `python -m evaluation.dataset.validator --dataset evaluation/datasets/synthetic-se-v0.1` | PASS cấu trúc, exit 0. 20 câu, 78 qrel, 29 ca quyền, 38% cặp đủ điều kiện đã có nhãn, chờ duyệt |
| `python -m evaluation.cli run --dataset evaluation/datasets/synthetic-se-v0.1 --split test --output-dir <new-absolute-path>` | PASS 39/39 đúng kỳ vọng (10 quality, 29 authorization), exit 0 |
| `python -m evaluation.cli run --dataset evaluation/datasets/synthetic-se-v0.1 --suite diagnostic --profile scripted_edge_cases --output-dir <another-absolute-path>` | PASS phát hiện 16/16 ca bất thường, exit 0 |

Trong 8 câu có đáp án và có thể tính điểm, Recall@8 = 0.625, MRR@8 = 0.2125 và nDCG@8 = 0.333787. Đây là thứ tự tổng hợp seeded_eligible với seed 42. Không dùng các giá trị này để đánh giá chất lượng vector hoặc độ trễ thật. Các truy vấn tiếng Việt mới được tách khỏi bộ tính điểm.

Trong 29 ca authorization tổng hợp, quan sát được đầu ra ở 25 ca. Không có chunk bị cấm trong 200 lượt xuất hiện ở đầu ra. Bốn ca từ chối không có quan sát đầu ra. Đây là kết quả của runner offline.

HTTP client thật gọi máy chủ thử nghiệm trên loopback. Đã kiểm tra hai lần xác thực với Tenant, thu hồi quyền trước khi trả kết quả, sai schema, dependency 503, timeout socket, trạng thái readiness thay đổi, lỗi kiểm tra index và đóng client. Endpoint và dữ liệu từ upstream đều do fixture mô phỏng.

## Phạm vi nghiệm thu

| Tiêu chí | Kết quả |
| --- | --- |
| AC1 | BLOCKED. Thiếu mã D05. SKIP VersionedVectorStoreIntegrationTest, VersionedEmbeddingWorkerIntegrationTest, OpenAiEmbeddingProviderTest, pgvector và provider thật |
| AC2 | PASS tới đọc chunk, chưa có worker embedding và chuyển READY |
| AC3 | PASS chặn ghi đè ở worker cũ. BLOCKED API xóa, ACL, cleanup course, hoàn quota |
| AC4 | BLOCKED contract vector search. Chưa chứng minh lọc ACL trước top-K trên index thật |
| AC5 | PASS adapter và vòng đời trên fixture. BLOCKED kích hoạt mặc định và probe index thật |
| AC6 | PASS synthetic. SKIP Chat citation E2E, đo latency thật và nhãn duyệt |
| AC7 | Git diff và kiểm tra bí mật cục bộ. Cổng Auth từ chối phạm vi. Chưa có review độc lập và CI từ xa |
