# Linh implementation

## Task
2026-12-19-linh-implementation, Codex, worktree 02fd, codex/linh-ingestion-retrieval at cbfc1fffd7d09bec8c4e8b8a83217eac044f51b7. “Thực hiện liên tục các nhiệm vụ trong phạm vi được phép.” Input is the supplied Scout in CODEX_LINH_IMPLEMENTATION.md.

## Approved decisions
2026-12-19, user request to implement in priority order, preserve existing code and proceed around blockers. Local commits only. No new API approval implied.

## Stage log
### Brainstorm
Existing D05, delete and provider contract gates apply. Keep usable integration work independent of external contracts. See [options](../reports/2026-12-19/2026-12-19-linh-implementation-brainstorm.md).

### Plan
[Approved local scope](../plans/2026-12-19/linh-implementation.md). Origin main fetched and identical to Scout. Existing untracked .codex remains outside scope.

### Cook and verification, 44f9ee0 feat(document): build course chunks from verified extraction snapshots

Branch codex/linh-ingestion-retrieval
Commit 44f9ee01052a431f2a62f639922623bc8ad6e07c
Parent cbfc1fffd7d09bec8c4e8b8a83217eac044f51b7

services/document-service/.env.example
services/document-service/README.md
services/document-service/src/main/java/com/linh/document/services/extraction/impl/CommittedChunkReader.java
services/document-service/src/test/java/com/linh/document/services/extraction/impl/CommittedChunkReaderIntegrationTest.java

AC2 PASS 35 tests, including four real Mongo/PDFBox cases. Read-only indexing input. No D05 activation or external object store. Independent acceptance pending.

### Cook and verification, 2204deb fix(document): fence worker claims and completion against course deletion

Branch codex/linh-ingestion-retrieval
Commit 2204debf93388f36b2264d0a84cc9c3a15b3f14d
Parent 44f9ee01052a431f2a62f639922623bc8ad6e07c

services/document-service/src/main/java/com/linh/document/services/business/IngestionLifecycleService.java
services/document-service/src/test/java/com/linh/document/services/business/DocumentOperationsMongoTest.java

AC3 legacy worker guard PASS 28 tests after reproducing four failures. No course deletion route or cleanup contract. Separate full regression running. Independent acceptance pending.

### Cook and verification, a1ed677 feat(retrieval): manage the Document HTTP client behind an index readiness check

Branch codex/linh-ingestion-retrieval
Commit a1ed6774f22b30634ffce96c2e68c89f54097897
Parent 2204debf93388f36b2264d0a84cc9c3a15b3f14d

services/retrieval-service/README.md
services/retrieval-service/app/api/routes/health.py
services/retrieval-service/app/api/routes/retrieval.py
services/retrieval-service/app/clients/document_provider.py
services/retrieval-service/app/main.py
services/retrieval-service/tests/integration/test_retrieval_app_flow.py

AC5 PASS 961 pytest cases and scoped Ruff. Real HTTP adapters with loopback fixture responses. Default runtime remains closed pending the Document contract and an owner probe. Independent acceptance pending.

### Cook and verification, a0cfbc3 test(retrieval): isolate Vietnamese query drafts by evaluation split

Branch codex/linh-ingestion-retrieval
Commit a0cfbc35ba9a1334ca1ae6788ff257bd76dd639e
Parent a1ed6774f22b30634ffce96c2e68c89f54097897

services/retrieval-service/evaluation/README.md
services/retrieval-service/evaluation/review/vi-queries.jsonl
services/retrieval-service/tests/evaluation/test_vi_review.py

AC6 PASS 287 evaluation tests, Ruff, 39 synthetic cases matched and 16 diagnostic cases detected. Eight draft queries excluded pending human labels. Live latency unavailable. Independent acceptance pending.

### Cook and verification, 78b1773 test(retrieval): check Vietnamese drafts against the frozen split manifest

Branch codex/linh-ingestion-retrieval
Commit 78b1773002a5447db494348d4e2b4dbade57ecad
Parent a0cfbc35ba9a1334ca1ae6788ff257bd76dd639e

services/retrieval-service/tests/evaluation/test_vi_review.py

AC6 PASS split manifest and draft exclusion, 962 pytest, full Ruff check and format PASS after correcting the new test layout. Labels still pending. Independent acceptance pending.

### Cook and verification, 57c74c8 test(document): verify upload replay through extraction and course chunking

Branch codex/linh-ingestion-retrieval
Commit 57c74c816aaa6386e14e1a8e2c5d8e970dd48fa1
Parent 78b1773002a5447db494348d4e2b4dbade57ecad

services/document-service/src/test/java/com/linh/document/services/queue/impl/DurableUploadExtractionIntegrationTest.java

AC2 and AC6 PASS durable HTTP PDF upload through MinIO, Redis, Mongo and D04 with stub authorization. Maven 294 PASS, 11 SKIP, zero failures or errors. Live index and Chat unavailable. Independent acceptance pending.

### Test

**PARTIAL**. [Lệnh, môi trường, lỗi tái hiện và kết quả từng tiêu chí](../reports/2026-12-19/2026-12-19-linh-implementation-test.md). Document 294 PASS, 11 SKIP. Retrieval 962 PASS, Ruff check và format PASS. Synthetic 39/39 đúng kỳ vọng và phát hiện 16/16 tình huống thử lỗi. Không tính điểm dựa trên 8 truy vấn nháp mới.

### Review

[REQUEST CHANGES cho nghiệm thu toàn bộ](../reports/2026-12-19/2026-12-19-linh-implementation-review.md). Tự kiểm tra diff tại 57c74c8. Không push, merge, đổi quyền hay sửa cổng CI.

### Phần còn thiếu

1. Linh cần cung cấp nhánh hoặc bundle chứa 8d3314b, 507a3be, b060997. `git ls-remote origin 'refs/heads/*d05*' 'refs/heads/*D05*'` không có kết quả và cả ba commit đều không có ở clone này. Chưa port migration 002 hoặc worker. D04 đã có tokenizer và alias nhưng chưa xác nhận dimension, metric, normalization và phiên bản index.
2. Chủ Document và Tenant cần xác nhận hợp đồng xóa course, quyền và vòng đời cleanup. Chưa có bằng chứng hoàn quota một lần khi xóa course. Không suy diễn từ personal delete.
3. Đối chiếu [Document v1](../../contracts/openapi/document.v1.yaml), [operations](../../contracts/openapi/document-operations.v1.yaml) và [đề xuất Retrieval](../../services/retrieval-service/docs/document-provider-contract-provisional.md) trước khi duyệt vector search và probe index. Mặc định Retrieval vẫn trả 503. Không có đường tắt qua DB.
4. Thanh Tâm cần duyệt nhãn và phối hợp kiểm thử citation sau khi có READY thật. Chưa chạy E2E xóa hoặc thu hồi quyền sau Chat. H11–H13 ngoài phạm vi.
5. CI01 cần xem xét danh sách tệp được duyệt. `git diff --no-renames --name-only origin/main...HEAD | bash .github/scripts/check-auth-scope.sh` trả 1 ở CommittedChunkReader.java. Chưa có review độc lập hoặc kết quả CI từ xa.

### Hợp nhất vào codex/linh-document-ingestion

Các commit được chuyển sang nhánh này trên main 6e077cb. SHA ở các mục trên thuộc nhánh cũ codex/linh-ingestion-retrieval. Phần còn thiếu 1 đến 4 vẫn giữ nguyên. Mục 5 đã cập nhật pin cho cổng Auth, còn chờ review độc lập.

| Commit | Nội dung |
| --- | --- |
| 325874e, 359e882, 4c92514 | Chia chunk từ bản trích xuất đã xác minh, chặn worker cũ, test upload lặp |
| 215dd78 | Sửa lỗi biên dịch khi ghép với thông báo mới trên main |
| 5160a17 | Không gửi thông báo FAILED khi lease hết hạn cho tài liệu đang xóa hoặc đã xóa. Test lỗi trước sửa, pass sau sửa |
| f446ccd, be61b33, af5938d, cd4ef79 | HTTP client và readiness của Retrieval, truy vấn nháp tiếng Việt, từ chối cookie từ Document |

Kết quả trên nhánh này: Document 311 ca, 300 PASS, 11 SKIP (2 MongoReplicaFailoverTest, 9 RedisAclPersistenceTest cần binary riêng). Retrieval 963 PASS, Ruff check và format PASS. Node build, typecheck PASS, test/*.test.js 55 PASS, 6 SKIP trên Windows. Upstream Document trong test Retrieval vẫn là giả lập.

### Chốt hợp đồng tìm kiếm L01, reranker và test ba dịch vụ

Tam chốt L01 ngày 19/12/2026 theo quyền Linh giao. [Bảng quyết định](../architecture/document-contract-v1.md), [hợp đồng](../../contracts/openapi/document.v1.yaml) và [ví dụ](../../contracts/examples/document-vector-search.v1.json). Việc này giải quyết phần hợp đồng của mục 3 trong Phần còn thiếu. Document vẫn chưa có API vector search chạy thật, nên Retrieval mặc định vẫn trả 503.

| Commit | Nội dung |
| --- | --- |
| 5fac76f | Nối reranker B vào luồng tìm kiếm, mặc định tắt. Tắt thì B bị từ chối 422, A giữ nguyên thứ tự và dạng phản hồi |
| ace8d30 | Document báo 409 INDEX_VERSION_MISMATCH thì Retrieval trả 503 cùng mã, không còn là 502 |
| 9561f0e | Thống nhất đường dẫn, trường và mã lỗi; Retrieval tạo evidenceId |
| e110cf7 | Test Chat, Retrieval, Document qua HTTP nội bộ. Auth, Tenant, Document và LLM là giả lập |

Kết quả: Retrieval 1006 PASS, Ruff check và format PASS. Bỏ phần xử lý 409 thì ca stale-index trong test ba dịch vụ FAIL đúng như mong đợi.

Giới hạn: chưa chạy mô hình reranker thật trong luồng tìm kiếm. Chat vẫn chỉ gửi biến thể A, muốn dùng B phải sửa Chat. Chưa có API để Chat kiểm tra nguồn còn hiệu lực. Chưa có review độc lập.
