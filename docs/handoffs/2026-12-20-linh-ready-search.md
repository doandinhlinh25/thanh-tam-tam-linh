# L03 và L05 · Xuất bản và truy xuất tài liệu course

Nhánh codex/linh-ready-search chứa D05 và thay đổi PR #70 đến 34f6b0a. Ba lần ghép main trên codex/linh-pr70-sync giữ nguyên service, giải quyết pin workflow của #69, #71, #72. Không tự duyệt merge vào main.

## Thay đổi

- c5840a7 trên ab0500a thêm IndexPublication và IndexPublicationIntegrationTest. CommittedChunkReader đọc lại snapshot trong transaction. VersionedEmbeddingWorker gia hạn claim trước và sau từng lần gọi provider. ExtractionMessageAuditRepository xác minh lại job và generation sau xử lý.
- 4ee46a6 trên d9d4394 thêm VectorSearchController, CourseVectorSearch và CourseVectorSearchIntegrationTest. L01 dùng POST /internal/v1/documents/vector-search theo contracts/openapi/document.v1.yaml và contracts/examples/document-vector-search.v1.json.
- d474550 trên 4ee46a6 cập nhật .github/scripts/check-auth-scope.sh, .github/workflows/auth-features.yml và test/ci-approved-d03-scope.test.js. Gate thật trên diff PASS. Node scope 6 PASS, 10 SKIP theo điều kiện Windows.

## Chạy sandbox

Dùng cấu hình [D05](2026-12-20-linh-d05.md) cho Mongo replica set riêng và model local tương thích. DOCUMENT_CHUNKING_ENABLED=true và DOCUMENT_EMBEDDING_ENABLED=true nay bật cả scheduler. Mặc định tắt. Mỗi lượt scheduler lấy một extraction D03 đã commit, kể cả các bản tồn đọng. Chỉ bật trên dữ liệu được phép xử lý. Dùng document.embedding.poll-ms để đổi chu kỳ 5000 ms.

Sau khi stage, transaction kiểm lại nguồn, audit, từng chunk và vector chuẩn hóa trước khi cập nhật status=COMPLETED, indexStatus=READY và activeVectorIndex. Lỗi vĩnh viễn hoặc tám lượt xử lý thất bại (giãn cách từ 30 giây đến 15 phút, tổng khoảng 45 phút) ghi publishState=DEAD_LETTER trên extraction và đánh dấu FAILED cho job/tài liệu còn hiện hành. Kiểm tra publishFailure trước khi reprocess. Người dùng có quyền thử lại bằng API reprocess sẵn có, không trích xuất lại PDF. Không tự sửa audit hoặc tự ACK. Hết lease có thể nhận lại tác vụ. Poller PendingExtractionRecovery hiện không tự ACK các bản EXTRACTED bị gián đoạn trước ACK.

Để mở API nội bộ, bật ACTOR_DELEGATION_ENABLED với cấu hình gateway Tenant của Document và đặt RETRIEVAL_TO_DOCUMENT_TOKEN giống bên Retrieval, tối thiểu 32 ký tự. Không dùng token này cho service khác. Không mở route trên Kong. Chỉ chấp nhận bearer và X-Actor-Delegation đúng định dạng, JSON tối đa 64 KiB, candidateK từ 1 đến 100.

Kiểm tra Tenant trước và sau truy vấn. Tìm kiếm cosine chính xác trên snapshot MongoDB, lọc COURSE cùng tenant/course, trạng thái, phiên bản và generation trước top-K. Đồng điểm xếp chunkId tăng dần. Kiểm lại tài liệu trước khi trả. RESTRICTED bị loại cho đến khi có quyền riêng đáng tin cậy. Độ trễ phụ thuộc số vector hợp lệ. Cần đo tải trước khi dùng cho corpus lớn. Đổi model/index phải lập lại chỉ mục và phối hợp cutover. Tắt tính năng để rollback, giữ dữ liệu và checkpoint.

## Kiểm thử

JDK 21, Maven Wrapper tại services/document-service. MongoDB 8 replica set d05, database d03_pages_fixture qua DOCUMENT_PAGES_TEST_MONGODB_URI. Redis 7.4 với AOF always qua P03_REDIS_PORT. MinIO riêng qua D03_S3_TEST_ENDPOINT, D03_S3_TEST_ACCESS, D03_S3_TEST_SECRET. Tất cả dùng loopback.

```powershell
.\mvnw.cmd -q "-Dtest=VersionedVectorStoreIntegrationTest,VersionedEmbeddingWorkerIntegrationTest,OpenAiEmbeddingProviderTest,CommittedChunkReaderIntegrationTest,ChunkingServiceTest,ExtractionCommitServiceTest,EmbeddingConfigurationTest,IndexPublicationIntegrationTest,RedisExtractionWorkerTest,SafeExtractionAcknowledgerTest,CourseVectorSearchIntegrationTest" test
```

Lượt đầu 73 PASS và 2 SKIP thiếu S3. Chạy lại RedisExtractionWorkerTest với MinIO đạt 22/22, tổng cộng 75 ca khác nhau đã qua. Các ca MockMvc dùng MongoDB thật, provider và Tenant mô phỏng. D05 có test HTTP loopback riêng. Không suy ra E2E với model thật hay Chat. Review độc lập đồng ý push nhánh riêng sau sửa gia hạn claim, trạng thái lỗi, giới hạn request và thứ tự đồng điểm.

## Bổ sung sau khi rà soát tối 20/12

- Embedding ngừng ngắn không còn làm tài liệu FAILED sau khoảng một phút. Khi hết lượt thử, `INDEXING_FAILED` được phép xử lý lại. Lượt thử lại dùng trang đã trích xuất, xóa vector chưa xuất bản của generation đó rồi đưa về hàng chờ lập chỉ mục.
- Một tài liệu có index thiếu hoặc sai không còn làm cả khóa học trả 503. Tài liệu đó bị bỏ qua và ghi cảnh báo. Khi không còn tài liệu nào dùng được, API vẫn trả 503.
- Khi `NOTIFICATION_EVENTS_ENABLED=true`, chủ tài liệu nhận `document.completed` hoặc `document.failed`. Sự kiện ghi cùng transaction với trạng thái, mỗi lượt xử lý một sự kiện.

Toàn bộ test Document với MongoDB 8, Redis 7.4 và MinIO: 360 ca, 345 PASS, 14 SKIP, 1 ERROR. Ca lỗi là AutomaticStorageRetryIntegrationTest, dừng ở bước tìm container sandbox D03 có sẵn nên chưa kiểm tra được. Ca này bị bỏ qua khi không cấu hình S3.

## Phụ thuộc

Chưa có contract probe index cho Retrieval. Giữ readiness của Retrieval đóng khi thiếu probe. Chưa chạy trên model thật, chưa đo chất lượng truy xuất hoặc xác nhận thu hồi quyền với hệ thống thật. Chưa triển khai API xóa tài liệu course và cleanup vector do thiếu contract. Không bật production trước khi chốt các điều kiện này.
