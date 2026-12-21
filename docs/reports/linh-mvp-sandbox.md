# Linh · Kiểm tra sandbox ngày 21/12/2026

PR [#83](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/83) từ
`d87520f4dc937fc9317b0667fcc3d51a930ea766` đã merge vào
`326689494be19aa10d7b006c3065d5d15cafb611`. Review độc lập duyệt sau khi sửa
định dạng Ruff và pin CI. Tám workflow PR và ba workflow push đạt.
Kết quả sau bổ sung cho [biên bản E1](linh-e1.md). Chưa nghiệm thu MVP.

## Môi trường và lệnh

- Mongo 7.0.24 replica set e1 trên loopback 27193, database document_sandbox mới.
  Redis và MinIO thuộc Compose project riêng. Dùng image S3 và S3 init đã có,
  cấu hình sandbox với override cổng loopback và mạng access cho Redis.
- `node scripts/operations-migrate.mjs document --dry-run`, `--apply`, rồi
  `--dry-run` trên URI sandbox. Tạo 15 index, cuối cùng missing=[] và ready=true.
  GET bucket với query versioning ký SigV4 trả 200, không có Status.
- Auth và Tenant chạy dist từ npm run build trên loopback. Document chạy JAR từ
  `mvnw.cmd -B -ntp -DskipTests package` với Java 21. Retrieval chạy
  `python -m app.server` trong môi trường uv. Xem [cấu hình](../runbooks/linh-index.md).
- Chạy phần đăng nhập, tạo tenant/course và upload trong scripts/sandbox-smoke.mjs
  từ bộ nhớ với cổng riêng, Mongo trực tiếp và redis-cli XREVRANGE. Không gọi
  nguyên bản sandbox:smoke vì nó trỏ đến project dùng chung. Kiểm tra trực tiếp
  Document, chưa qua Kong. Không lưu cookie, token hay mật khẩu.

## Kết quả

| Ca | Quan sát |
|---|---|
| Auth, Tenant, Document | /health/ready trả 200 |
| E1 thiếu Bearer | 401 |
| E1 có Bearer | 200, qwen3e-0.6b-1024-v1, model@revision đúng, dimension 1024, aclBeforeTopK=true, ready=false |
| Retrieval | /health/ready trả 503 khi chưa có generation, không có model ở 8090 |
| Upload không đăng nhập và người ngoài | 401 và 403 |
| Owner upload và lặp cùng Idempotency-Key | 202 hai lần, cùng documentId, một sự kiện Redis |
| MinIO | HEAD ẩn danh 403, GET ký hợp lệ 200, SHA-256 khớp PDF và Mongo |
| Trích xuất | Đọc stream bằng Spring Redis, gọi listener D03 thủ công hai lần cùng record cho một PDF. Một trang duy nhất, pageNumber=1, đúng nội dung fixture. EXTRACTED/COMMITTED, publishState=PENDING. Chưa kiểm redelivery có ACK qua consumer group |
| Xóa người ngoài | 403 sau khi cấu hình URL authorize |
| Xóa owner | 202 hai lần cùng deletionId, sau cleanup gọi lại 200 với cùng ID và DELETED. GET object có chữ ký trả 404 |
| Quota | Tenant mới không có ghi đồng thời. Dùng initializeStorage từ scripts/storage-quota-migrate.mjs, dry-run rồi apply trước upload. Sau retry fileCount=1, allocatedBytes=603. Sau xóa và gọi lại cả hai bằng 0 |
| Vector | 0 vector cho tài liệu xóa khi còn QUEUED. Không kết luận về purge hoặc tìm kiếm khi từng có evidence |
| Lecturer được gán, tenant admin, owner sau khi archive | Mỗi người xóa một PDF riêng qua HTTP trực tiếp. Ba phản hồi 202, cả ba DELETED và quota cuối [fileCount, allocatedBytes] = [0, 0] |
| Student đã ghi danh | 404. Tài liệu vẫn QUEUED, chưa có job xóa, quota không đổi |
| Owner của tenant khác | 403. Tài liệu vẫn QUEUED, chưa có job xóa, quota không đổi |
| G2 và G3 | Thiếu model thật, route Chat Q&A, xác minh trang citation, lỗi dependency và benchmark trên máy demo |

Ma trận dùng tài khoản và tenant mới qua API, tạo membership, enrollment, assignment
và chuyển trạng thái archive bằng model Mongoose trong database thử riêng.
Upload và DELETE đều gọi HTTP, không sửa trạng thái Document trực tiếp.
Lần đầu test dừng khi kỳ vọng 403 nhưng student nhận 404. Chạy lại trên tenant mới,
kiểm thêm trạng thái tài liệu, job và quota. Giữ lại một fixture QUEUED từ lượt đầu,
một PROCESSING chờ model và 5 DELETED có job DONE. Không coi 404 là bằng chứng
phân quyền nếu không kiểm tra tác dụng phụ. Chưa chạy ma trận qua Kong.

Hai lỗi cấu hình đã xử lý trong sandbox gồm thiếu DOCUMENT_CHUNKING_ENABLED khiến
Spring không khởi động và thiếu DOCUMENT_REPORTING_AUTH_URL khiến DELETE trả 400.
Máy thiếu RAM để chạy thêm vLLM an toàn cùng các stack dùng chung. Không thay đổi
stack PostgreSQL cũ. Giữ thông báo, purge và reranker B tắt.

## Tài nguyên và bàn giao

Task 2026-12-21-linh, chủ Linh, nhánh 2026-12-21-linh/mvp từ 3266894.
Ngày tạo 21/12/2026. KEEP tới khi đánh giá xong, không tự xóa.

- tttl-2026-12-21-linh-e1-mongo dùng lại từ E1, db thử trên tmpfs, dừng container sẽ mất dữ liệu.
- tttl-2026-12-21-linh-mvp gồm redis (26379), s3 (29000/29001), s3-init đã thoát 0,
  volume redis-data và s3-data trong Docker Desktop. Nguồn là compose.yaml của sandbox.
- Tiến trình thử Auth 24001, Tenant 24002, Document 28080 và Retrieval 28002 dùng
  loopback, cấu hình theo phiên. Không coi các tiến trình này là triển khai lâu dài.
- Không dọn volume hoặc dữ liệu khi chưa duyệt. Đường dẫn Git và SHA từng commit
  có trong `git log --name-only --format="%H %P" de7d16d..3266894`.
