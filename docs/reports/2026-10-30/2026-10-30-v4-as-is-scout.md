# SCOUT — Đối chiếu mã nguồn AS-IS với kiến trúc V4

## 1. Yêu cầu và phạm vi

Yêu cầu: đọc AGENTS.md và `docs/architecture/document.pdf`; chỉ đánh giá chức năng đã triển khai, đối chiếu AS-IS/V4, nêu vấn đề, file, hướng sửa và kiểm thử; dừng ở SCOUT, không sửa mã nguồn, database, commit/push/merge. Phạm vi khảo sát: các luồng đang có trong Auth, Tenant, Document upload, Chat, web demo và cấu hình gateway/sandbox. V4 là đề xuất TO-BE, không phải trạng thái đã chạy (PDF tr. 1, 4–6).

## 2. Tổng quan và trạng thái Git

- **Đã xác minh:** checkout nhánh `Linh`, HEAD `63065d4`; PDF dùng baseline `6663a36` trên `main`, nên kết luận dựa trên cây hiện tại, không suy từ baseline. `main` cục bộ đang sau `origin/main` 26 commit; chưa xác minh remote mới nhất. Lệnh: `git -c safe.directory=... status --short --branch`, `log -5`, `branch -vv`, `worktree list`.
- **Đã xác minh:** trước khảo sát có sửa đổi `docs/documents/assignments/02-platform-saas-Duy-Tam.md` và nhiều file untracked, gồm PDF, prompts, reports, output. Không đụng tới chúng. Có worktree khác tại `C:/Users/User/.codex/worktrees/f1ab/thanh-tam-tam-linh`.
- **Đã xác minh:** repo có Node/TypeScript Auth, Tenant, skeleton Identity/Billing/Notification; Java Document; Python Chat; React web demo. `README.md`, `package.json`, `services/*`, `apps/web/`.
- **Rủi ro tài liệu:** `AGENTS.md`, `docs/architecture/service-boundaries.md`, `.agents/skills/README.md` còn mô tả web rỗng/Chat-Document dự kiến, trong khi cây hiện tại có code. Dùng code làm bằng chứng AS-IS.

## 3. Đối chiếu các chức năng đã có

| Mức | AS-IS đã xác minh và lệch V4 | File liên quan | Hướng xử lý ở giai đoạn sau và kiểm thử cần có |
| --- | --- | --- | --- |
| Cao | Chat endpoint nhận `X-Tenant-Id`, `X-User-Id` từ request và dùng `default-tenant`/`anonymous-user` khi thiếu. `verify_session_token` chưa triển khai. V4 tr. 31 yêu cầu danh tính/session verified và kiểm course ACL trước hỏi. Chưa có bằng chứng endpoint chat được bảo vệ tại edge. | `services/chat-service/app/api/controllers/chat_controller.py`, `app/core/security.py`, `infrastructure/gateway/kong/kong.yml` | Chốt contract xác thực; xác minh session qua Auth, quyền qua Tenant; không tin header client. Test thiếu/sai cookie, header giả, cross-tenant, course không được phép, session bị revoke. |
| Cao | Document chỉ có upload, lưu metadata bằng JPA/PostgreSQL, Redis Stream và S3; không có worker/retrieval đang chạy theo README. V4 tr. 26–30 đích là MongoDB Document-owned, worker, outbox, ACL vector. Không coi TO-BE là lỗi upload hiện tại, nhưng không thể nghiệm thu vertical slice V4. | `services/document-service/pom.xml`, `database/migrations/001_document_upload.sql`, `src/main/java/com/linh/document/repository/DocumentsRepository.java`, `README.md`, `contracts/openapi/document.v1.yaml` | Cần quyết định/plan di trú riêng Document, giữ API upload tương thích; test upload idempotency, lỗi S3/Redis, dữ liệu cũ, rollback, retrieval cross-tenant khi chức năng đó được triển khai. Không sửa DB service khác. |
| Cao | Chat có pipeline/retrieval client nhưng Document chưa có retrieval endpoint; conversation và feedback controller `NotImplementedError`, Chat dùng SQLAlchemy/asyncpg. V4 tr. 5, 27–28 yêu cầu retrieval có ACL, history/feedback và Chat Mongo DB. Không khẳng định chat E2E hoạt động. | `services/chat-service/app/ai/retrieval/client.py`, `app/api/controllers/{conversation_controller,feedback_controller}.py`, `app/integrations/database/session.py`, `pyproject.toml`, `contracts/openapi/{chat,retrieval-evidence}.yaml` | Chốt contract Document–Chat và quyền truy xuất; sau đó plan riêng Chat persistence và migration nếu có dữ liệu thực. Test contract, lỗi retrieval khác insufficient evidence, owner isolation, feedback ownership, citation từ evidence. |
| Trung bình | Web đã scaffold nhưng dùng tài khoản, tài liệu, câu trả lời và evaluation giả trong bộ nhớ; API client chưa gắn nghiệp vụ. V4 tr. 5 và 40 yêu cầu UI thật cho MVP. Đây là demo đã triển khai, không phải luồng sản phẩm. | `apps/web/README.md`, `src/app/App.tsx`, `src/features/demo/adapters/{demoData,mockData}.ts`, `src/shared/api/apiClient.ts` | Giữ nhãn demo; chỉ lập kế hoạch tích hợp khi API/session/contract sẵn. Test session/CSRF, loading/error, quyền theo course và citation mở được nguồn thực. |
| Trung bình | Auth/Tenant đã dùng Mongoose, có introspection, authorization/course, quota chat; sandbox lại dùng cùng credential Mongo ở `auth_sandbox` và `tenant_sandbox` với `authSource=admin`, chưa thể chứng minh cách ly principal DB như V4 tr. 28–29. Hai service gọi `model.init()` khi kết nối, có thể cần quyền tạo index ở runtime. | `services/auth-service/config/database.ts`, `services/tenant-service/config/database.ts`, `services/{auth,tenant}-service/routes/internal.route.ts`, `infrastructure/sandbox/{compose.yaml,mongo-init.js}` | DevOps chốt principal riêng từng DB và migration principal; test credential service A không đọc DB B, kiểm startup khi runtime không có quyền DDL. Không thay database trong SCOUT. |
| Trung bình | Kong hiện route identity legacy, tenant/billing/notification; OPA mặc định deny; chưa thấy route Auth/Document/Chat phục vụ hành trình V4. | `infrastructure/gateway/kong/kong.yml`, `infrastructure/gateway/opa/policies/authz.rego` | Chốt ownership và session/CSRF/OPA trước khi mở route; test route hợp lệ và deny truy cập không xác thực, header spoofing. |

## 4. Quy ước, lệnh và giới hạn xác minh

- `docs/development/coding-conventions.md` áp dụng cho Node services: business validation boolean, không hard-code, không khai báo biến trong vòng lặp, JSDoc cho public API. Yêu cầu người dùng về JavaDoc/public class-function cũng phải được giữ nếu sau này sửa Java.
- Lệnh có sẵn: root `npm run build`, `npm run typecheck`, `npm test` (gồm platform integration); web `npm run typecheck --prefix apps/web`, `npm run build --prefix apps/web`, `npm test --prefix apps/web -- --run`; Document `.\mvnw.cmd test`; Chat `pytest` theo `pyproject.toml`. **Chưa chạy** vì SCOUT chỉ khảo sát và bộ integration cần môi trường ngoài; chưa có kết quả runtime/E2E mới.
- **Chưa xác minh:** deployment production, dữ liệu thực để di trú, khả năng Mongo Vector Search của môi trường đích, remote HEAD. Không suy rằng skeleton, contract hoặc demo là tính năng đã chạy.

## 5. Bước tiếp theo

Dừng tại SCOUT. Nếu tiếp tục, ưu tiên quyết định ranh giới auth/Chat và DB principal trước, rồi lập hướng xử lý có owner riêng cho Document, Chat, gateway và web. Không triển khai khi chưa có quyết định/plan được phê duyệt.
