# Document và Retrieval trên sandbox

## Khởi động và kiểm tra

Chạy từ gốc repo trên máy CPU đủ RAM và có quyền tải model. Dùng một project riêng.
Không chạy lại Compose trên stack đang có dữ liệu của nhóm khác.

```sh
docker compose -f infrastructure/sandbox/embedding.compose.yaml --profile embedding up --exit-code-from embedding-download embedding-download
docker compose -f infrastructure/sandbox/embedding.compose.yaml --profile embedding up -d embedding-model
python infrastructure/sandbox/qwen_smoke.py --benchmark
```

Cấu hình [Document](../../services/document-service/README.md) và
[Retrieval](../../services/retrieval-service/README.md). Nếu dùng container, bảo đảm
Document và sidecar cùng network namespace vì provider gọi 127.0.0.1.
Compose sandbox cơ bản không tự truyền các cờ này hay khởi chạy Kong và Retrieval.

Trên sandbox đã xác nhận, bật cả `DOCUMENT_CHUNKING_ENABLED=true` và
`DOCUMENT_EMBEDDING_ENABLED=true`. Thiếu chunking thì Spring không tạo được
CommittedChunkReader. `cl100k_base` chỉ ước lượng chiều dài, cần đo lại bằng Qwen.
Đặt `ACTOR_DELEGATION_ENABLED=true` ở Auth, Tenant và Document. Document dùng
`DOCUMENT_ACTOR_AUTH_URL` trỏ tới `/internal/authorization/actor-delegation` của Tenant.
Ghép RETRIEVAL_SERVICE_TOKEN của Tenant với RETRIEVAL_TO_TENANT_TOKEN của Retrieval.

### Sandbox CPU ít RAM

Nếu vLLM không khởi động được, dùng Transformers từ cùng image để chạy một đầu vào mỗi lần.
Chỉ dùng trên máy thử riêng với dữ liệu tổng hợp và Docker network tin cậy. Server thử nghiệm
không xác thực, chỉ publish ra loopback của host. Không chạy đồng thời với vLLM trên cổng 8090.
Cần image và volume `document-qwen3_weights` đã tải đúng revision như [hướng dẫn offline](../reports/2026-12-21/linh-v6-qwen3.md).
Không dùng chung index thử nghiệm này với môi trường triển khai.

Từ thư mục gốc trong PowerShell, chạy lệnh sau và chờ `/health` trả 200.

```powershell
$sandbox=(Resolve-Path infrastructure/sandbox).Path
docker run --rm -d --name linh-ready-qwen-cpu `
  --memory=1350m --memory-swap=1700m --cpus=2 -p 127.0.0.1:8090:8000 -v document-qwen3_weights:/models:ro `
  --mount "type=bind,source=$sandbox/qwen_cpu_fixture.py,target=/sandbox/qwen_cpu_fixture.py,readonly" `
  --mount "type=bind,source=$sandbox/qwen_smoke.py,target=/sandbox/qwen_smoke.py,readonly" `
  -e QWEN_SANDBOX=1 -e HF_HOME=/models -e HF_HUB_OFFLINE=1 -e HF_HUB_DISABLE_TELEMETRY=1 `
  -e OMP_NUM_THREADS=2 -e TOKENIZERS_PARALLELISM=false `
  --entrypoint python3 vllm/vllm-openai-cpu:v0.35.0-x86_64 -B /sandbox/qwen_cpu_fixture.py
curl.exe --fail http://127.0.0.1:8090/health
python infrastructure/sandbox/qwen_smoke.py
```

Giới hạn 1.024 token, 16 KiB mỗi yêu cầu. Dùng `DOCUMENT_EMBEDDING_BATCH_SIZE=1` và
`DOCUMENT_EMBEDDING_REQUEST_DIMENSIONS=false`. Không dùng `--benchmark` vì phép đo đó gửi batch 8.
Kiểm tra khởi động bằng `docker logs --tail 5 linh-ready-qwen-cpu`. Dừng bằng
`docker stop linh-ready-qwen-cpu` sau khi chạy test. Không xóa volume chứa model.

### Kiểm thử worker độc lập

Dùng MongoDB replica set, MinIO và Redis AOF riêng trên loopback. Thiết lập
`DOCUMENT_PAGES_TEST_MONGODB_URI` với DB `d03_pages_fixture` và `directConnection=true`,
`P03_REDIS_PORT`, `D03_S3_TEST_ENDPOINT`, `D03_S3_TEST_ACCESS`, `D03_S3_TEST_SECRET`
trong phiên thử nghiệm. Test tạo DB `d03_auto_*`, bucket và consumer group riêng,
cần quyền tạo chúng. Hủy fixture dùng một lần khi xong. Không dùng dữ liệu của nhóm khác.

```powershell
$env:DOCUMENT_QWEN_IT='true'
Set-Location services/document-service
.\mvnw.cmd -q "-Dtest=AutomaticExtractionWorkerTest" test
```

Yêu cầu cả 4 ca chạy, không skip. Kiểm tra đường đi từ PDF tổng hợp trong MinIO,
metadata và sự kiện Redis đến READY, PEL rỗng, vector 1.024 chiều và probe thật.
Ca mất kết nối và giao sớm dùng embedding giả để tách lỗi recovery khỏi độ trễ model.
Test không gọi API upload hay Kong.

### Bật worker tự động trên sandbox

Chọn một group duy nhất cho pipeline và một consumer ổn định, riêng cho từng replica.
Trên Redis sandbox mới, chạy `XGROUP CREATE document-ingestion d03-ready 0-0 MKSTREAM`
trong phiên redis-cli đã xác thực. Với group đã có, kiểm tra `XINFO GROUPS document-ingestion`
và dùng lại tên cũ. Không đặt lại offset. Consumer cần quyền XREADGROUP, XPENDING và XACK
trên stream này. Khởi động Document với biến môi trường của tiến trình sau khi smoke qua.

```dotenv
DOCUMENT_CHUNKING_ENABLED=true
DOCUMENT_EMBEDDING_ENABLED=true
DOCUMENT_EMBEDDING_REQUEST_DIMENSIONS=false
DOCUMENT_EMBEDDING_BATCH_SIZE=1
DOCUMENT_EMBEDDING_TIMEOUT_MS=60000
DOCUMENT_EXTRACTION_WORKER_ENABLED=true
DOCUMENT_EXTRACTION_PENDING_RECOVERY_ENABLED=true
DOCUMENT_EXTRACTION_PENDING_RECOVERY_GROUP=d03-ready
DOCUMENT_EXTRACTION_PENDING_RECOVERY_CONSUMER=document-1
```

Giữ model, revision, index version, dimension và port từ `services/document-service/.env.example`.
Worker yêu cầu cấu hình embedding, recovery và group đã tồn tại khi khởi động.
Mỗi lượt đọc một sự kiện mới. Nhánh recovery chỉ đọc lại sự kiện pending của cùng consumer.
Khi khởi động lại, giữ nguyên tên consumer để tiếp tục xử lý. Không bật hai replica cùng tên.
ACK chỉ diễn ra sau khi kiểm tra bằng chứng commit trích xuất hoặc quyết định kết thúc bền vững.
IndexPublication đọc MongoDB độc lập nên ACK chưa chứng minh index đã READY.
Để dừng, tắt DOCUMENT_EXTRACTION_WORKER_ENABLED và DOCUMENT_EXTRACTION_PENDING_RECOVERY_ENABLED,
khởi động lại và giữ nguyên stream, group, pending và dữ liệu MongoDB.

Khi chẩn đoán, tách bước upload (QUEUED), nhận event, trích trang (EXTRACTED/COMMITTED)
và publish (READY). Redis có event không đảm bảo đã có consumer.

1. Đặt service token qua secret store. Gọi GET nội bộ `/internal/v1/documents/index-status`
   với Authorization Bearer. Thiếu token phải trả 401. Chưa có generation thì ready=false.
2. Upload PDF text qua API bằng actor có quyền, lưu documentId và version.
   Kiểm tra job Redis giao lại cùng event. Đối chiếu COMPLETED/READY, activeGeneration
   bằng activeVectorIndex.operationId, model, revision và indexVersion. Đếm
   document_chunk_vectors theo tenantId, courseId, documentId, documentVersion,
   operationId và profile. Số chunkId duy nhất phải bằng chunkCount và tổng số vector.
   Đối chiếu pageFrom/pageTo với PDF và đếm token trên chính đầu vào gửi đi bằng
   tokenizer cùng revision, không truncate, tối đa 1024 kể cả token đặc biệt.
3. Kiểm tra /health/ready trả 200. Đổi riêng RETRIEVAL_EXPECTED_INDEX_VERSION và
   khởi động lại Retrieval, chờ 503. Khôi phục, kiểm 200. Dừng riêng model thử nghiệm,
   kiểm 503 rồi khôi phục 200. Không mở probe qua Kong.

## Đổi profile và rollback

Ghi lại profile và generation cũ. Đặt indexVersion mới cho mọi thay đổi revision,
chiều hay tiền xử lý. Giữ nguyên kho cũ trong lúc dựng index song song trên sandbox
riêng từ các PDF được phép. Worker chỉ nhận attempt EXTRACTED, COMMITTED,
D03_REGISTERED chưa publish hoặc PENDING tới hạn. Đổi env không tự reindex
các attempt đã publish. Dùng luồng upload mới trên bản thử nghiệm, đối chiếu lại
ID, ACL và citation. Chưa có lệnh chuyển hàng loạt giữ nguyên ID được xác nhận.
Không chỉnh tay trạng thái Mongo. Chỉ chuyển traffic sau khi xác nhận đủ tài liệu
và kiểm lại E1, D, G2. Nếu sai, trả traffic về stack/profile cũ và giữ dữ liệu mới
để điều tra. Tắt DOCUMENT_EMBEDDING_ENABLED nếu cần ngừng phục vụ.

Đo CourseVectorSearchLoadIT trên replica set riêng, đặt DOCUMENT_PAGES_TEST_MONGODB_URI
đến 127.0.0.1 và DB d03_pages_fixture. Trong services/document-service chạy
`./mvnw -Dtest=CourseVectorSearchLoadIT -Dload.dimension=1024 test`.
Nếu p95 toàn pha Document trên máy demo vượt 5 s, thử vLLM với
`--hf-overrides '{"is_matryoshka": true}'`, DOCUMENT_EMBEDDING_DIMENSION=512,
DOCUMENT_EMBEDDING_REQUEST_DIMENSIONS=true, DOCUMENT_EMBEDDING_INDEX_VERSION=qwen3e-0.6b-512-v1.
Đồng bộ RETRIEVAL_EXPECTED_EMBEDDING_DIMENSION và RETRIEVAL_EXPECTED_INDEX_VERSION,
reindex và đo lại cả chất lượng lẫn tốc độ.

## Xóa course document và purge

Cấu hình DOCUMENT_REPORTING_AUTH_URL tới `/internal/reporting/authorize` của Tenant
trước khi bật xóa. Thiếu URL có thể khiến yêu cầu hợp lệ trả 400.
Để kiểm tra hoàn dung lượng, dừng ghi cho tenant thử và
[khởi tạo sổ quota](../architecture/storage-quota-v1.md) trước khi upload.
Đặt DOCUMENT_STORAGE_TENANT_URL bằng origin của Tenant, bật
DOCUMENT_STORAGE_QUOTA_ENABLED sau khi khởi tạo. Kiểm tra usedBytes, reservedBytes,
allocatedBytes và fileCount trước upload, sau retry và sau xóa.

Chỉ dùng tài liệu thử có thể xóa. Cấp OPERATIONS_MIGRATION_URI cho đúng replica set sandbox.
Chạy `node scripts/operations-migrate.mjs document --dry-run`, kiểm danh sách thiếu,
chạy lại với `--apply` rồi `--dry-run`. Dừng nếu missing khác [] hoặc GetBucketVersioning
có Status, kể cả Suspended. Bật DOCUMENT_COURSE_DELETION_ENABLED trên stack đã xác nhận.
Kiểm ma trận [D](../reports/linh-e1.md) qua Kong. Ghi quota trước và sau, theo dõi
đến trạng thái kết thúc, gọi lại cùng yêu cầu và xác nhận cùng deletionId, quota chỉ hoàn một lần. Kiểm tất cả generation của tài liệu
không còn vector và không có evidence. Duy trì tài liệu đối chứng để phân biệt
kết quả rỗng với lỗi 503.

Chỉ bật DOCUMENT_VERSION_VECTOR_CLEANUP_READY cùng worker DOCUMENT_VERSION_CLEANUP_ENABLED
và token riêng khi xác nhận có xử lý vector. Purge một version thử, kiểm 0 vector
của version đó và version hiện tại vẫn tìm thấy. Tắt cờ khi gặp lỗi, đối soát job
đang chạy, giữ hàng đợi và dữ liệu. Tắt cờ không khôi phục object đã xóa.

Sự kiện document.deleted đã được Notification duyệt và tách cờ (#101): khi worker chạy
(NOTIFICATION_WORKER_ENABLED=true), Notification nhận và xác nhận document.deleted bất kể
cờ hiển thị; việc hiển thị cho người dùng do NOTIFICATION_DOCUMENT_DELETED_ENABLED (mặc
định false) quyết định. Vì vậy có thể bật NOTIFICATION_EVENTS_ENABLED=true cho Document
cùng với DOCUMENT_COURSE_DELETION_ENABLED, sau khi đã nâng cấp Tenant và thay mọi
reader/worker Notification theo thứ tự trong
[README Notification](../../services/notification-service/README.md) (tạm dừng worker cũ
trước). Cờ này cũng phát document.completed và document.failed; sự kiện xảy ra trước khi
bật cờ không được phát bù. Chỉ đặt NOTIFICATION_DOCUMENT_DELETED_ENABLED=true khi bản FE
đang triển khai đã hiển thị được loại document.deleted; tắt lại cờ này không mất thông báo
đã lưu.
