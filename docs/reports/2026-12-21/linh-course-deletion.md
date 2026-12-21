# Người 03 · Xóa tài liệu khóa học · Phần D

Nhánh `codex/linh-course-delete` dựa trên `origin/main` tại `9dc0fd8`. Bàn giao Platform trong PR #78 tại `a3116ac`. Review độc lập đã đồng ý push nhánh riêng tại `23667a1`. Chưa nghiệm thu production hoặc D03.

## Phạm vi và bằng chứng

Mỗi dòng ghi commit, parent và tệp thay đổi. Dùng `git show --name-only <commit>` để lấy đường dẫn đầy đủ. Ba commit CI chỉ cập nhật mã băm từng tệp trong `.github/scripts/check-auth-scope.sh` và mã băm script trong `.github/workflows/auth-features.yml`.

| Commit | Parent | Thay đổi | Kiểm tra cục bộ |
| --- | --- | --- | --- |
| 6876767 | 9dc0fd8 | Dùng lại d393bd0 từ v5 trong DocumentVersionCleanup và DocumentVersionMongoTest | 13 PASS |
| 619e710 | 6876767 | CI cho purge | Scope PASS, Node 6 PASS, 10 SKIP trên Windows |
| 193a2bd | 619e710 | CourseDocumentDeletionController, CourseDocumentDeletion, DocumentOperationsCors, DocumentVersionAuthorization, DocumentOperationsService, DocumentVersionService, application.properties, .env.example, CourseDeletionHttpTest, CourseDeletionMongoTest | 48 PASS |
| 4807d28 | 193a2bd | CI cho API | Scope PASS, Node 6 PASS, 10 SKIP trên Windows |
| 1806991 | 4807d28 | CourseDeletionCleanup, DocumentsRepository, DocumentVersionCleanup, DocumentVersionService, NotificationOutbox, UploadServiceImpl, IDocumentObjectStore, StorageQuotaService, S3DocumentObjectStoreImpl, CourseDeletionMongoTest, S3DocumentObjectStoreImplTest | 133 PASS, 0 FAIL/ERROR/SKIP |
| a68b9a2 | 1806991 | CI cho worker | Scope PASS, Node 6 PASS, 10 SKIP trên Windows |
| 0cdc360 | a68b9a2 | scripts/operations-migrate.mjs và test/operations-config.test.js | 11 PASS, apply rồi dry-run trên MongoDB riêng không thiếu index |
| 23667a1 | 0cdc360 | contracts/openapi/document-operations.v1.yaml và test/operations-config.test.js | 12 PASS, 13 PASS khi ghép thử PR #78 |

Worker, chặn ghi muộn, hoàn quota và tạo sự kiện đi cùng một commit vì chúng phải bảo đảm cùng điều kiện hoàn tất. Phạm vi kiểm thử Java gồm `CourseDeletionMongoTest`, `CourseDeletionHttpTest`, `DocumentVersionMongoTest`, `DocumentOperationsMongoTest`, `CourseVectorSearchIntegrationTest`, `S3DocumentObjectStoreImplTest`, `StorageQuotaMongoTest`, `UploadServiceImplTest`, `VersionedEmbeddingWorkerIntegrationTest`, `IndexPublicationIntegrationTest`, `MongoDocumentsRepositoryTest`, `RedisExtractionWorkerTest`, `SafeExtractionAcknowledgerTest`. Dùng MongoDB 8 replica set, MinIO và Redis 7.4 AOF trên loopback. Hai ca ACK từng thất bại khi chưa bật AOF đã qua sau khi sửa cấu hình fixture. HTTP dùng Tenant giả lập. Git merge-tree tạo cây `c5556ed` không xung đột, đã chạy test cấu hình trên cây này. Chưa chạy E2E qua Kong sống.

## Hành vi cần giữ

- DELETE và GET tiến độ đều gọi Tenant với `document:delete`, tenant đã chọn, cookie tokenAdmin, Origin và CSRF. Tenant quyết định quyền giảng viên và khóa học lưu trữ.
- Khi nhận yêu cầu, transaction ghi audit, đánh dấu DELETING và khóa xuất bản. Yêu cầu lặp dùng cùng deletionId. Giữ audit phục vụ ACK và bản ghi tối thiểu để chống xử lý lại.
- Worker xác nhận cả hai prefix S3 trống, dọn mọi generation và phiên bản theo lô 128, giữ phạm vi tenant và course. Sau đó một transaction hoàn đúng khoản `course:{documentId}`, ghi DELETED/DONE và tạo tối đa một sự kiện cho người tải lên nếu bật. Không hoàn thêm byte của phiên bản chưa tính phí.
- Khi thao tác S3 thất bại hoặc sổ quota sai, theo dõi `course_document_deletions` với state PENDING, attempts, nextAt và safeFailureCode. Đối soát lần đầu sau 5 phút rồi mỗi ngày để dọn PUT đến muộn, không lặp hoàn tiền hay sự kiện.

## Điều kiện triển khai

1. Chạy `node scripts/operations-migrate.mjs document --dry-run` với OPERATIONS_MIGRATION_URI của môi trường được duyệt, áp dụng bằng --apply và kiểm tra lại. Dùng MongoDB replica set. Xác minh tài khoản dung lượng đã đối soát và bật storage nếu có ledger.
2. Bucket phải chưa từng bật versioning. Cần GetBucketVersioning, ListBucket và DeleteObject. Bucket Enabled hoặc Suspended sẽ chặn hoàn tất. Cần triển khai riêng việc xóa từng version ID nếu môi trường dùng versioning.
3. Tích hợp route PR #78, xác nhận thực tế quyền giảng viên, admin, owner và tenant khác trước khi bật DOCUMENT_COURSE_DELETION_ENABLED. Cờ mặc định tắt.
4. Chỉ bật DOCUMENT_VERSION_VECTOR_CLEANUP_READY khi đã cấu hình cleanup, token riêng và index theo DocumentVersionConfiguration. Không đổi mặc định production.
5. Chờ chủ sở hữu Notification và Tenant xác nhận DTO, kiểm tra ngữ cảnh, contract và hiển thị `document.deleted` trước khi sử dụng cùng NOTIFICATION_EVENTS_ENABLED. Chưa kiểm thử inbox đầu cuối.
