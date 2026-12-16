# Báo cáo hiện trạng Document Service — 2026-10-26

## 1. Yêu cầu và phạm vi

Yêu cầu: “Báo cáo documment -service trong dự án hiện tại”. Báo cáo này mô tả mã đang có trong working tree, hợp đồng liên quan, kết quả kiểm thử và phần chưa xác minh. Không triển khai thêm chức năng.

## 2. Tổng quan dự án

**Đã xác minh:** `services/document-service/pom.xml` khai báo Spring Boot 3.5.16, Java 21, Spring Web, JPA/PostgreSQL, Redis và AWS S3 SDK. `docs/architecture/service-boundaries.md` giao Document Service sở hữu document, chunk, embedding và trạng thái ingestion; Tenant Service sở hữu quyền course. `contracts/openapi/document.v1.yaml` mô tả upload, xem/xóa tài liệu và truy xuất bằng chứng nội bộ.

## 3. Trạng thái Git

**Đã xác minh:** nhánh `Linh`, HEAD `f6b1b02`; base hiện tại `origin/main` là `625003d`. Nhánh local đi trước base một commit, còn `origin/Linh` ở lịch sử cũ. `git status --short --branch` cho thấy thay đổi chưa commit trong Document Service, tài liệu phân công và các tệp chưa theo dõi trong `docs/`, `output/`. Hai lớp `UploadCourseAuthorizationConfiguration` và `UploadCourseAuthorizationInterceptor` cùng test gateway hiện là tệp chưa theo dõi. Báo cáo này không thay đổi các tệp đó.

## 4. Thành phần liên quan

| Thành phần | Trạng thái đã xác minh |
| --- | --- |
| `src/main/java/com/linh/document/controller/UploadController.java` | Chỉ có `POST /api/v1/courses/{courseId}/documents`; kiểm tra trường bắt buộc, MIME và chữ ký PDF; trả HTTP 202. |
| `src/main/java/com/linh/document/services/authorization/` | Interceptor kiểm tra quyền trước controller; gateway gửi `courseId`, cookie gốc và service token tới Tenant Service, lấy `tenantId` và `userId` từ phản hồi. Hai tệp cấu hình/interceptor chưa được theo dõi bởi Git. |
| `src/main/java/com/linh/document/services/business/impl/UploadServiceImpl.java` | Tính SHA-256; chống trùng theo tenant/course/user/idempotency key; ghi PDF, metadata và gửi tác vụ ingestion. |
| `src/main/java/com/linh/document/repository/DocumentsRepository.java` và `database/migrations/001_document_upload.sql` | Bảng `documents`, `ingestion_jobs`, khóa duy nhất cho idempotency và thao tác ghi có `ON CONFLICT`. |
| `src/main/java/com/linh/document/services/storage/impl/S3DocumentObjectStoreImpl.java` | Ghi/xóa PDF trong bucket riêng tương thích S3. |
| `src/main/java/com/linh/document/services/queue/impl/RedisIngestionQueueImpl.java` | Gửi event `document.ingest.requested` lên Redis Stream với khóa chống xuất bản trùng. |
| `.env.example`, `src/main/resources/application.properties`, `README.md` | Cấu hình PostgreSQL, Redis, S3, Tenant authorization và giới hạn upload; URL Tenant mẫu là `http://localhost:4002/internal/authorization/course`. |
| `contracts/openapi/document.v1.yaml` | Hợp đồng còn có GET/DELETE tài liệu và `/internal/v1/retrieval/search`; chưa thấy controller triển khai các đường dẫn này. |

## 5. Khả năng hiện có và giới hạn

**Đã xác minh:** upload yêu cầu quyền course từ Tenant Service. `services/tenant-service/routes/internal.route.ts` có `POST /internal/authorization/course`; `controllers/internal.controller.ts` xác minh course và quyền `document:upload`. Document Service không truy vấn database Tenant. Khi khóa idempotency trùng và checksum khác, upload trả lỗi xung đột; khi gửi queue thất bại, metadata giữ trạng thái `UPLOADED` để lượt thử lại có thể gửi tiếp (`UploadServiceImpl.java`).

**Đã xác minh:** hiện chỉ có producer của event ingestion. Không có worker xử lý PDF thành chunk/embedding, API xem/xóa tài liệu hoặc API retrieval trong cây mã Document Service. Migration hiện chỉ tạo `documents` và `ingestion_jobs`; chưa có bảng chunk/embedding. `UploadRequest.java` kiểm tra MIME/chữ ký PDF, chưa kiểm tra lớp văn bản; phần này được `docs/architecture/document-contract-v1.md` mô tả cho giai đoạn xử lý tiếp theo.

**Giới hạn thiết kế:** Redis publish và cập nhật trạng thái PostgreSQL là hai thao tác riêng trong `UploadServiceImpl.java` và `DocumentsRepository.java`; chưa có transactional outbox. Khi đánh giá độ bền của luồng ingestion cần kiểm chứng crash/retry và tính idempotent của consumer tương lai.

## 6. Lệnh và kết quả kiểm tra

- `services/document-service/.\mvnw.cmd test -q`: **PASS** ngày 2026-10-26. Các test HTTP, nghiệp vụ, entity và HTTP gateway chạy bằng mock/local test server; không chứng minh upload đầy đủ với PostgreSQL, Redis và S3 thật.
- `npm run test:platform`: **PASS 11/11** ngày 2026-10-26. Có test Auth/Tenant cho cookie đăng nhập, quyền course và endpoint Document authorization (`test/platform.integration.ts`). Test này không chạy ứng dụng Java Document Service.
- `services/auth-service/.env`, `services/tenant-service/.env`, `services/document-service/.env`: **không tồn tại** tại thời điểm kiểm tra. `docker info` không kết nối được Docker daemon. Vì vậy chưa chạy được phép thử upload xuyên suốt trên máy này.

## 7. Rủi ro, giả định và câu hỏi mở

- **Rủi ro đã xác minh:** phần interceptor và test gateway là thay đổi chưa được Git theo dõi; cần bảo toàn trước mọi thao tác Git hoặc bàn giao.
- **Rủi ro đã xác minh:** hợp đồng API rộng hơn phần triển khai; UI/Chat không thể dựa vào GET/DELETE/retrieval như chức năng đã sẵn sàng.
- **Chưa biết:** thời điểm sẽ có hạ tầng PostgreSQL, Redis, S3 và cấu hình bí mật để chạy kiểm thử xuyên suốt; chưa có bằng chứng upload HTTP 202 với các dịch vụ thật.
- **Giả định:** upload là phạm vi MVP hiện tại; worker và các API còn lại sẽ có kế hoạch triển khai riêng.

## 8. Bước tiếp theo đề xuất

Chuẩn bị môi trường tích hợp có Auth, Tenant, Document, PostgreSQL, Redis và S3; chạy upload thật cho các trường hợp được phép, thiếu cookie và không đủ quyền. Sau khi xác nhận luồng upload, lập kế hoạch cho worker ingestion và API GET/DELETE/retrieval theo `contracts/openapi/document.v1.yaml` cùng ranh giới dữ liệu trong `docs/architecture/service-boundaries.md`.
