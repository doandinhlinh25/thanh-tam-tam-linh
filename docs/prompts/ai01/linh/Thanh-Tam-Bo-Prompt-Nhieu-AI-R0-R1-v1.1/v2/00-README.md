# DATA Sequential Prompt Package v1.0

> **Ghi chú trạng thái (16/12/2026):** Các mục D03 và D04 đã merge vào `main` (PR #51, PR #54). Xem tracker để biết trạng thái từng bước.

> **Nhánh:** các prompt viết khi nhánh đích là `Linh`. Nhánh `Linh` hiện đã cũ hơn `main`; tích hợp vào `main` theo `AGENTS.md` hiện hành (mỗi tính năng một commit, qua PR và CI).

## Mục tiêu

Bộ prompt giúp phụ trách DATA hoàn tất yêu cầu tích hợp mà Tâm gửi cho repo `https://github.com/doandinhlinh25/thanh-tam-tam-linh`, nhánh `Linh`. Package này là tài liệu điều phối; không chứa implementation và không sửa repository.

## Ranh giới kiến trúc tham chiếu

Đọc [tài liệu kiến trúc V4](../../../../../architecture/document.pdf) cùng implementation và contract hiện tại. PDF xác định kiến trúc đích; các ví dụ và phần `[TO-BE]` không có nghĩa là chức năng đã được triển khai.

- Mỗi service sở hữu database logic và credential runtime riêng; không truy cập collection/database của service khác. Các service tích hợp bằng API hoặc event contract có version, idempotency và xử lý bù trừ; không dùng transaction xuyên database.
- Đích V4 đặt Auth, Tenant, Document và Chat vào các database MongoDB riêng; Billing và Notification là `[LATER]`. Trên `main`, Auth, Tenant, Document và Chat đều đã chạy MongoDB (Chat chuyển ở `caf6f0d`). Document đã có upload, extraction (D03, PR #51) và chunking (D04, PR #54); embedding, vector index và vector search chưa có. Vector store chưa được chốt: `document-contract-v1.md` còn nhắc PostgreSQL/pgvector, phải giải quyết bằng contract/ADR được duyệt trước khi chọn.
- Document sở hữu metadata, ingestion, chunks, embeddings và retrieval. Worker là process thuộc Document, dùng cùng database/credential; PDF gốc ở S3/MinIO private, Redis Streams là queue chứ không phải business database.
- Tenant sở hữu membership, course authorization và quota. Chat gọi Document qua contract nội bộ để nhận evidence; Document lọc ACL trước khi trả candidate. Tài liệu chỉ đủ điều kiện retrieval khi processing `READY`, publication `PUBLISHED`, quyền hiện hành và document/index version đang hoạt động đều hợp lệ.
- Ghi rõ nguồn cho từng kết luận: implementation/contract hiện tại là bằng chứng AS-IS; kiến trúc PDF là nguồn cho TO-BE/LATER. Không biến lỗi kỹ thuật hoặc không truy cập được dependency thành `insufficient_evidence`.

## Cách sử dụng

1. Giải nén package.
2. Mở một phiên làm việc duy nhất có quyền đọc/ghi repo. Chỉ giao prompt hiện tại; tuyệt đối không giao nhiều D-task cùng lúc cho nhiều AI, agent, worktree hay phiên.
3. Bắt đầu D01. Sau mỗi prompt, xem đủ báo cáo và kiểm tra cổng tương ứng. Chỉ khi người dùng/phụ trách DATA ghi rõ `APPROVED: Dxx` mới chuyển sang prompt kế tiếp.
4. Nếu có `BLOCKED`, `UNVERIFIED`, thiếu quyền, thiếu dữ liệu hoặc phát hiện rủi ro, dừng tại đó; báo cáo trở ngại, không tự đoán hay nhảy bước.
5. Cập nhật `02-PROGRESS-TRACKER.md` sau mỗi bước. Không chạy các D-task song song. Tuần tự tuyệt đối áp dụng cả cho khảo sát, sửa code, kiểm thử, review và handoff.

## Chuỗi và cổng bắt buộc

`D01 SCOUT → GATE SCOUT → D02 PLAN/CONTRACT → GATE PLAN → GATE APPROVAL → D03 → D04 → D05 → D06 → D07 → D08 (COOK) → D09 (TEST) → GATE REVIEW → D10 (HANDOFF)`

Mỗi D-task phải kết thúc bằng đúng một trạng thái: `PASS`, `BLOCKED` hoặc `FAIL`, kèm bằng chứng. D03–D08 chỉ bắt đầu sau phê duyệt triển khai tổng thể. Không được coi việc tạo plan hay đề xuất kỹ thuật là sự chấp thuận.

## Thứ tự nhiệm vụ

| Prompt | Phạm vi | Cổng đầu ra |
|---|---|---|
| D01 | SCOUT hiện trạng DATA, chỉ đọc | SCOUT |
| D02 | PLAN, gap/backlog, đề xuất và chốt contract với Tâm/Retrieval/Model AI | PLAN |
| D03 | Extraction PDF, tiếng Việt, trang, lỗi và scan | COOK |
| D04 | Chunking, định danh và metadata | COOK |
| D05 | Embedding, model/version/dimension, tái lập chỉ mục | COOK |
| D06 | Vector store, schema/index/upsert/delete/re-index | COOK |
| D07 | ACL pre-filter và lifecycle hiện hành | COOK/SECURITY |
| D08 | Vector Search API và OpenAPI/error/timeout/cancel | COOK |
| D09 | Provider contract, tích hợp, bảo mật và hồi quy | TEST + REVIEW |
| D10 | Handoff có bằng chứng cho Tâm | HANDOFF |

## Quy tắc quyết định kỹ thuật

Toàn bộ ví dụ endpoint, JSON, score, chunk size, error code, timeout hoặc công nghệ trong các prompt là **đề xuất cần xác minh**, không phải sự thật của repo hay quyết định đã được duyệt. Trước hết phải đọc implementation/kiến trúc trên nhánh `Linh`, ghi commit SHA, rồi xin thống nhất với các bên liên quan. Ưu tiên tái sử dụng hệ thống hiện có; không thay database/model chỉ vì prompt có gợi ý.

Tenant và người dùng phải đến từ security context đáng tin cậy, không lấy quyền từ payload tự khai. ACL phải áp dụng trước Top-K và dùng trạng thái/quyền hiện hành theo contract. Khi không xác minh được quyền, không trả candidate.

## Những gì DATA cần bàn giao cho Tâm

- Branch hoặc commit SHA chứa implementation mới nhất.
- OpenAPI Vector Search API và request/response JSON mẫu.
- Embedding model, version/revision, dimension và cấu hình tương thích.
- Vector database, schema và index configuration.
- ACL pre-filter tenant/course/document theo authorization hiện hành.
- Quy tắc `READY`, `published`, `deleted`, phiên bản tài liệu và phiên bản hiện hành.
- Chiều score, thứ tự ranking và xử lý tie ổn định.
- Error codes, timeout/deadline và cancellation semantics.
- Provider contract tests cùng PDF fixture an toàn để integration test.
- Candidate metadata: `tenantId`, `courseId`, `chunkId`, `documentId`, `documentVersion`, `documentName`, `pageFrom`, `pageTo`, `text`, `retrievalScore`, `rank`, `indexVersion`, `embeddingModelVersion`.

## Artefact và an toàn

Mọi kết luận phải trỏ tới đường dẫn file, dòng hoặc test/log có thể kiểm tra. Không đưa secret, dữ liệu cá nhân hay PDF thật nhạy cảm vào fixture. Không commit, push, merge, deploy hay thay đổi ngoài phạm vi đã được phê duyệt. D01 chỉ đọc. Không chỉnh bất kỳ tệp nào trong `sources/` nếu thư mục này tồn tại trong môi trường.

