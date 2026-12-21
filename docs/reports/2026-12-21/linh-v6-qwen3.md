# Qwen3 cho Document trên sandbox

Nhánh `codex/linh-v6-qwen3`, nền `9dc0fd8`. Document chạy trên host. Máy demo chưa chốt. Bản thử dùng Docker Linux x86_64, CPU AVX2, giới hạn bộ nhớ Docker 3,67 GiB. Deployment là `Qwen/Qwen3-Embedding-0.6B@97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3`, chỉ mục `qwen3e-0.6b-1024-v1`.

## Chuẩn bị và chạy offline

Từ thư mục gốc, chạy hai lệnh tải khi còn mạng. Cache nằm trong volume `document-qwen3_weights`. Máy tách mạng cần chuẩn bị image và volume trước khi ngắt mạng. Không đưa volume vào Git.

```powershell
$compose = 'infrastructure/sandbox/embedding.compose.yaml'
docker compose -f $compose pull embedding-model
docker compose -f $compose run --rm --no-deps embedding-download
```

Khi chạy offline, chỉ khởi động service sau. Không chạy cả profile vì sẽ kích hoạt lại bước tải. Model dùng cache chỉ đọc. Chờ health trả 200 rồi kiểm tra giao thức và độ trễ với văn bản tổng hợp.

```powershell
docker compose -f $compose up -d --pull never embedding-model
docker compose -f $compose logs --tail 40 embedding-model
curl.exe --fail http://127.0.0.1:8090/health
python infrastructure/sandbox/qwen_smoke.py --benchmark
docker compose -f $compose restart embedding-model
# Chờ health trả 200 rồi chạy lại smoke trước khi bật Document.
```

Smoke kiểm tra tên deployment, thứ tự theo index, số phần tử và 1024 chiều hữu hạn, loại vector không. Bỏ `--benchmark` để chỉ kiểm tra một request. Với cờ này, sau một request khởi động, đo 20 câu hỏi và một batch 8 đoạn. Không dùng số đo tìm kiếm MongoDB thay cho độ trễ nhúng.

### Giới hạn của cấu hình CPU thử nghiệm

Đã tải 10 file từ snapshot cố định bằng image CPU `v0.35.0-x86_64` (digest `sha256:5af55dea0e78377c16e1c54d328e6a39134d62ea6c88374fd6bebe2918977a35`). Giữ `/dev/shm` riêng 256 MiB vì engine cần ít nhất 160 MiB. Cache 1 GiB vượt mức bộ nhớ còn lại khi khởi động. Với 128 MiB cache, vLLM báo chiều dài tối đa 1024 token thay vì 32768.

Giới hạn 1024 token Qwen áp dụng cho toàn bộ đầu vào, kể cả instruction. Đây là giới hạn sandbox nhỏ, không phải cam kết về độ dài truy vấn cho production. Không suy ra độ dài Qwen từ 512 token cl100k. Kiểm tra đầu vào bằng tokenizer đúng revision và dừng nếu vượt giới hạn. Không gửi tham số cắt văn bản. Trên máy demo cần chọn lại cache và giới hạn theo bộ nhớ, rồi chạy lại smoke.

## Bật và hoàn tác

Giữ cả hai cờ tắt đến khi smoke và restart qua. Nạp các giá trị `DOCUMENT_EMBEDDING_*` trong `services/document-service/.env.example` vào môi trường tiến trình Document. Xác nhận biến instruction có xuống dòng thật hoặc chuỗi `\n`, không có dấu nháy bao quanh giá trị runtime. So sánh có và không instruction bằng cách để trống biến này ở lượt thứ hai. Không thay nội dung tài liệu.

Chỉ trong sandbox có PDF được phép, bật `DOCUMENT_CHUNKING_ENABLED` và `DOCUMENT_EMBEDDING_ENABLED`, khởi động lại Document. Kiểm tra 3–5 PDF, READY, model, revision và indexVersion trong activeVectorIndex, đối chiếu số vector với số chunk cùng generation và phạm vi trang. Thử PDF scan, mất model, retry, reprocess, restart worker và event trùng trước khi cho phép traffic. Khi thay revision phải cập nhật pin D04, D05 và sidecar đồng bộ rồi tạo indexVersion mới. Không tự chuyển generation khi chưa kiểm tra.

Để dừng thử nghiệm, ngắt traffic thử, trả hai cờ về false, khởi động lại Document và chạy `docker compose -f $compose stop embedding-model`. Giữ dữ liệu, volume và generation trước để phục hồi với đúng cấu hình cũ.

## Kiểm thử cục bộ

- `5a01ec0` từ `9dc0fd8` thay cấu hình chunking, embedding, CourseVectorSearch, cấu hình mẫu, contract và test. MongoDB 8 replica set tạm, PDF fixture và provider mô phỏng. 42 PASS, 0 SKIP.
- `6a1f460` từ `5a01ec0` ghim 8 blob Document và hash gate. `d3618e9` từ `6a1f460` thêm Compose và script smoke. Compose config hợp lệ, kiểm tra validator với 9 mẫu hợp lệ và lỗi đều qua. `59679d8` từ `d3618e9` ghim hai file sandbox và cập nhật hash gate. Auth scope PASS, Node 6 PASS và 10 SKIP trên Windows. Dùng `git show --name-only <SHA>` để xem danh sách file từng commit.

```powershell
# Từ services/document-service, trỏ tới replica set cục bộ dùng riêng cho test.
$env:DOCUMENT_PAGES_TEST_MONGODB_URI='mongodb://127.0.0.1:27166/d03_pages_fixture?directConnection=true'
.\mvnw.cmd -q "-Dtest=EmbeddingConfigurationTest,ChunkingServiceConfigurationTest,CourseVectorSearchIntegrationTest,VersionedEmbeddingWorkerIntegrationTest,IndexPublicationIntegrationTest,OpenAiEmbeddingProviderTest,CommittedChunkReaderIntegrationTest" test
```

### Đo tìm kiếm 1024 chiều

Dùng tạm CourseVectorSearchLoadIT từ commit `6946eb9` của v5, đổi duy nhất chiều profile từ 384 sang 1024. Chạy `.\mvnw.cmd -q "-Dtest=CourseVectorSearchLoadIT" test` trên cùng replica set. 1 PASS. Seed 20261221, 3 lượt làm nóng, 30 truy vấn tuần tự, top 10, Tenant và embedding mô phỏng. Trong lúc đo, máy đồng thời tải image. Cần đo lại trên máy demo trước khi quyết định giảm chiều.

| Vector | p50 (ms) | p95 (ms) |
| ---: | ---: | ---: |
| 100 | 163,41 | 203,84 |
| 1.000 | 350,67 | 636,80 |
| 5.000 | 1.566,26 | 2.019,43 |

## Lỗi B2 ban đầu tại 669adb9

Commit `228fa2e` từ `59679d8` điều chỉnh bộ nhớ trong Compose cùng hai pin CI phụ thuộc trực tiếp. Compose config và Auth scope PASS. Khởi động bằng cache chỉ đọc với `--pull never`, `HF_HUB_OFFLINE=1`, `TRANSFORMERS_OFFLINE=1` thành công. `GET /health` trả 200. Hai lần POST tới `/v1/embeddings` với `dimensions=1024`, `encoding_format=float` và deployment đã ghim đều trả HTTP 400. Server báo `does not support Matryoshka embeddings; dimensions must be unset (received dimensions=1024)`.

Lần thử ban đầu dừng tại đây. Lần chạy tiếp theo đã khắc phục lỗi bằng cách chỉ bỏ trường dimensions cho profile Qwen gốc đã ghim. Không tự thử lại bỏ tham số khi gặp HTTP 400 bất kỳ.

## Chạy lại với Qwen thật

Các commit trên cùng nhánh theo thứ tự cha → con. Xem file thay đổi bằng `git show --name-only <SHA>`.

- `669adb9 → 301e197 → 8c5c6f6` sửa profile, provider và smoke, cập nhật pin. 17 test cấu hình và HTTP qua. Tên deployment và vector 1024 chiều đã được xác minh bằng model thật. Sau lần khởi động offline, request đầu mất 24,41 giây. p95 của 20 câu hỏi tiếp theo là 658,71 ms. Batch 8 vượt timeout 30 giây.
- `8c5c6f6 → 9777264 → 514da59` điều chỉnh mẫu CPU thành batch 1, timeout 60 giây và ghim thay đổi. Smoke có benchmark qua. Request đầu lượt này 944,14 ms khi model đã nóng. 20 câu hỏi có p50 458,78 ms, p95 527,25 ms và tối đa 734,07 ms. Một batch 8 đoạn mất 33,65 giây. Đây là số đo CPU cục bộ, chưa đo trên máy demo.
- `514da59 → cf9ebc1 → e0190aa` dùng HTTP/1.1 ở client loopback và cập nhật pin. Trước khi sửa, cả ba PDF văn bản đều bị lỗi 400 do vLLM từ chối nâng cấp h2c. Sau sửa, ba PDF đều READY và test HTTP xác nhận request không yêu cầu nâng cấp.

## C. PDF → READY với Document và vLLM thật

`e0190aa → 5f58b1e → 50a1f1a` thêm QwenReadyIT, tái sử dụng fixture trích xuất và ghim hai file test. Cả hai cờ chunking và embedding chỉ bật trong Spring context của test. Mẫu CPU cần nạp rõ `DOCUMENT_EMBEDDING_BATCH_SIZE=1` và `DOCUMENT_EMBEDDING_TIMEOUT_MS=60000`. Nếu thiếu hai biến này, application.properties vẫn mặc định batch 8 và 10 giây.

Thử trên MongoDB 8 replica set tạm, PDFBox, D04, D05, vLLM offline và IndexPublication thật. PDF được tạo trong bộ nhớ. Test mô phỏng kho đối tượng, gọi trực tiếp worker và dùng lại job để kiểm tra tính lặp an toàn. Chưa kiểm thử đường upload qua S3, Redis giao lại sự kiện, corpus synthetic-se hay Chat E2E.

| PDF | Kết quả | Chunk | Vector |
| --- | --- | ---: | ---: |
| 1 trang | READY | 1 | 1 |
| 2 trang | READY | 1 | 1 |
| 3 trang | READY | 2 | 2 |
| Ảnh không có lớp chữ | Ledger FAILED, PDF_NO_TEXT | 0 | 0 |

Mỗi PDF có chữ đều đạt COMPLETED, activeVectorIndex khớp toàn bộ generation, bao gồm model, revision và `qwen3e-0.6b-1024-v1`. Test đối chiếu nội dung, phạm vi trang và chuẩn L2 của từng vector 1024 chiều. Xử lý lại job không tạo vector trùng. Với PDF ảnh, đã kiểm tra mã ngoại lệ PDF_TEXT_NOT_FOUND và trạng thái ledger, chưa kiểm tra trạng thái qua API.

Chạy từ thư mục gốc sau khi health và smoke qua. Dùng riêng một MongoDB tạm, đợi replica set có primary trước khi chạy Maven.

```powershell
docker run --rm -d --name linh-v6-ready -p 127.0.0.1:27166:27017 mongo:8.0 --replSet rs0 --bind_ip_all --wiredTigerCacheSizeGB 0.25
docker exec linh-v6-ready mongosh --quiet --eval 'rs.initiate()'
docker exec linh-v6-ready mongosh --quiet --eval 'db.hello().isWritablePrimary'
Set-Location services/document-service
$env:DOCUMENT_PAGES_TEST_MONGODB_URI='mongodb://127.0.0.1:27166/d03_pages_fixture?directConnection=true'
$env:DOCUMENT_QWEN_IT='true'
.\mvnw.cmd -q "-Dtest=EmbeddingConfigurationTest,ChunkingServiceConfigurationTest,CourseVectorSearchIntegrationTest,VersionedEmbeddingWorkerIntegrationTest,IndexPublicationIntegrationTest,OpenAiEmbeddingProviderTest,CommittedChunkReaderIntegrationTest,PdfBoxTextExtractorTest,QwenReadyIT" test
$env:DOCUMENT_QWEN_OUTAGE_IT='true'
.\mvnw.cmd -q "-Dtest=QwenReadyIT#resumesAfterModelOutageAndWorkerRestart" test
```

Trong terminal thứ hai tại gốc repo, chỉ thao tác trên sidecar thử nghiệm riêng. Khi thấy `QWEN_STOP_NOW`, chạy `docker compose -f infrastructure/sandbox/embedding.compose.yaml stop embedding-model`. Khi thấy `QWEN_START_NOW`, chạy `docker compose -f infrastructure/sandbox/embedding.compose.yaml up -d --pull never embedding-model`. Mỗi lần chờ tối đa 5 phút. Sau test dừng sidecar và chạy `docker stop linh-v6-ready` để xóa fixture tạm.

Đã tắt container sau vector thứ nhất. Test rút ngắn thời gian chờ bằng cách đưa publishAfter về quá khứ cho job thử nghiệm. Sau 8 lượt, tài liệu nhận INDEXING_FAILED, không có activeVectorIndex. Reprocess trả PROCESSING. Worker mới trong Spring context mới dùng lại bản trích xuất đã commit, đạt READY khi container trở lại và giữ đúng 2 vector sau khi gọi lại job. Không khởi động lại toàn bộ JVM.

Hồi quy Java 51 PASS, 1 SKIP là ca mất model đã chạy riêng và PASS trong 144,2 giây. Tổng 52 ca riêng biệt qua. Auth scope PASS, Node 6 PASS và 10 SKIP trên Windows. Chưa nghiệm thu trên main.

Dataset và q-013 chờ Tam. Contract xóa course và hoàn quota chờ Duy Tâm. Probe index chờ Linh và Tam. Kong Q&A chờ Người 2 và 4. Đánh giá tiếng Việt chờ corpus được duyệt và nhãn độc lập. Không thay đổi dữ liệu hoặc nhánh cleanup v5.
