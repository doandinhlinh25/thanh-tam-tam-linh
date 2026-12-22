# E2E thật với Qwen3: Kong, xóa tài liệu, quyền và hoàn quota

Nhánh `codex/linh-live-index-e2e` dựa trên `main` `430c205`. Báo cáo này nối tiếp
[linh-auto-ready.md](../linh-auto-ready.md). Lượt này làm nốt phần Codex bỏ dở và vá hai lỗ hổng mà
review trước đã chỉ ra. Chưa nghiệm thu D03 hay MVP.

## Thay đổi

| Commit | Nội dung |
| --- | --- |
| `de6a41d` | Ca `test_live_document_kong_persists_citation`: câu hỏi đi qua Kong TLS vào Chat API thật, Chat gọi Retrieval và Document trên loopback. Kiểm tra trích dẫn lưu trong MongoDB khớp chunk, trang và index đã publish. Driver `kong_chat_driver.py` chuyển log của Chat sang stderr để stdout chỉ còn JSON kết quả, và xóa database Chat tạm sau mỗi lượt. |
| `91007cd` | Lỗ hổng 1. Phần purge và xóa tách thành test riêng `purgesAndDeletesWithRealQwen`, chỉ chạy khi có cả `DOCUMENT_QWEN_IT=true` và `DOCUMENT_CLEANUP_IT=true`. Thiếu cờ thì JUnit báo SKIPPED, không còn PASS mà không kiểm gì. |
| `651fe8e` | Lỗ hổng 2. Xóa đi qua `CourseDocumentDeletionController` thật. Quyền do route `/internal/reporting/authorize` và `CourseService` thật của Tenant quyết định, chạy bằng fixture `src/test/node/tenant-delete-authorization.mts` trên loopback với database dùng một lần. Chỉ danh tính Auth sau cookie `tokenAdmin` là giả. Sổ dung lượng bật thật (`StorageQuotaService` enabled). |
| `9a85b96` | Pin blob cho các tệp trên trong `check-auth-scope.sh`, thêm tệp mới vào `ci-approved-d03-scope.test.js`, cập nhật hash gate `c7a528b…` trong `auth-features.yml`. |

## Kết quả kiểm tra quyền và quota

Đo trong `purgesAndDeletesWithRealQwen`, index `qwen3e-0.6b-1024-v1`, có một tài liệu đối chứng cùng course.

- Sinh viên của course gọi DELETE nhận **404** `RESOURCE_NOT_FOUND`, và GET tiến độ cũng nhận 404. Tenant ẩn course thay vì trả 403. Đây là hành vi hiện có của Tenant, test giữ đúng như vậy.
- Người không thuộc tenant đang chọn nhận **403**. Chủ của tenant khác, khi chọn tenant của mình, nhận **404**.
- Sau ba lần bị từ chối, chưa có job xóa nào, tài liệu vẫn `COMPLETED` và tìm kiếm vẫn trả cả hai tài liệu.
- Giảng viên được phân công nhận **202**, trạng thái `DELETING`. Tìm kiếm chỉ còn tài liệu đối chứng ngay lúc đó.
- Trước khi xóa, sổ ghi 2 tệp đã commit. Khi cleanup xong (`DONE`), sổ còn 1 tệp và `usedBytes` giảm đúng bằng kích thước tài liệu. Bản ghi `course:{documentId}` chuyển sang `released`, tài liệu đối chứng vẫn `committed`.
- Chủ tenant gọi DELETE lần hai nhận **200** `DELETED` với cùng `deletionId`. Sau đó chạy thêm `sweep()` và `reconcile()`, sổ dung lượng giữ nguyên. Khoản hoàn chỉ diễn ra một lần.
- Vector, trang trích xuất và nguồn S3 của tài liệu bị xóa hết. Nguồn của tài liệu đối chứng còn nguyên.

## Lệnh đã chạy

Máy Windows 11, JDK 21, Node 24, Python 3.13. Sandbox loopback gồm MongoDB 8 replica set sạch
(`127.0.0.1:27196`), Redis 7.4 AOF, MinIO, vLLM CPU phục vụ Qwen3 ở `127.0.0.1:8090` và
Kong 3.9.1 (`linh-live-kong`, `127.0.0.1:18443`). Kong dùng route Chat lấy từ
`infrastructure/gateway/kong/kong.yml`, chỉ đổi upstream sang `host.docker.internal:18286`.

```
# services/document-service, biến môi trường chung:
#   DOCUMENT_PAGES_TEST_MONGODB_URI=mongodb://127.0.0.1:27196/d03_pages_fixture?directConnection=true
#   P03_REDIS_PORT, D03_S3_TEST_ENDPOINT, D03_S3_TEST_ACCESS, D03_S3_TEST_SECRET (MinIO dùng một lần)
#   KONG_TEST_CERTS = hai chứng chỉ mặc định của container Kong
#   CHAT_TEST_DEPS = thư mục chứa pymongo cho driver Chat

DOCUMENT_QWEN_IT=true DOCUMENT_CLEANUP_IT=true DOCUMENT_CHAT_FLOW_IT=true DOCUMENT_KONG_IT=true \
  ./mvnw test -Dtest='QwenReadyIT,AutomaticExtractionWorkerTest'
DOCUMENT_QWEN_IT=true DOCUMENT_CHAT_FLOW_IT=true ./mvnw test -Dtest='QwenReadyIT#servesPublishedPdfToRetrieval'
```

| Bộ test | Kết quả |
| --- | --- |
| `QwenReadyIT` với Kong | 6 chạy, 5 PASS, 1 SKIP. Ca bị bỏ qua là ca mất model, cần người vận hành dừng và bật sidecar. Pytest bên trong: 6 PASS, gồm ca Kong. PDF 1, 2 và 3 trang đều READY (3 trang ra 2 chunk). |
| `QwenReadyIT#servesPublishedPdfToRetrieval` không có Kong | PASS. Pytest: 5 PASS, ca Kong SKIP, kiểm đúng 6 lượt gọi Document. |
| `AutomaticExtractionWorkerTest` với cả hai cờ | 5/5 PASS, gồm `purgesAndDeletesWithRealQwen`. |
| `AutomaticExtractionWorkerTest` không có cờ | 1 PASS, 4 SKIP. Ca cleanup báo SKIPPED. |
| Hồi quy Document trên MongoDB sạch, không bật Qwen | 78 test: 72 PASS, 6 SKIP (đều là ca cần Qwen). Gồm `CourseVectorSearchIntegrationTest` 9, `CourseDeletionMongoTest` 7, `CourseDeletionHttpTest` 3, `RedisExtractionWorkerTest` 22, `IndexPublicationIntegrationTest` 8, `VersionedEmbeddingWorkerIntegrationTest` 6, `OpenAiEmbeddingProviderTest` 6, `SafeExtractionAcknowledgerTest` 4, `EmbeddingConfigurationTest` 4. |
| Retrieval `pytest tests` | 1028 PASS, 6 SKIP. `ruff check` và `ruff format --check` sạch. |
| `infrastructure/sandbox/test_qwen_cpu_fixture.py` | 2 PASS. |
| Gate `check-auth-scope.sh` | PASS. |
| `test/ci-approved-d03-scope.test.js` | 6 PASS, 10 SKIP. Mười ca này tự bỏ qua trên Windows, CI Linux sẽ chạy. |

Sau mỗi lượt, MongoDB sạch không còn database `d03_tenant_*` hay `tt_chat_test_*`.

## Chưa kiểm

- Sự kiện `document.deleted` chưa có chủ Notification duyệt, nên chưa kiểm. Test chạy với `events=false`.
- Auth chưa chạy thật. Danh tính sau cookie là giả, CSRF và Origin vẫn đi qua kiểm tra thật của Tenant.
- Kong chỉ đứng trước Chat. Route xóa tài liệu qua Kong (PR #78) chưa có trong E2E này.
- Upload qua API, giới hạn dung lượng khi upload và hạn mức Tenant thật (`StoragePolicyGateway`) chưa chạy. Hạn mức trong test là giá trị giả 1 MiB.
- Ca mất model (`DOCUMENT_QWEN_OUTAGE_IT`) cần người vận hành nên không chạy lại.
- Container MongoDB `linh-live-mongo` mà Codex dựng còn ba database `tt_chat_test_*` từ các lượt chạy trước khi thêm bước xóa. Đây là dữ liệu sandbox, chưa xóa.
