# L09 · Bàn giao ngày 22/12/2026

Dùng [runbook Document](../../runbooks/linh-index.md) cho migration, Qwen,
reindex, rollback và purge. Xem [runbook C](../../runbooks/linh-c.md) để
huấn luyện lại, kiểm digest, chạy API và tắt C. Kết quả dưới đây áp dụng cho
sandbox riêng trên máy phát triển.

## D · Xóa tài liệu course

Mã dịch vụ tại a66ab72275476ffed79ea9f47d1b939d315daebc. Dùng Mongo replica
set e1, Redis, MinIO và các tiến trình Auth, Tenant, Document riêng. Trỏ
OPERATIONS_MIGRATION_URI vào document_sandbox, rồi chạy từ gốc repo.

```sh
node scripts/operations-migrate.mjs document --dry-run
node scripts/operations-migrate.mjs document --apply
node scripts/operations-migrate.mjs document --dry-run
```

Thiếu 15 index, áp dụng 15, còn thiếu 0. GET bucket với query versioning
ký SigV4 trả 200, không có Status. Bật DOCUMENT_COURSE_DELETION_ENABLED
và DOCUMENT_STORAGE_QUOTA_ENABLED trên Document cổng 28080. Tạo tài khoản và
upload PDF trực tiếp qua dịch vụ. Dùng Kong DB-less trên HTTPS 28443 với
hai route xóa và tra cứu từ cấu hình repo, upstream trỏ về Document.
Gửi cookie phiên, Origin, X-CSRF-Token và x-tenant-id. Kiểm chứng thư Kong
và header phản hồi qua gateway. Không chạy các route còn lại của gateway.

| Vai trò | DELETE /api/v1/courses/{courseId}/documents/{id} | Kết quả |
|---|---|---|
| Sinh viên | 404 | QUEUED, không tạo job |
| Owner tenant khác | 403 | QUEUED, không tạo job |
| Giảng viên được gán | 202 | DELETED |
| Admin | 202 | DELETED |
| Owner | 202 | DELETED |
| Owner, course lưu trữ | 202 | DELETED |

Cho mỗi ca được phép, gọi lại DELETE nhận cùng deletionId và GET thêm
`/deletion` trả 200 cùng mã. Sau bốn job, fileCount và allocatedBytes đều
bằng 0, document_chunk_vectors của tenant còn 0 dòng. PDF ban đầu ở QUEUED.
Lặp lại ma trận trên tenant thử mới. Trước mỗi DELETE hợp lệ, đặt PDF vừa upload
thành COMPLETED với indexStatus READY và chèn hai dòng vector giả lập cho
hai phiên bản khác nhau. Kiểm đúng hai dòng mỗi tài liệu trước xóa. Cả bốn
job hoàn tất, tổng tám dòng đã bị xóa, fileCount và allocatedBytes về 0.
Hai yêu cầu trái quyền vẫn bị chặn trước bước dựng fixture. Để nghiệm thu
luồng index thật, cần upload qua pipeline Qwen và truy vấn đối
chứng sau xóa theo [G2](../../runbooks/go-no-go/03-e2e-two-tenants.md).

## Thông báo

Chạy trong services/document-service trên replica set thử, rồi chạy test
Notification tại gốc repo và test giao diện tại apps/web.

```powershell
.\mvnw.cmd -B -ntp '-DargLine=-Xmx192m -XX:ActiveProcessorCount=2' '-Dtest=CourseDeletionMongoTest' package
npm run test:notifications
npm test -- --run src/features/notifications --maxWorkers=1
```

Producer có 6 ca đạt, bỏ qua 1 ca fixture MinIO. Kiểm outbox phát một lần
cho người upload. Consumer có 13 ca đạt, bao gồm phát lại, sai nguồn,
thiếu courseId và thu hồi quyền. Giao diện có 19 ca đạt. Giữ
NOTIFICATION_EVENTS_ENABLED=false chờ chủ Notification duyệt. Sau duyệt, bật
trên sandbox, xóa một PDF mới, kiểm một mục document.deleted của người tải lên
sau hai lượt drain và kiểm người khác không đọc được. Chưa xác nhận E2E này.

## G3 · Máy demo và A/B/C

Chọn i9-13900H, 14 lõi, RAM 16 GiB, PyTorch CPU 4 luồng, Transformers
loopback, Qwen3-Embedding-0.6B 1024 chiều, từng truy vấn một. Lệnh
`python infrastructure/sandbox/qwen_smoke.py --benchmark` cho 20 truy vấn
p50 465,49 ms, p95 511,70 ms. Batch 8 đầu vào dài mất 30,27 s. Một lượt
đối chiếu HTTP 20 mẫu ngắn có p95 485,05 ms ở 1024 và 475,68 ms ở 512.
Các số này chỉ đo embedding. Khi demo tới 5.000 vector, chuẩn bị index 512
riêng và đo lại trên máy đích vì [phép đo scan trước](../linh-e1.md) cho p95
9.978 ms ở 1024 và 1.879 ms ở 512 với ngân sách Document 5 s.

[Đánh giá v0.2](linh-abc.json) theo mã da2f8c456f0fee993c56392944ba4efb81e1a4a3,
45 đoạn, 16 câu test plain, 12 có đáp án, xếp hạng trong bộ nhớ.

| Cấu hình | Recall@20 | MRR@8 | nDCG@8 |
|---|---:|---:|---:|
| A | 1,000 | 0,896 | 0,877 |
| B | 1,000 | 0,813 | 0,839 |
| C | 1,000 | 0,847 | 0,853 |

A p50/p95 474/603 ms. B và C dùng chung lượt trích đặc trưng và tính hai
đầu điểm với p50/p95 4.838/6.147 ms, chưa tách latency từng API.
Giữ A mặc định. C chỉ fine-tune lớp chiếu cuối trên 16 bộ ba tổng hợp.
POST /internal/v1/rerank trên loopback trả 401 nếu thiếu token và 200
với hai ứng viên hợp lệ trong 896 ms.

## Phạm vi nghiệm thu

| Mục | Đã kiểm | Còn thiếu |
|---|---|---|
| C, E1 | [Index và probe](../linh-mvp-sandbox.md), A/B/C offline | Đo toàn tuyến với corpus demo |
| D | Sáu ca Kong, quota, retry, producer và consumer | Xóa READY qua Kong, purge và inbox E2E |
| F | [Sáu câu chấm độc lập bằng AI và chốt q-013](linh-test-decision.md) | Người chấm thứ hai xác nhận trước khi phát hành nhãn mới |
| G2 | Kịch bản hai tenant trong runbook | Chạy đầy đủ trên stack đích |
| G3 | CPU, embedding và xếp hạng | Đo p95 toàn pha ở quy mô demo cuối |
| L09 | README hai dịch vụ và runbook | Chủ dịch vụ duyệt triển khai |
