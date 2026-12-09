# Plan: Dashboard, đọc/quản lý feedback và theo dõi/xử lý lại tài liệu

- Task ID: `2026-12-06-dashboard-feedback-document-operations`
- Status: `APPROVED (by duy-tam, 2026-12-06)`
- Yêu cầu: lập kế hoạch chi tiết ba nhóm trên; chỉ backend, giữ nguyên frontend, chưa code.
- Baseline: `feat/duy-tam-gateway-auth-integration-20261205` tại `176cd0e7909d5379106f6a6b2efb768d6c55794b`.
- Inputs: Scout `docs/reports/2026-12-06/2026-12-06-frontend-supporting-features-scout.md`, source/model/router thực tế và các contract Auth/Tenant/Document/Chat hiện có.
- Working tree trước Plan chỉ có report/handoff Scout chưa commit; giữ nguyên chúng.
- Phạm vi và thứ tự được người dùng chọn; các chính sách chi tiết bên dưới là đề xuất chờ duyệt cùng kế hoạch.

## 1. Objective and background

Cung cấp dữ liệu thật cho các mục phụ đang có trên frontend: thẻ thống kê/hoạt
động gần đây, danh sách và modal feedback, trạng thái/chi tiết/lỗi tài liệu và nút
xử lý lại. Hoàn thành ở mức API/backend và integration evidence. Không nối hoặc
đổi frontend demo trong đợt này.

## 2. Scope and non-goals

Trong phạm vi:

- Tenant-scoped dashboard tổng hợp dữ liệu từ service sở hữu, theo quyền hiện tại.
- Feedback list/detail/summary, tìm kiếm/lọc/phân trang, chỉ dữ liệu được phép review.
- Document list/detail/status, trạng thái job thật và reprocess idempotent.
- Contract authorization/management actor tối thiểu, Mongo indexes/migration,
  Redis outbox/retry delivery, API worker lifecycle và audit/observability.
- Exact gateway routes, backend tests/CI/OpenAPI/examples và rollout gates.

Ngoài phạm vi:

- `apps/web/**`, thiết kế giao diện, browser integration hoặc thay logic frontend.
- Tạo lại login/JWT/MFA/membership/course ACL; sửa nhánh của người khác.
- Cài đặt model AI/RAG, evaluation engine, CSV/JSON evaluation export, thư viện cá
  nhân, hỗ trợ DOCX mới, xóa tài liệu hoặc tải file gốc/presigned URL.
- Workflow moderator đánh dấu feedback đã xử lý/giao việc/ghi chú: UI hiện chỉ
  list/detail, nên chưa thêm các thao tác này.
- Viết lại parser/chunker/embedder/vector ingestion đầy đủ. Worker đang thiếu là
  dependency phải được bàn giao/triển khai riêng; không coi API retry là worker.
- Deploy/migration dữ liệu thật, push/merge hoặc bật feature gate production.

## 3. Current-state findings

| Verified finding | Source |
| --- | --- |
| Dashboard đếm document/course/feedback arrays và evaluation mẫu | `apps/web/src/features/admin/pages/OverviewPage.tsx`, `teacher/pages/TeacherWorkspace.tsx` |
| Feedback có text/rating/7–30 ngày/page và modal question/answer/source/category | `apps/web/src/features/feedback/pages/FeedbackPage.tsx`, shared `FeedbackItem` |
| Document có bộ lọc, pages/chunks/extractedText/error và reprocess failed | `apps/web/src/features/documents/pages/DocumentsPage.tsx`, shared `LearningDocument` |
| Tenant đã có stats members/courses/enrollments, không có Document/Chat counts | `services/tenant-service/services/tenant.service.ts:getTenantStats` |
| CourseService.canAccessCourse kiểm tra tenant/membership/course/assignment/enrollment hiện tại | `services/tenant-service/services/course.service.ts` |
| Auth opaque delegation hiện chỉ action chat:ask, mandatory courseId, audience retrieval/document | `services/auth-service/dto/request/actor-delegation.request.ts`, `configs/actor-delegation.config.ts` |
| Chat feedback đã có submit/upsert và Mongo owner scope | `services/chat-service/app/services/feedback_service.py`, `repositories/mongodb/feedback_repository.py` |
| Conversation có courseId nullable và source_scope; course_only là nguồn kiến thức, không phải quyền công khai hội thoại | `services/chat-service/app/domain/entities/conversation.py`, conversation controller/repositories |
| Document entity có status/version/pageCount/failureCode, chưa có attempt/progress/chunkCount/extractedText public | `services/document-service/src/main/java/com/linh/document/entity/Documents.java` |
| Document hiện chỉ có upload/health controllers; upload pipeline là PDF và S3 → Redis → markQueued | `UploadController.java`, `UploadServiceImpl.java`, `DocumentContract.java` |
| Mongo repository giữ ingestion_jobs unique(documentId,documentVersion), Redis dedup theo jobId phiên bản | `DocumentsRepository.java`, `RedisIngestionQueueImpl.java`, `IngestionJobIds.java` |
| Chưa tìm thấy ingestion consumer/worker trong source tree đã rà soát; chỉ có prompt về worker | `rg --files` và tìm consumer/xreadgroup/worker trong services |

Unknown: worker/parser/vector writer bên ngoài repository và privacy/consent policy
đã được vận hành chấp thuận. Không tự giả định các thành phần đó đã có.

## 4. Proposed design

### 4.1. Ownership, authorization và service contracts

Tenant sở hữu role/membership/course visibility và endpoint dashboard composition.
Chat sở hữu feedback/review snapshot/summary; Document sở hữu document/job/attempt/
outbox/status. Mỗi service chỉ đọc database của mình; không join Mongo database
khác, không gọi Mongo từ Kong, không dựng dashboard bằng truy vấn trực tiếp cả ba DB.

Đề xuất quyền mặc định:

| Actor | Dashboard/feedback review | Document |
| --- | --- | --- |
| tenant_owner/tenant_admin active | Trong selected tenant và course scope hợp lệ | Read theo document:read; reprocess theo document:upload |
| lecturer active | Chỉ môn đang được phân công | Cùng kiểm tra CourseService cho môn đó |
| student/member thường | Không được đọc dashboard quản trị hoặc feedback của người khác | Chỉ read khi ACL hiện tại cho phép; không có reprocess nếu thiếu quyền upload |
| platform admin/Super Admin | Không tự bỏ qua tenant membership hoặc course ACL | Giữ chính sách CourseService hiện tại |

Thêm policy `dashboard:read`, `feedback:read` tại Tenant cho các role quản trị/
lecturer; không dùng course:read hoặc feedback:write làm quyền đọc câu hỏi người
khác. Tái sử dụng membership/assignment helpers và canAccessCourse cho phần
course/document; đây là mở policy action cần thiết, không viết lại authorization.

Actor/userId lấy từ session Auth đã xác minh. Service credential chỉ xác thực
caller, không chứng minh userId. Dashboard aggregator gọi internal summaries bằng
service credential riêng + management actor reference, không chỉ gửi header userId.

**Contract prerequisite:** opaque ad1 hiện tại chỉ chat:ask, nên không được dùng
token chat:ask để cấp quyền dashboard/feedback/reprocess. Auth/Tenant phải chốt
extension management actor trước T3: reuse opaque reference/header, live session
verification và revocation; scope selected tenant/purpose/audience, issuer allowlist
riêng, TTL ngắn. Endpoint/DTO quản trị được tách khỏi contract v1 Chat để token
management không được Retrieval/Chat-ask introspection chấp nhận. Không nới action
v1 thành wildcard hoặc nhận role/userId/authorizedCourseIds từ browser. T1 ghi rõ
storage/endpoint version bằng OpenAPI, không triển khai trước khi review contract.

Tenant resolve scope lại ở mỗi internal summary/list call; membership/session/
assignment revocation áp dụng ngay. Tenant-scoped management proof là bằng chứng
actor, không chứa quyền vĩnh viễn. Public Document/Chat APIs dùng browser session
và authorization adapters hiện có; management proof phục vụ composition nội bộ,
không yêu cầu frontend phải biết service token hoặc opaque reference.

### 4.2. API đề xuất — endpoints mới, chưa tồn tại

| Owner | API | Contract |
| --- | --- | --- |
| Tenant | GET /api/v1/tenants/{tenantId}/dashboard | Theo selected tenant; courseId optional, from/to, recentLimit 1–10 |
| Chat | GET /api/v1/tenants/{tenantId}/feedback | q <=100, rating, courseId, from/to, page>=1, pageSize 1–100 |
| Chat | GET /api/v1/tenants/{tenantId}/feedback/{feedbackId} | Chỉ snapshot đủ quyền review, không toàn bộ conversation |
| Chat | GET /api/v1/tenants/{tenantId}/feedback-summary | Cùng filter/scope với list |
| Document | GET /api/v1/courses/{courseId}/documents | q, status, page>=1, pageSize 1–100; server derive tenant |
| Document | GET /api/v1/courses/{courseId}/documents/{documentId} | Metadata + bounded safe excerpt nếu thật sự có |
| Document | GET /api/v1/courses/{courseId}/documents/{documentId}/processing | Current job/attempt/stage/error/pollAfterSeconds |
| Document | POST /api/v1/courses/{courseId}/documents/{documentId}/reprocess | Idempotency-Key bắt buộc, session-bound CSRF, HTTP 202 |
| Chat/Document | POST /internal/reporting/summary | Trusted management actor + per-service credential; không public gateway |
| Document | POST /internal/ingestion/jobs/{jobId}/attempts/{attemptId}/events | Worker credential + lease/fencing token, không browser |

API successes/errors theo envelope của từng service đã có; contract mới ghi rõ
shape, không refactor response cũ hoặc đổi frontend để accommodate. Pagination có
items/page/pageSize/total; sort ổn định createdAt DESC + id DESC, bounded offset,
index-backed query, không load toàn bộ rồi slice. Thời gian ISO 8601 UTC, from
inclusive/to exclusive; UI 7/30 ngày sẽ được API caller tương lai ánh xạ khoảng
thời gian thật, không dùng mốc demo 2026-10-17.

Lỗi ổn định: 400 VALIDATION_FAILED; 401 SESSION_INVALID; 403 ACCESS_DENIED;
404 RESOURCE_NOT_FOUND cho ID ngoài scope/không tồn tại; 409 PROCESSING_CONFLICT,
REPROCESS_NOT_ALLOWED hoặc IDEMPOTENCY_CONFLICT; 429 RETRY_RATE_LIMITED;
503 DEPENDENCY_UNAVAILABLE và 504 DEPENDENCY_TIMEOUT. Không biến sai service
credential hoặc lỗi upstream thành logout. Error text không chứa bucket/key/
stack/Redis payload hoặc cookie. Có correlation ID, no-store và audit mutation.

### 4.3. Feedback — read model và privacy

Quản lý đợt này là đọc/lọc/xem chi tiết; giữ nguyên POST submit/upsert hiện có.
Không mở repository owner-scoped cũ thành tenant-wide query tùy ý.

**Chính sách đề xuất cần duyệt:** chỉ feedback course có opt-in chia sẻ cho review
mới được teacher/admin xem Q/A. Thêm flag `shareForReview` mặc định false trên
submission; record có reviewVisibility/reviewSnapshot riêng. `source_scope=course_only`
không được xem là consent. Không công khai personal/mixed-scope history hoặc
snippet tài liệu cá nhân. Legacy feedback thiếu flag bị coi private; không tự
backfill consent true. Nếu sản phẩm muốn review mặc định phải duyệt policy riêng.

Snapshot chỉ chứa câu hỏi trực tiếp liên quan, câu trả lời được đánh giá, citation
public của course, rating/reason, course ID, timestamps và thông tin tác giả tối
thiểu. Không cung cấp các message trước/sau, token, email, full transcript hoặc
object-store key. Name/course label lấy từ nguồn server đã tin cậy hoặc snapshot
có provenance; nếu không resolve được trả nhãn thiếu/pseudonym, không tin X-User-Name.
Auth/Tenant cần contract batch display-name/course lookup tối thiểu nếu UI cần
tên thật; không truy vấn DB của chúng từ Chat và không gọi một HTTP request/row.

List summary chỉ lấy course scopes hiện được phép, review-eligible records và
conversation chưa xóa. Detail kiểm tra quyền lại. Personal feedback giữ riêng
trong luồng chủ sở hữu hiện tại. Student không truy vấn feedback của người khác.
User rút consent hoặc xóa conversation phải loại snapshot/review index trong
cùng transaction/cleanup đã fence; dashboard cache không làm nội dung cũ sống lại.

Các field phục vụ màn hình: id, student display, course display, question preview,
answer preview, source summaries, rating, category/reason, createdAt; detail có
bounded full snapshot. Category legacy không rõ trả unknown, không suy diễn nhãn.
Thống kê positive/negative/positiveRate dùng cùng filter và tập quyền của list.

### 4.4. Document tracking và schema trạng thái

Giữ nguyên upload contract và documentId/version/storageKey. Bổ sung internal
processing fields: currentAttemptId, stage, queued/started/finished/heartbeatAt,
chunkCount, safeFailureCode/message và progress nullable. Trang/detail không
expose storageKey/checksum/private infrastructure data. pages/chunks chưa biết
trả null; không trả 0 hoặc extractedText giả cho tài liệu chưa được xử lý.

Mapping cho caller tương lai: UPLOADED/QUEUED/RETRY_PENDING → pending;
PROCESSING → processing; COMPLETED → completed; FAILED → failed. Legacy upload
response vẫn giữ raw status; read DTO có rawStatus và uiStatus rõ ràng. Không
đánh dấu completed từ việc publish Redis hoặc tăng timer/progress.

API processing trả stage thật, attempt, timestamp, safe error/retryable,
pollAfterSeconds (đề xuất 3–5s). Không bắt buộc WebSocket/SSE trong đợt này.
Excerpt chỉ đọc artifact được worker tạo và đã authorization, giới hạn số ký tự;
nếu chưa có artifact trả unavailable/null. Download file gốc và full-text reader
là phạm vi riêng. Backend hiện PDF-only; không tuyên bố DOCX UI đã được hỗ trợ.

### 4.5. Reprocess, attempt, queue và outbox

Retry cùng file giữ nguyên documentVersion (đây là content version), tạo attempt
mới; không xóa Redis dedup key cũ hoặc giả tăng content version để né dedup.
ingestion_jobs giữ unique(documentId,documentVersion) hiện tại; thêm
ingestion_attempts/outbox và currentAttemptId. Event version mới có attemptId;
worker phải hỗ trợ trước khi mở gate, giữ tương thích event v1 ban đầu.

Quy trình:

1. Xác thực actor/session/Origin/CSRF, tenant/course/document:upload và scope ID.
2. Xác minh original object còn ở S3; thiếu file là lỗi không thể retry, không
   gọi upload mới hoặc tạo bản sao tài liệu. Lỗi S3 tạm thời trả dependency error.
3. Tra Idempotency-Key sau authorization. Cùng actor/document/key/payload trả
   cùng attempt, không tạo job thứ hai; key tái dùng payload khác trả 409.
4. Mongo transaction CAS chỉ nhận FAILED có retryable reason, chưa có active
   attempt; tạo attempt/outbox + audit + trạng thái RETRY_PENDING. Actor/key và
   current-attempt fence chống hai người nhấn đồng thời. Running/queued/completed
   trả 409. Cùng key retry lại được replay dù attempt đã đổi trạng thái.
5. HTTP 202 chỉ khi accepted state/outbox đã durable. Redis down sau commit vẫn
   trả accepted kèm dispatch pending/delayed thật; không gọi đã queued/processing.
   Mongo commit fail trả 503, không để attempt hoặc outbox nửa chừng.
6. Outbox dispatcher publish at-least-once với dedup theo jobId+attemptId, backoff
   và giới hạn; crash publish-before-ack được recover mà không tạo processing
   trùng. Không hứa atomic transaction Mongo+Redis+S3.
7. Worker claim/heartbeat/result bằng current attempt + lease/fencing token.
   Callback cũ không được ghi đè attempt mới. Completion cần metadata/artifact
   đã thực sự commit; stale attempt không được publish lại vector generation.
8. Config rate/cooldown/max-attempt; default đề xuất 3 reprocess/document/giờ,
   429 có Retry-After; không mở force-retry hoặc manual override cho browser.

Không lưu browser JWT/opaque actor token trong queue để worker dùng sau TTL.
Worker có credential/work item scope riêng, chỉ được cập nhật job hợp lệ. Document
và Retrieval phải thống nhất generation/attempt fencing trước xử lý vector: chỉ
generation đã hoàn tất mới được search; kết quả của worker hết lease bị bỏ qua.

**Dependency bắt buộc:** chưa thấy consumer/parser/vector writer thật trong repo.
Đợt này bổ sung job control/outbox/event contract và callback adapter. Owner
Document/ingestion phải cung cấp consumer tương thích và chứng minh PDF → artifacts
→ completion. Nếu chưa có, list/status/retry-acceptance có thể nghiệm thu riêng,
nhưng end-to-end reprocessing phải báo BLOCKED, không dùng worker fake để gọi PASS.

### 4.6. Dashboard composition

Tenant DashboardService resolve current authorized scope rồi gọi Chat/Document
internal summaries song song, không đọc DB chéo. Summary chứa scope fingerprint,
asOf và tổng trên toàn bộ tập authorized courses, không chỉ page courses đầu tiên.
Nhiều course được batch có giới hạn và deadline; thiếu batch không trả total giả.

Response gồm courses/members (reuse Tenant), documents total/byUiStatus,
recentDocuments tối đa 10, review-eligible feedback positive/negative/rate và
asOf/availability/partial. Teacher dùng đúng assigned courses và không lấy tổng
member toàn tenant. Admin chỉ selected tenant, không global mọi tổ chức.

Mỗi downstream có timeout, tổng deadline cấu hình (đề xuất 3s/downstream, 5s total).
Nếu Auth/Tenant authorization fail: fail toàn request. Nếu chỉ một data service
lỗi: 200 partial=true với section unavailable, values=null, reasonCode đã sanitize;
không trả 0 hoặc giữ số cũ mà không đánh dấu. Scope bị revoke phải fail closed.
Không cần cross-service snapshot transaction: asOf từng section ghi rõ độ lệch.

Evaluation metrics/latest run hiện chỉ demo và ngoài phạm vi: trả section
available=false/values=null, không copy mock numbers. Cache mặc định tắt cho đợt
đầu; chỉ thêm cache sau khi thiết kế invalidation membership/consent rõ ràng.

### 4.7. Gateway, migration và rollout

Chỉ thêm exact public paths/methods ở trên; worker/internal summary không công khai.
GET vẫn xác minh session/ACL ở service; POST reprocess có CSRF và retries=0 tại
edge. Business OPA integration cần route-level policy phù hợp endpoints mới,
không bỏ deny-all trên các route cũ hoặc mở blanket prefix cho tiện.

Mongo migrations dry-run trước apply, additive indexes/backfill bounded batches;
không dùng file SQL legacy của Document làm migration Mongo mới. Chat backfill
course relation từ local conversation, nhưng consent vẫn false, thiếu parent →
không reviewable. Documents legacy thiếu attempt/progress giữ unknown, không tạo
attempt đã completed giả. Gate DOCUMENT_REPROCESS_ENABLED và review-read/dashboard
mặc định đóng tới khi contracts/indexes/worker compatibility/tests sẵn sàng.

## 5. Files and components affected

Các file mới dưới đây là deliverables dự kiến, không khẳng định đang tồn tại.

| Path/module | Change | Task |
| --- | --- | --- |
| contracts/openapi/dashboard.v1.yaml (new), chat.yaml, document.v1.yaml, tenant-authorization.v1.yaml | Public/internal APIs, privacy/read scope, statuses/errors | T1 |
| contracts/openapi/management-actor.v1.yaml + examples (new) | Auth-owned additive management opaque contract | T1–T2 |
| Auth DTO/service/routes management extension (new), existing session/actor helpers | Reuse live identity/revocation; strict issuers/audiences, no wildcard action | T2 |
| Tenant `services/reporting-authorization.service.ts`, internal route/controller/validators (new/extend) | Current role/course scope for report/review | T2 |
| Tenant `services/dashboard.service.ts`, `clients/document-reporting.client.ts`, `clients/chat-reporting.client.ts`, route/controller/request/response DTO (new) | Composition/partial response | T8 |
| Chat feedback controller/service, entities/interfaces and Mongo feedback repository | Review eligibility/snapshots/list/detail/summary/filters | T3–T4 |
| Chat request/response DTOs and separate reporting authorization adapter/repository (new) | Explicit consent/read policy, no weakening owner history repositories | T2–T4 |
| Chat Mongo migration/index script + conversation delete cleanup | Additive indexes/backfill false; withdraw/delete removes snapshots | T3–T4 |
| Document `controller/DocumentQueryController.java`, `DocumentProcessingController.java` (new); DTO/service/repository query methods | List/detail/status/reprocess | T5–T6 |
| Document entity Documents + Job/Attempt/Outbox records/repositories (new/extend) | Durable state/attempt/atomic acceptance | T5–T6 |
| Document queue interface/Redis adapter/IngestionJobIds, dispatcher/worker-event controller + adapters (new/extend) | Attempt-aware events/outbox/leases/fences | T6–T7 |
| Document Mongo migration Java/script, model docs, application.properties/.env.example | Index readiness/config/gates, no real secrets | T3, T5–T7 |
| Worker/ingestion integration contract and Retrieval generation adapter if needed | Owner handoff/consumer compatibility; implementation separate unless approved | T7 dependency |
| infrastructure/gateway/kong/kong.yml + routing/security tests | Exact user APIs; internal denied; no retries on reprocess | T9 |
| Node/Chat/Document unit/contract/integration tests, isolated operations E2E fixture | Role/privacy/race/outbox/partial failure evidence | T10–T11 |
| .github/workflows operational checks (new/extend), backend README/examples/handoff | Cross-language CI, scope allowlists, rollout/recovery | T11–T12 |

Code follows each service's current language/style: Node/TypeScript for Tenant/
Auth, Python for Chat, Java 21/Spring for Document. No new service/database or
paid dependency is proposed. Final exact new Auth adapter file names/storage are
locked at T1 contract review, before implementation; don't improvise during Cook.

## 6. Ordered implementation tasks

| ID | Task | Files/modules | Check/expected result | Depends on |
| --- | --- | --- | --- | --- |
| T1 | Chốt data/privacy/worker/auth contracts và API samples; rà base PR #25/#26 | OpenAPI/examples/handoff | Contract review: scope/consent/attempt semantics explicit, no invented existing endpoint | Duyệt Plan |
| T2 | Implement shared reporting authorization + management actor extension | Auth/Tenant + consumer adapters | Existing Auth/Actor suites + new security tests; old chat:ask contract unchanged; revocation immediate | T1 |
| T3 | Additive Mongo schema/index/readiness migration | Chat/Document migration/model docs | Dry-run/apply trên DB fixture; legacy remains private/unknown, no data loss | T1 |
| T4 | Feedback eligibility/snapshot/list/detail/summary và cleanup | Chat modules/tests | pytest unit/contract/integration; student/other-course denied, private histories absent | T2–T3 |
| T5 | Document list/detail/status và raw/ui mapping | Document query modules/tests | mvn test; scope/status/null metadata and stable pagination correct | T2–T3 |
| T6 | Reprocess acceptance/attempt/idempotency/transaction + outbox | Document processing/queue repos/tests | Race/fault tests: one active attempt, durable acceptance, no duplicate processing | T5 |
| T7 | Outbox dispatcher, worker lifecycle/fencing and owner handoff | Document queue/event adapters + contract | Redis crash recovery/lease tests; real consumer E2E required before completed claim | T6 + compatible consumer |
| T8 | Dashboard composition/scoping/partial semantics | Tenant dashboard + clients/tests | Complete/cross-role/downstream timeout/partial tests; no fake zeros/evaluation | T4–T5, T2 |
| T9 | Exact gateway exposure, keep guards and internal denial | Kong config/tests | Static + Docker gateway tests for read/reprocess/Origin/CSRF | T4–T8 |
| T10 | Cross-service integration: seeded feedback, PDF job outcomes, ACL revoke/races | E2E fixture/tests | Actual Mongo/Redis/S3/Kong; no mock worker presented as real ingestion | T7–T9 |
| T11 | Backend build/typecheck/regression, migration/CI evidence | Existing/new tests/workflows | All scoped checks on exact head; failures/blockers recorded, not skipped green | T10 |
| T12 | Docs/config examples/report/review/rollout checklist | READMEs/handoff/report | Frontend diff empty, reviewer decision, no secret or deploy | T11 |

Thực hiện lần lượt để mỗi khối review được. Feedback T4 và Document T5 có thể
độc lập sau contracts/authorization/migrations, nhưng không tự chạy nhiều agent
hoặc sửa shared contracts đồng thời. Không có phân công nhiều agent ở kế hoạch này.

## 7. Dependencies and prerequisites

- Trước Cook fetch/kiểm tra main và PR #25/#26; tạo nhánh mới có duy-tam từ nền
  đủ dependency. Không merge/rewrite nhánh đã publish hoặc đưa công việc không
  liên quan của người khác vào PR. Có thể chia commit/PR theo service sau khi
  được phép publish; hiện chưa commit/push hoặc tạo nhánh.
- Auth/Tenant owner phải review management actor/read-policy extension; Chat
  owner review consent/retention; Document/ingestion owner bàn giao consumer,
  generation fencing và event compatibility. T1 là điều kiện kỹ thuật bắt buộc.
- Java 21 + Maven, Node workspace toolchain và Python >=3.11 với dev dependencies
  của Chat theo pyproject. Không nâng framework/dependency ngầm.
- Mongo replica sets riêng của service, Redis Streams, S3 private bucket và
  Docker/Kong cho E2E. Local hiện thiếu Docker: chỉ local unit/native checks
  không đủ đóng AC12; không tự cài hệ thống hoặc push chạy CI khi chưa được yêu cầu.
- Stage Cook/Test/Review dùng skills tương ứng trong `.agents/skills`; không dùng
  frontend implementation workflow vì frontend không đổi.

## 8. Testing and verification strategy

Commands có sẵn: root npm run build/typecheck/test; Document
`mvn -B -ntp -f services/document-service/pom.xml test`; Chat từ thư mục service
`python -m pytest tests/unit tests/contract` và `python -m pytest tests/integration`
sau khi đáp ứng fixture/env; gateway `npm run test:gateway-auth` hiện kiểm tra Auth,
không được coi tự động bao phủ các APIs mới nếu chưa mở rộng tests.

Operations E2E command/workflow mới sẽ được thêm ở T10–T11, chưa tồn tại và chưa
có kết quả. Không chạy tests/migrations trong lượt Plan này.

| AC | Verification |
| --- | --- |
| AC1 | Tampered user/tenant/course/action/audience, bad service credential, revoked session/membership/assignment; old Actor chat:ask regression |
| AC2 | Owner/admin vs assigned/unassigned lecturer vs student, cross-tenant guessed IDs, bounded query/sort/pagination/date boundaries |
| AC3 | Consent false/legacy/personal/mixed excluded; opted-in snapshot only, no whole transcript; consent withdrawal/conversation delete erases read view |
| AC4 | Feedback same filters for list/detail/count, stable upsert without duplicate, category/name unknown handled honestly, no N+1 external lookups |
| AC5 | Document actual metadata/raw/ui status mapping, null unknown, safe errors and excerpt availability; PDF limitation explicit |
| AC6 | Concurrent same/different Idempotency-Key, payload conflict, running/queued/completed reject; max retry/cooldown/rate/CSRF |
| AC7 | Mongo rollback, Redis down after commit, publisher crash-after-publish, duplicate delivery, no lost accepted work or double attempt |
| AC8 | Worker crash/lease expiry, stale callback, current-attempt/generation fence, real completion vs accepted distinction |
| AC9 | Dashboard all authorized courses beyond first page, counts reconcile section source, teacher isolation, timestamps/zero denominator |
| AC10 | Chat/Document unavailable → explicit partial/null; Auth/Tenant auth unavailable → fail closed; no fake evaluation numbers, no stale private cache |
| AC11 | Exact edge routes, internal/worker denial, Origin/CSRF and retries=0, no credentials/log/S3 key leaks |
| AC12 | Migration dry/apply/re-run/rollback, Node/Python/Java regression, real Docker end-to-end with actual consumer; frontend diff empty and exact HEAD report |

Tests phải kiểm tra hành vi/thất bại và ranh giới dữ liệu thật, không chỉ snapshot
DTO hoặc mock callback rồi đánh dấu ingestion thành công. Use fixture timestamps,
but never hard-code demo date as API business logic.

## 9. Risks and mitigations

- Privacy: course_only không có nghĩa teacher có quyền đọc chat. Consent/snapshot
  policy cần duyệt; không tự xuất private legacy feedback để lấp dashboard.
- Chưa có consumer: APIs có thể đầy đủ nhưng tài liệu mãi queued. Gate retry và
  completion acceptance phụ thuộc real worker evidence, không fake progress.
- Redis dedup theo content version hiện tại chặn requeue: attempt-aware outbox
  phải phối hợp consumer trước rollout; không xóa dedup key thủ công.
- Cross-service aggregation chậm/lỗi: batch + bounded deadline + explicit partial,
  không dữ liệu giả, không truy vấn chéo DB hoặc N+1 HTTP.
- Quyền thay đổi giữa các call: live session/scope checks và per-call asOf; cấm
  cache quyền dài hạn, fail closed khi không chứng minh được authorized scope.
- UI chỉ có bốn trạng thái, Document raw fields khác và DOCX chưa hỗ trợ: preserve
  legacy contract, add honest read DTO mapping; không sửa frontend trong đợt này.
- Thay Auth reference/migration/event nhiều owner: contract-first, additive/
  versioned và regression trước bật gate. Không nới v1 validators để “chạy tạm”.

## 10. Acceptance criteria

- [ ] AC1: Trusted actor/session/tenant và đúng actions ở mọi public/internal call; service credential không giả user.
- [ ] AC2: Role/course isolation và list/filter/pagination contract đúng.
- [ ] AC3: Feedback review opt-in/minimal; private/personal/legacy không bị công khai.
- [ ] AC4: Feedback list/detail/summary đầy đủ và nhất quán với submission/cleanup.
- [ ] AC5: Document read/status/error lấy dữ liệu thật, không giả progress/artifacts.
- [ ] AC6: Retry đúng trạng thái/quyền/CSRF/idempotency/rate, một active attempt.
- [ ] AC7: Accepted request bền vững và recover được qua Redis/Mongo/crash boundaries.
- [ ] AC8: Worker lifecycle/generation fencing có evidence; completion thật hoặc ghi BLOCKED rõ.
- [ ] AC9: Dashboard tổng đúng scope/toàn bộ course set, không chỉ page đầu.
- [ ] AC10: Partial/dependency semantics trung thực, không fake evaluation metrics.
- [ ] AC11: Gateway chỉ public APIs đã duyệt, nội bộ/worker không exposed, secret/log an toàn.
- [ ] AC12: Tests/migrations/CI và real runtime evidence đạt, frontend không đổi; không tự push/merge/deploy.

## 11. Rollback or recovery

Đóng gates dashboard/review/reprocess và rút routes mới đã validate. Ngừng dispatcher
nhận mới nhưng không xóa accepted outbox/attempts hoặc dedup keys; drain/recover
theo version, không replay event mới vào consumer cũ không hiểu attemptId.
Giữ tài khoản, document object, jobs/audit/feedback; không chuyển consent false
thành true để rollback schema. Migrations additive không drop fields/indexes
đang được consumer dùng. Stale worker không được promote generation sau rollback.
Không down -v database/network thật. Mở lại chỉ sau scope/consumer/permission test.

## 12. Completion checklist

- [ ] Người dùng duyệt các lựa chọn privacy/authorization/retry và plan trước Cook.
- [ ] Contract owners khóa T1, dependency worker rõ branch/commit/evidence.
- [ ] T1–T12 xong hoặc phần blocked/deferred được ghi rõ, không coi là full completion.
- [ ] AC1–AC12 có mapping test và evidence trên exact head.
- [ ] Docs/OpenAPI/examples/migrations/env examples đúng implementation.
- [ ] Review độc lập ghi quyết định; không tự gọi self-check là independent review.
- [ ] Frontend diff rỗng, không secret/real .env hoặc thay nhánh người khác.
- [ ] Handoff/rollout/rollback đầy đủ; chưa publish/deploy nếu chưa được yêu cầu.
