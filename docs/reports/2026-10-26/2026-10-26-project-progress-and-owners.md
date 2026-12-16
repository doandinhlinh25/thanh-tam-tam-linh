# Báo cáo tiến độ dự án và việc tiếp theo của từng thành viên

**Ngày:** 2026-10-26  
**Phạm vi:** trạng thái mã trong nhánh `Linh` tại `fbc9c03`, tài liệu phân công và các phép kiểm tra thực hiện trong ngày. Đây là đánh giá theo chức năng đã kiểm chứng, không phải phần trăm hoàn thành hay cam kết thời hạn.

## 1. Tóm tắt chung

Mục tiêu của dự án là nền tảng học tập SaaS nhiều tenant: giảng viên đưa tài liệu vào course, hệ thống xử lý và lập chỉ mục, học viên hỏi đáp bằng RAG với trích dẫn thuộc đúng phạm vi được phép. Ranh giới dữ liệu được mô tả trong `docs/architecture/service-boundaries.md`; phân công nằm ở `docs/documents/assignments/`.

**Đánh giá hiện tại: nền tảng và các mảnh chức năng đã có, luồng MVP xuyên suốt chưa hoàn tất.** Auth/Tenant có nghiệp vụ và test tích hợp. Document có upload, lưu metadata/tệp và phát sự kiện ingestion. Chat có pipeline retrieval → evidence gate → LLM → kiểm tra citation. Frontend có bản demo theo vai trò. Chưa có worker biến PDF thành chunk/embedding, Document retrieval API, kết nối frontend với API thật hoặc E2E giảng viên upload → tài liệu READY → học viên hỏi → citation.

| Mảng | Tiến độ có bằng chứng | Giới hạn hiện tại |
| --- | --- | --- |
| Frontend | `apps/web/` có React/Vite, các màn hình theo vai trò và test; `apps/web/README.md` mô tả dữ liệu demo. | Đăng nhập, course, upload, chat, feedback và evaluation trong UI dùng fixture/in-memory; chưa gửi file hay gọi nghiệp vụ thật. |
| Platform/Auth/Tenant | `services/auth-service/` có JWT cookie, CSRF, tài khoản; `services/tenant-service/` có tenant, membership, course, quota và endpoint quyền nội bộ. `npm run test:platform` đạt 11/11 ngày 2026-10-26. | `infrastructure/gateway/opa/policies/authz.rego` vẫn mặc định deny; luồng public qua gateway chưa được chứng minh end-to-end. |
| Document/Retrieval | `services/document-service/` có upload PDF, Tenant authorization gateway, PostgreSQL metadata, S3 và Redis Stream. Maven test đạt ngày 2026-10-26. | Chưa có worker, chunk/embedding, API GET/DELETE/retrieval; chưa kiểm chứng upload thật với toàn bộ hạ tầng. |
| Chat/RAG/Evaluation | `services/chat-service/app/ai/pipeline.py` có điều phối RAG và kiểm tra citation; có HTTP retrieval client và LLM adapter. | Document retrieval endpoint chưa tồn tại; conversation/feedback persistence và evaluation runner còn `NotImplementedError`. Chat controller đang nhận `x-tenant-id`/`x-user-id` từ request và dùng giá trị mặc định, chưa có ranh giới danh tính đáng tin cậy. |

## 2. Công việc theo thành viên

### Người 1 — Thanh, Frontend

**Đã có:** demo React theo vai trò sinh viên/giảng viên/quản trị, màn hình course, document, chat, feedback, evaluation; API client khung và test UI (`apps/web/`, `apps/web/README.md`). `docs/engineering/frontend-api-map.md` đánh dấu các luồng nghiệp vụ là mock-only. Tài liệu phân công `01-frontend-Thanh.md` còn ghi “chưa triển khai”, không phản ánh mã hiện tại.

**Cần làm, theo thứ tự:**

1. Cập nhật bản đồ màn hình → operation theo OpenAPI/public gateway thực tế và thống nhất cookie/CSRF, lỗi, role với Người 2.
2. Thay đăng nhập/tenant/course demo bằng phiên và dữ liệu thật, chỉ gọi API public qua gateway; xử lý hết hạn phiên và đổi tenant.
3. Nối upload PDF và trạng thái ingestion với Document API khi GET/list/status đã có; hiển thị lỗi quyền, định dạng, quota, PDF scan và xử lý thất bại.
4. Nối chat, citation và feedback theo contract đã chốt với Người 4; citation phải mở đúng document/trang/snippet do server xác nhận.
5. Chạy test UI và E2E theo luồng thật, gồm từ chối truy cập chéo tenant. Không coi vai trò demo phía trình duyệt là kiểm soát quyền.

**Phụ thuộc:** Người 2 bàn giao public auth/tenant/gateway; Người 3 bàn giao document status và nguồn citation; Người 4 bàn giao Chat/feedback API.

### Người 2 — Duy Tâm, Platform & SaaS

**Đã có:** Auth và Tenant dùng Express/TypeScript/MongoDB, có cookie JWT, CSRF, membership, course, enrollment/invitation, quota và API nội bộ cho Document/Chat (`services/auth-service/`, `services/tenant-service/`). Build và typecheck root đạt ngày 2026-10-26; test tích hợp Auth/Tenant đạt 11/11. `identity-service`, `billing-service`, `notification-service` hiện chủ yếu là khung/health (`services/*/routes/health.route.ts`). Tài liệu phân công `02-platform-saas-Duy-Tam.md` mô tả phương án opaque session cũ, còn Auth thực tế dùng JWT.

**Cần làm, theo thứ tự:**

1. Chốt và công bố OpenAPI Auth/Tenant/Course, cookie/CSRF, response lỗi và service credential đúng với mã đang chạy; cập nhật các tài liệu còn mô tả kiến trúc cũ.
2. Nối xác thực và OPA/Kong bằng danh tính đã xác minh; kiểm tra route public, route nội bộ, header giả mạo và cross-tenant denial trước khi mở policy mặc định deny.
3. Chuẩn bị Compose/secrets/seed dùng được cho Auth, Tenant, Document, PostgreSQL, Redis và S3; xác nhận readiness và upload E2E cùng Người 3.
4. Bàn giao contract kiểm tra quyền course, quota chat và cách truyền danh tính tin cậy cho Người 4; bổ sung test revoked membership/session và quota concurrency trên đường đi thực.

**Phụ thuộc:** thống nhất với Người 1 về browser flow, Người 3 về Document authorization/hạ tầng và Người 4 về Chat identity/quota. Billing thật nằm ngoài MVP theo `docs/architecture/service-boundaries.md`.

### Người 3 — Linh, Document & Retrieval

**Đã có:** Spring Boot Document Service nhận PDF, kiểm tra quyền upload qua Tenant, SHA-256/idempotency, lưu PDF S3, metadata PostgreSQL và phát event Redis (`services/document-service/README.md`, mã service và migration). `contracts/openapi/document.v1.yaml` và event schema đã có. Hai commit gần nhất của Document là `cae12d1` và `fbc9c03`. Tài liệu phân công `03-document-retrieval-Linh.md` còn ghi “chưa có Document Service”, đã lỗi thời.

**Cần làm, theo thứ tự:**

1. Chạy upload thật với Auth/Tenant/PostgreSQL/Redis/S3: ca được phép, thiếu cookie, không có quyền, trùng idempotency key và lỗi dependency. Chốt cấu hình cùng Người 2.
2. Triển khai worker xử lý Redis job: đọc PDF theo trang, phát hiện PDF scan không có text, chunk, embedding, trạng thái `PROCESSING/READY/FAILED`, retry và chống xử lý trùng.
3. Bổ sung migration chunk/embedding/phiên bản chỉ mục và API GET/DELETE cùng `/internal/v1/retrieval/search`; lọc tenant/course/document ACL trước khi trả evidence, chặn tài liệu đã xóa.
4. Chốt với Người 4 evidence ID, page range, model/index version và lỗi; sau đó mới triển khai/evaluate dense retrieval, reranker và các biến thể A/B/C có dữ liệu đo lường.

**Phụ thuộc:** hạ tầng và quyền course từ Người 2; contract citation và tiêu chí evaluation từ Người 4; trạng thái UI cần hiển thị từ Người 1.

### Người 4 — Thanh Tâm, Chat/RAG/Evaluation

**Đã có:** FastAPI Chat Service, RAG pipeline, retrieval client, evidence gate, citation validator, LLM adapter và một số test (`services/chat-service/app/`, `services/chat-service/tests/`). `docs/documents/assignments/04-chat-rag-evaluation-Thanh-Tam.md` còn ghi “chưa có Chat Service”, đã lỗi thời.

**Cần làm, theo thứ tự:**

1. Thay việc tin `x-tenant-id`/`x-user-id` và giá trị mặc định ở `app/api/controllers/chat_controller.py` bằng danh tính/ủy quyền được xác minh theo contract Người 2; khóa endpoint trước khi dùng với dữ liệu thật.
2. Tích hợp retrieval endpoint thực của Người 3; chứng minh evidence chỉ thuộc tenant/course/user được phép, kể cả khi membership bị thu hồi hoặc tài liệu vừa bị xóa.
3. Hoàn thiện lưu conversation/message/citation/feedback và migration; hiện controller/service tương ứng và repository còn stub.
4. Hoàn thiện evaluation runner, metrics và bộ câu hỏi A/B/C; phân biệt `insufficient_evidence` với timeout/429/lỗi kỹ thuật, đo citation/refusal accuracy và latency trên cùng test set.
5. Bàn giao response Chat/citation/feedback ổn định cho Người 1 và chạy test E2E với pipeline Document thực.

**Phụ thuộc:** identity/quota từ Người 2, retrieval/evidence từ Người 3, cách hiển thị answer/refusal/citation từ Người 1.

## 3. Ưu tiên chung và mốc nghiệm thu gần nhất

1. **Hợp đồng và quyền:** Người 2 và 4 thống nhất danh tính tin cậy; Người 2 và 3 chốt quyền course, service token, gateway; Người 3 và 4 chốt retrieval/evidence. Không mở route bảo vệ trước khi test deny/allow thực tế.
2. **Lát cắt đầu tiên:** giảng viên đăng nhập và upload PDF có quyền; Document lưu thành công, worker chuyển sang `READY`; học viên cùng course hỏi và nhận citation đúng trang; người ngoài course bị từ chối ở mọi bước.
3. **Giao diện thật và đánh giá:** Người 1 nối UI với lát cắt này; Người 4 và 3 đo chất lượng retrieval/citation, thất bại và latency. Sau đó mới xem xét tính năng phụ như billing thật.

## 4. Bằng chứng kiểm tra và giới hạn báo cáo

- `npm run build` và `npm run typecheck` tại root: **PASS** ngày 2026-10-26. Các lệnh này chỉ bao phủ Node workspaces, không bao phủ `apps/web`, Java Document hoặc Python Chat.
- `npm run test:platform`: **PASS 11/11** ngày 2026-10-26, kiểm tra Auth/Tenant với MongoDB tạm; không chạy gateway/Document/Chat E2E.
- `services/document-service/.\mvnw.cmd test -q`: **PASS** ngày 2026-10-26; test sử dụng mock/local HTTP server, chưa chứng minh PostgreSQL/Redis/S3 thật.
- Frontend chưa chạy test trong lượt kiểm tra này vì `apps/web/node_modules` không có. Chat chưa chạy test vì Python hiện không có module `pytest`; chưa suy ra test của hai phần này đạt hay thất bại.
- Máy không có `.env` cho Auth, Tenant, Document và Docker daemon không phản hồi tại thời điểm kiểm tra. Không có kết quả E2E toàn hệ thống.
- `git status` trước báo cáo cho thấy một tài liệu phân công đang sửa và các tệp chưa theo dõi trong `docs/`, `output/`. Báo cáo không đánh giá các artifact đó là phần đã hoàn thành hoặc đã bàn giao.
