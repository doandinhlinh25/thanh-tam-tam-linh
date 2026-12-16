# Gói prompt công việc AI-01

Gói này lưu prompt theo người phụ trách. Prompt của Linh nằm trong `linh/Thanh-Tam-Bo-Prompt-Nhieu-AI-R0-R1-v1.1/`: bộ 01–15 (tối đa 15 commit) và bộ D01–D10 trong `v2/`. Các thư mục `thanh/`, `duy-tam/` và `thanh-tam/` được giữ trống để từng người tự bổ sung.

## Kiến trúc tham chiếu

Đọc [tài liệu kiến trúc V4](../../architecture/document.pdf) cùng mã và contract hiện tại. Đây là kiến trúc đích, không tự xác nhận rằng mọi phần đã được triển khai.

- Linh phụ trách Document/Retrieval; Tenant sở hữu tenant, membership, course, authorization và quota; Chat điều phối hỏi đáp và lưu conversation/citation. Tích hợp giữa các service dùng API/event contract có version, không truy cập database chéo.
- Trong kiến trúc đích, Document sở hữu metadata, ingestion, chunks, embeddings và evidence; worker là process của Document, dùng cùng database. PDF gốc ở S3/MinIO private; Redis Streams là transport cho ingestion, không phải database nghiệp vụ.
- Retrieval phải lọc ACL trước khi trả evidence; trạng thái xử lý `READY`, xuất bản `PUBLISHED` và version/index đang hoạt động đều phải hợp lệ. Không gộp trạng thái xử lý với trạng thái xuất bản.
- Billing và Notification là `[LATER]`, không phải điều kiện hoàn thành MVP RAG.

Kiến trúc V4 định hướng MongoDB database-per-service. Trên `main`, Auth, Tenant, Document và Chat đều đã chạy MongoDB (Chat chuyển ở `caf6f0d`). Document đã có upload, extraction (D03, PR #51) và chunking (D04, PR #54); embedding, vector index và vector search chưa có. Vector store chưa được chốt: `document-contract-v1.md` còn nhắc PostgreSQL/pgvector, phải giải quyết bằng contract/ADR được duyệt trước khi chọn. Không coi mục tiêu MongoDB, worker hoặc retrieval trong PDF là tính năng đã xong.

## Cách dùng

1. Dùng prompt của Linh theo thứ tự số, sau khi commit trước đã được hoàn thành hoặc đã báo rõ lý do không cần thay đổi.
2. Mỗi file là **một yêu cầu độc lập, nhắm tới một commit chức năng duy nhất**. Không gộp nhiều prompt vào cùng commit, không commit thay đổi ngoài phạm vi, không push nếu chưa được yêu cầu.
3. Trước khi làm, đọc `AGENTS.md`, mã và contract hiện tại. Giữ nguyên thay đổi chưa commit của người khác. Nếu một prompt đã được thực hiện trong code, xác minh bằng bằng chứng và không tạo commit rỗng.
4. Với Java: public class/method có Javadoc; cấu hình và giá trị nghiệp vụ dùng constant/env; không khai báo biến trong vòng lặp; phương thức validation ở service trả `boolean`. Mỗi prompt yêu cầu test thật phù hợp thay đổi và báo phần chưa chạy được.
5. Lịch này đặt mục tiêu hoàn thành **MVP AI-01** trong giai đoạn 26/10–25/11/2026. Mốc cuối đã qua; chỉ cập nhật trạng thái theo bằng chứng trong mã, test và báo cáo, không suy ra DONE từ ngày. Billing/notification production nằm ngoài MVP theo `docs/architecture/service-boundaries.md` và được đánh dấu `[LATER]` trong tài liệu kiến trúc V4.

| Tuần | Prompt của Linh | Kết quả chính |
| --- | --- | --- |
| 1 · 26/10–01/11 | 01–03 | Upload E2E, contract retrieval, migration dữ liệu ingestion |
| 2 · 02–08/11 | 04–07 | Worker, PDF text, embedding/index, API xem trạng thái |
| 3 · 09–15/11 | 08–11 | Xóa, retrieval có ACL, bộ đánh giá, reranker gốc |
| 4 · 16–25/11 | 12–15 | Fine-tune, inference, E2E bảo mật và báo cáo bàn giao |

## Nguồn và phụ thuộc

- `docs/architecture/document.pdf` — ranh giới service, sở hữu dữ liệu và kiến trúc đích; phân biệt AS-IS, TO-BE và LATER.
- `docs/reports/2026-10-26/2026-10-26-project-progress-and-owners.md`
- `docs/documents/assignments/03-document-retrieval-Linh.md`
- `docs/architecture/document-contract-v1.md`
- `contracts/openapi/document.v1.yaml`
- `contracts/events/document-ingest-requested.v1.schema.json`

Các prompt có phần phụ thuộc Person 2 (Auth/Tenant/hạ tầng) và Person 4 (Chat/evidence/evaluation). Linh chỉ sửa code thuộc Document/Retrieval hoặc contract chung đã thống nhất; không tự đổi nghiệp vụ của service người khác.
