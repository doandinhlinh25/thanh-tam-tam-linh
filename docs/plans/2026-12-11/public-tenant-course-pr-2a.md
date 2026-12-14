# Plan: PR 2A — public Tenant/course read contract và handlers

- Task ID: `2026-12-11-public-tenant-course-contract`.
- Status: `APPROVED (by user, 2026-12-11)`.
- Ngày: 2026-12-11.
- Direction: A được chọn để lập Plan khi user yêu cầu “`$plan cho PR 2A`” sau
  đề xuất A/2A → 2B. User duyệt bản Plan và gọi Cook: “xác nhận duyệt plan, $cook”.
- Inputs: [Scout](../../reports/2026-12-11/2026-12-11-public-tenant-course-contract-scout.md),
  [Brainstorm](../../reports/2026-12-11/2026-12-11-public-tenant-course-contract-brainstorm.md),
  [handoff](../../handoffs/2026-12-11-public-tenant-course-contract.md),
  [Node conventions](../../development/coding-conventions.md),
  [service boundaries](../../architecture/service-boundaries.md).
- Baseline: `feat/public-tenant-course-contract` tại
  `a5002d234f6655d39a2832fe1c40eac4e713825f`.
- Worktree: `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-tenant-course`.
- GitHub main đã đối chiếu bằng `git ls-remote origin refs/heads/main` trong Plan:
  vẫn `a5002d2`. `git log a5002d2..HEAD --oneline` rỗng. Không fetch/merge/switch,
  tạo branch hoặc triển khai code trong pha Plan.

## 1. Objective and background

Tạo contract đọc Tenant/course phiên bản v1 cùng handler thật để FE sau này lấy
tenant, membership role và course được phép đọc của tài khoản đang đăng nhập.
PR 2A bàn giao OpenAPI/examples, HTTP boundary, DTO, scoped queries và bằng chứng
direct Auth/Tenant/Mongo. PR 2B mới mở route Kong và kiểm chứng HTTPS gateway.

Tenant hiện có nghiệp vụ thật nhưng response legacy chứa model Mongo và API
browser chưa được route public. Cần boundary mới, tái sử dụng authority của Auth
và Tenant, giữ contract legacy. Không dùng dữ liệu demo làm quyền hoặc DTO.

## 2. Scope and non-goals

Trong PR 2A:

- Bốn GET reads, HEAD tương ứng, OPTIONS preflight cho đúng operation shapes.
- Contract/examples v1, DTO project rõ ràng, validation path/query và shared
  `ApiResponse` cho success/error của những operation mới.
- Active tenant/current membership; course policy tương đương `course:read` hiện
  có; page/filter/count đúng phạm vi, deadline hữu hạn, kiểm chứng lại trước trả.
- Test boundary/query/ACL/race, real Auth/Tenant/Mongo integration, CI scope và
  nối suite mới vào root tests; tài liệu handoff cho gateway/FE.
- Ghi quyết định kiến trúc A trong Cook sau khi Plan được duyệt, với trạng thái
  triển khai gateway còn pending; không tuyên bố ADR là bằng chứng deploy.

Ngoài PR 2A: sửa Kong/OPA/Compose/Docker/TLS; frontend code/activation; course CRUD,
members/invitations/enrollment writes/settings; counts/capability map/plan/quota;
Chat/Document/Retrieval implementation; production rollout, real data migration,
dependency upgrade, index/schema changes. Các chức năng này không được kéo vào
chỉ để làm test thuận tiện. PR #37 giữ riêng, không cherry-pick local-auth profile.

## 3. Current-state findings

| Verified finding | Evidence |
| --- | --- |
| Chưa có public Tenant/course browsing contract; internal contract không dùng cho browser | `contracts/openapi/tenant-authorization.v1.yaml:5`; Scout path inventory |
| `/admin/tenant` gắn Origin/Auth/CSRF middleware legacy; list/detail có shape `code/tenant(s)/course(s)` | `services/tenant-service/routes/admin/index.route.ts:9`; controllers/admin |
| My-tenants lọc membership active nhưng không lọc tenant.status; trả raw model | `services/tenant-service/services/tenant.service.ts:27` |
| Course role/status policy nằm trong Tenant; list dùng unbounded distinct IDs và sort thiếu ID tie-break | `services/tenant-service/services/course.service.ts:38`, `:125` |
| AuthClient đã phân biệt SESSION_INVALID và 503 dependency, nhận timeoutMs | `services/tenant-service/helpers/auth.helper.ts:14`, `:77` |
| Tenant index.ts có CORS và JSON parser toàn cục trước routes; lỗi legacy format riêng | `services/tenant-service/index.ts:26`, `:66`; `helpers/error.helper.ts` |
| `@saas/common` có success/failure/formatInstant; Tenant đã phụ thuộc package đó | `packages/common/src/index.ts`; `services/tenant-service/package.json` |
| Native Mongo replica-set/Auth+Tenant test harness có sẵn; test Tenant in-process hiện mock Auth | `test/platform.integration.ts:130`; `services/tenant-service/test/internal.integration.test.ts:134` |
| Root npm test chưa chạy suite public mới; Tenant workspace không có test script | `package.json`; `services/tenant-service/package.json` |
| CI Auth có allowlist file; main chưa cho phép các file mới dự kiến | `.github/workflows/auth-features.yml:47` |
| Root lockfile có YAML/Joi/Mongoose/tsx/native Mongo test dependencies; không thấy OpenAPI/JSON Schema validator độc lập | manifests/lockfile và search dependency names |
| Kong có dashboard riêng, nhưng chưa route bốn reads; `/api/tenants` legacy còn OPA-denied | `infrastructure/gateway/kong/kong.yml:29`, `:115` |

State hiện tại chỉ có ba file task chưa track (Scout, Brainstorm, handoff). Giữ
nguyên chúng; main worktree cũ có untracked user work và không được sửa/reset.
Không có nested AGENTS.md trong tracked tree đã kiểm tra.

Assumptions: metadata/role tối thiểu đủ cho selector đầu tiên; chưa cần index mới.
Chưa đo query plan/latency thực và chưa có dependency install tại worktree này.
Đây không phải cam kết production scale hay test PASS.

## 4. Proposed design

### 4.1 Contract and observable behavior

Owner của contract còn thiếu: Codex trong PR 2A, dựa hướng A user chọn. T1 hoàn
thành OpenAPI/examples trước handlers; không coi candidate paths là API sẵn có.

| Operation mới | `data` | Query |
| --- | --- | --- |
| `GET /api/v1/tenants` | `{tenants: TenantSummary[], pagination}` | page, limit |
| `GET /api/v1/tenants/{tenantId}` | `{tenant: TenantSummary}` | không có |
| `GET /api/v1/tenants/{tenantId}/courses` | `{courses: CourseSummary[], pagination}` | page, limit, search, status |
| `GET /api/v1/tenants/{tenantId}/courses/{courseId}` | `{course: CourseSummary}` | không có |

Định nghĩa GET/HEAD/OPTIONS trong `tenant-course.v1.yaml`. HEAD thực hiện cùng
auth/ACL/status/headers, không body. OPTIONS không introspect session, không query
DB, không Set-Cookie; origin cấu hình nhận preflight cho GET/HEAD/OPTIONS. Origin
không hợp lệ không nhận credentialed CORS permission. CORS không thay authentication.

Tenant DTO: `id, code, name, description, status, role, createdAt, updatedAt`;
status chỉ active. Course DTO: `id, tenantId, code, name, description, status,
createdAt, updatedAt`. Course status active/draft/archived, role enum backend.
Tất cả trường required, additionalProperties=false; description rỗng khi vắng;
timestamps UTC ISO 8601 qua formatInstant; ID lowercase hex. Không thêm raw Mongo
metadata, IDs người khác, plan/quota, logo URL, counts hoặc quyền action suy diễn.
Missing/corrupt persisted identity/status/timestamp cần để dựng DTO: fail sanitized,
không bịa giá trị hay âm thầm bỏ record.

Success/error dùng success/failure của `@saas/common`, không migrate API cũ.
OpenAPI có components cho DTO, list/detail success, common failure, session cookie,
cache headers và error-code enum; example file có cả success, empty và failures.
Không sửa `contracts/openapi/common.yaml` để tránh ảnh hưởng consumer khác.

### 4.2 Public HTTP boundary riêng

Đăng ký router mới trước global CORS/JSON middleware trong Tenant index.ts, chỉ
handle đúng bốn operation shapes. Router giữ strict/case-sensitive matching;
không `.use('/api/v1/tenants', catchAll)` chặn dashboard hoặc feature route khác.
Local public boundary đặt no-store/no-referrer trước mọi response, CORS một lần,
đọc cookie thông qua middleware cục bộ. Legacy pipeline tiếp tục xử lý các route
còn lại như trước. Không route/rewrite `/admin` và không nâng trust proxy.

Coordinator cho GET/HEAD: authenticate → validate input → đọc bản nháp → final
authenticate → fresh scoped read → project/serialize. Error handler cục bộ chỉ
xử lý lỗi operation mới, không serialize legacy errors. JSON body không phải input
của reads: declared nonempty body/transfer body bị 400 trước parser; không parse
Mongo selector từ req.body. OPTIONS không đi qua body/auth/data pipeline.

Chi tiết triển khai cần duyệt cùng Plan: tại direct service, method không hỗ trợ
trên đúng operation shape trả **405 METHOD_NOT_ALLOWED**, `Allow: GET, HEAD,
OPTIONS`, không side effect. Kong trong 2B sẽ không forward những method này.
Unknown path/suffix đi tiếp legacy not-found, không được router v1 coi là data read.
Malformed encoded path trên operation mới được normalize thành 400 nếu router
nhận diện; path normalization cuối qua Kong thuộc test 2B.

### 4.3 Validation and errors

Parse raw URL bằng URLSearchParams để phát hiện duplicate keys trước khi req.query
có thể collapse chúng. Nhận đúng scalar keys ở bảng 4.1; reject unknown/bracket/
object/operator/duplicate. Joi hiện có kiểm types, enum, length và bounds rồi tạo
request DTO đã chuẩn hóa. Path đúng 24 hex chars, uppercase được normalize; không
dùng x-tenant-id fallback. page 1..1,000,000; limit 1..100; defaults page=1, limit=20;
search trim <=100 chars, escape regex; status active/draft/archived.

| HTTP / errorCode | Mapping |
| --- | --- |
| 400 VALIDATION_FAILED | Path/query/read body không đúng; fieldErrors cố định theo field, không echo raw input |
| 401 SESSION_INVALID | Thiếu cookie hoặc Auth xác nhận session invalid; cùng session ở final check |
| 404 RESOURCE_NOT_FOUND | Scoped resource không tồn tại/không active/sai tenant/không được phép; cùng safe body |
| 405 METHOD_NOT_ALLOWED | Chỉ direct-service unsupported method trên operation shape; no write |
| 503 AUTH_SERVICE_UNAVAILABLE | AuthClient network/timeout/outage |
| 503 AUTH_SERVICE_CREDENTIAL_INVALID | Credential Tenant→Auth sai; không buộc user login |
| 503 AUTH_RESPONSE_INVALID | Auth shape lỗi; unexpected Auth 404/409 không được suy là tenant/course 404 |
| 503 DEPENDENCY_UNAVAILABLE | Datastore/timeout/không hoàn tất kiểm scope; không fake empty/partial |
| 500 INTERNAL_ERROR | Unexpected/corrupt DTO source; sanitize, không stack/DB details |

Không phân loại mọi 401 upstream là session invalid; mapper dùng reasonCode và
whitelist như AuthClient. Auth actor ID/tokenId ở hai lần check phải khớp; valid
response đổi actor/binding là 503 AUTH_RESPONSE_INVALID, không cấp quyền mới.
Không sửa Auth/session/legacy error semantics. Không dùng blanket `catch => 404`.

### 4.4 Queries, policy and concurrency

Repository mới chỉ đọc Tenant DB qua model collections hiện có. Dùng aggregation
với `$lookup` Tenant/membership/assignment/enrollment ngay trong cùng DB, không join
Auth DB, không materialize toàn bộ IDs bằng find/distinct rồi đưa `$in` vào memory.
Collection/session lấy qua connection đang ready của Tenant; không chờ Mongoose
buffering vô hạn khi DB rớt và không đổi global buffering của route legacy.

- Tenant list: active nondeleted tenant + active nondeleted membership actor;
  role được trả từ đúng membership đó.
- Scoped reads: active tenant/current membership là điều kiện bắt buộc. Course
  read: owner/admin mọi nondeleted course; lecturer active+assignment; student
  active+active enrollment. Các role lạ fail closed. Query predicate thuộc Tenant,
  được đối chiếu với CourseService.canAccessCourse trong matrix tests; không đổi
  method legacy hoặc copy policy sang Kong/FE.
- Status filter giao với quyền; nonmanager lọc archived/draft trả 200 rỗng.
  Search tên/mã, literal escaped. Sort createdAt DESC, _id DESC; match ACL/search/
  status trước pagination/count. `$facet` trả rows <=limit và total scalar; detail
  chỉ một record, không fetch lecturers/counts. Không allowDiskUse ngoài ý muốn.
- Mỗi read snapshot dùng session read-only ngắn với readConcern snapshot trên
  replica set để rows/total/role đồng nhất tại một thời điểm; không tăng tenant
  revision/audit hoặc viết khóa. Các operation trong cùng session chạy tuần tự.
- Sau initial read và final Auth check, chạy lại **snapshot mới toàn bộ scoped
  query/count**; chỉ trả bản cuối. Tenant list có scope vừa bị revoke sẽ loại row
  và tính lại total; scoped resource mất quyền trả 404. Không filter bớt row rồi
  giữ total cũ hoặc trả kết quả initial khi recheck lỗi.

Hai snapshot/Auth rechecks không tạo atomic transaction giữa Auth DB và Tenant DB.
Contract ghi rõ dữ liệu/quyền phản ánh lần kiểm chứng cuối; revoke sau điểm đó
không thể thu hồi bytes đã trả. Request kế tiếp phải kiểm lại. Không cache allow
giữa request, không tự replay toàn bộ request khi quyền đổi.

Deadline tổng **8,000 ms** bằng monotonic time; mỗi Auth call tối đa min(3,000 ms,
budget còn lại) thông qua timeoutMs có sẵn của AuthClient. Mỗi Mongo snapshot có
timeout hữu hạn theo budget còn lại, dùng session.withTransaction timeoutMS cùng
maxTimeMS và primary reads; không loop retry ngoài deadline. Không Promise.race
bỏ lại query chạy không quản lý. Cleanup session/timer/cursor trong finally và
không gửi response sau deadline/disconnect. Module deadline áp dụng cục bộ, không
đổi global DB pool hoặc timeout của route khác.

Public coordinator kiểm deadline cả success/catch của từng Auth call để phân biệt
abort/read-body timeout với malformed JSON, vì helper legacy có thể map body-read
failure thành AUTH_RESPONSE_INVALID. Không sửa helper legacy để đạt public mapping.

Driver types từ lockfile/runtime đã cài ở worktree Auth cho thấy transaction
timeoutMS có sẵn; Cook phải compile/probe trong đúng worktree sau npm ci. Nếu driver
không thực thi được bound đã định, coi task chưa xong và sửa trong phạm vi; không
claim timeout chỉ từ timer. Timeout/transaction query thực tế thuộc acceptance.

Không schema/index/migration trong Plan này. Explain trên fixture lớn vừa phải
ghi stage/docsExamined/query cost để phát hiện query unbounded; không đặt benchmark
SLA từ fixture. Nếu cần index mới để đáp ứng contract thì revise Plan trước thêm.

### 4.5 PR boundary and next handoff

2A chỉ có direct-service HTTP evidence, gateway config không đổi. 2B dùng contract
và handlers này, bổ sung exact HTTPS routes + real Auth/Tenant/Kong fixture. Legacy
OPA vẫn deny/fail-closed; route mới service-authorized là quyết định A và sẽ có
ADR trong Cook. Không bật FE flag hoặc suy ra Chat/upload readiness từ course read.

## 5. Files and components affected

Paths dưới đây tính từ repository root. File “new” chưa tồn tại và chỉ được tạo
trong Cook sau approval. No shared domain package/no production dependency mới.

| Path | Change | Task |
| --- | --- | --- |
| `contracts/openapi/tenant-course.v1.yaml` (new) | Bốn operations, HEAD/OPTIONS, DTO/query/envelope/error/security | T1 |
| `contracts/examples/tenant-course.v1.json` (new) | Positive/empty/filter/validation/session/scope/dependency examples | T1 |
| `test/tenant-course-contract.test.js` (new) | Parse/ref/operation/schema/example conformance; explicit gate absence | T1/T7 |
| `test/helpers/tenant-course-contract.cjs` (new) | Test-only schema field/ref/assertion helpers dùng chung static và HTTP suites | T1/T6 |
| `services/tenant-service/configs/public-tenant-course.config.ts` (new) | Paths/limits/roles/statuses/error codes/messages/deadline constants | T2 |
| `services/tenant-service/dto/request/public-tenant-course.request.ts` (new) | Typed raw query/path validation | T2 |
| `services/tenant-service/dto/response/public-tenant-course.response.ts` (new) | Types và explicit DTO projection/formatInstant | T2 |
| `services/tenant-service/exceptions/public-tenant-course.exception.ts` (new) | Public business errors/fieldErrors | T2 |
| `services/tenant-service/helpers/public-tenant-course.helper.ts` (new) | Request budget/session coordinator support; safe error classification | T2/T5 |
| `services/tenant-service/middlewares/public-tenant-course.middleware.ts` (new) | CORS/no-store/cookie/body/method boundary và shared-envelope errors | T2 |
| `services/tenant-service/routes/public-tenant-course.route.ts` (new) | Exact strict read route factory, isolated error boundary | T2/T3/T4 |
| `services/tenant-service/controllers/public-tenant-course.controller.ts` (new) | HTTP controller adapters, không own ACL/model serialization | T3/T4 |
| `services/tenant-service/repositories/public-tenant-course.repository.ts` (new) | Tenant-owned aggregate queries, snapshot/budget/projection | T3/T4/T5 |
| `services/tenant-service/services/public-tenant-course.service.ts` (new) | Four read use cases, Auth recheck và fresh scoped result | T3/T4/T5 |
| `services/tenant-service/index.ts` | Register exact new router before global legacy pipeline; không intercept dashboard | T3 |
| `services/tenant-service/test/public-tenant-course.test.ts` (new) | Pure boundary/validation/DTO/errors; controlled doubles ghi rõ | T2/T5 |
| `services/tenant-service/test/public-tenant-course.integration.test.ts` (new) | Real Tenant DB, ACL parity/explain/race tests; Auth double chỉ để deterministic faults | T3/T4/T5 |
| `test/tenant-course.integration.ts` (new) | Spawn real Auth/Tenant, real cookie/session/native Mongo suite | T6 |
| `package.json` | New sequential test:tenant-course command, nối root npm test | T7 |
| `.github/workflows/auth-features.yml` | Explicit allowlist các path trên, summary/evidence suite mới; giữ default rejection | T7 |
| `services/tenant-service/README.md` | Public read contract/direct checks/limitations/gateway pending | T8 |
| `docs/engineering/frontend-api-map.md` | Handoff reads đã contract/handler nhưng FE/gateway còn pending, không sửa các screen khác | T8 |
| `docs/decisions/0002-public-tenant-course-read-boundary.md` (new) | Record A/roles/envelope/404/service enforcement và 2B gate sau approval | T1 |
| Task handoff, Scout/Brainstorm, this Plan và later Test/Review reports | Preserve history, approval/evidence/stage log; commit đúng task docs | T0–T8 |

Read-only inputs: existing Tenant/Auth services/helpers/models/legacy routes,
common/http packages, gateway/OPA/Compose, frontend application. `package-lock.json`
không cần đổi vì chỉ thêm script; nếu npm ci làm thay lockfile, điều tra trước commit.
Tên/helper layout nhỏ có thể điều chỉnh nếu giảm trùng lặp, nhưng ghi deviation
và giữ exclusive public boundary; không thêm shared framework rộng hơn.

## 6. Ordered implementation tasks

Owner tất cả tasks: Codex, một agent, tuần tự. Không spawn agent/coordination record.
Các task chia sẻ router/service/repository/test/config nên không edit song song;
đặc biệt build/test service không chạy song song để giữ giới hạn RAM của user.

Command IDs ở mục 8: V0 Git, V1 build/typecheck, V2 contract, V3 boundary, V4 DB,
V5 real services, V6 full regression, V7 CI/diff. New test commands chỉ chạy sau
khi file tương ứng được tạo, không claim chúng đã tồn tại/đã chạy trong Plan.

| ID | Task | Files | Verify with | Expected | Depends on |
| --- | --- | --- | --- | --- | --- |
| T0 | Nhận approval, refresh main, inspect/preserve task docs/user work, npm ci đúng worktree; baseline checks | Existing branch, task docs only | V0; V1; existing gateway/static/root baseline khi cần xác định lỗi | HEAD dựa fresh main; không mất untracked work; dependencies đúng lockfile; record exact failures | Plan APPROVED |
| T1 | Publish contract/examples và ADR nội bộ; test refs/shapes/methods | Contract, examples, contract test/helper, ADR | V2; check examples/ref/security/HEAD; git diff --check | Bốn GET/HEAD/OPTIONS rõ; schema đóng; no gateway claim | T0 |
| T2 | Build validation, DTO, exception/error/deadline/HTTP boundary | New config/request/response/exception/helper/middleware/route + boundary test | V1 Tenant; V3 | Defaults/bounds/duplicates/body/405/CORS/no-store/DTO failures đúng; legacy unaffected | T1 |
| T3 | Tenant list/detail query + use cases/controllers; mount exact public router | Repo/service/controller/router/index + DB tests | V3; V4 tenant cases; V1 Tenant | Active-only, đúng role/scope/page/count; empty user; no dashboard interception | T2 |
| T4 | Course list/detail với ACL query parity, filters và stable sort | Repo/service/controller/router + DB tests | V4 course/ACL/filter cases; existing Tenant internal suite | Role/status/assignment/enrollment đúng; no cross-tenant fields/counts | T3 |
| T5 | Final Auth + fresh snapshot, finite budgets, faults và deterministic revocation/races | Helper/service/repo + boundary/DB tests | V3/V4 fault/race/deadline; explain capture | Không stale initial result/total; dependency lỗi fail closed; no unbounded job/session leak | T4 |
| T6 | Real spawned Auth/Tenant/Mongo contract/ACL/session regression | New root integration suite + test helpers | V5; existing test:platform/test:actor-delegation khi có concern liên quan | Real login/introspection/session revoke/rights/output shapes chứng minh; no mock-as-E2E claim | T5 |
| T7 | Nối suite vào npm test và CI scope, verify full regression tuần tự | package.json, Auth workflow, contract/CI assertions | V6; V7 | New tests thật sự chạy; tee fail-fast/default scope rejection giữ; report baseline separately | T6 |
| T8 | Hoàn thiện README/FE contract handoff, Cook checkpoint, ready for Test/Review | README, api-map, handoff/Plan/evidence reports | V7; map AC1–AC12; verify 2B gate | Docs đúng implementation và direct HTTP limit; không auto-publish/merge | T7 |

Checkpoint commit theo standing user authorization, sau phần nhỏ check pass:

1. `docs(api): define public tenant and course read contract` — T1 + task docs.
2. `feat(tenant): add public read validation and response boundary` — T2.
3. `feat(tenant): expose membership-scoped tenant reads` — T3.
4. `feat(tenant): expose authorized course reads` — T4.
5. `fix(tenant): recheck public read scope before responding` — T5.
6. `test(tenant): verify public reads with real Auth sessions` — T6.
7. `ci(tenant): enforce public read regressions` — T7.
8. `docs(tenant): document public read handoff and limits` — T8 nếu đủ độc lập.

Không tạo commit rỗng; nếu task lớn hơn dự kiến, tách tiếp phần đã kiểm chứng.
Stage đúng file, không git add toàn repo/unrelated generated files. Commit local
được user yêu cầu xuyên suốt task; push/PR 2A không mặc nhiên thực hiện trong Cook.

## 7. Dependencies and prerequisites

- Plan phải APPROVED trước T0 implementation. User chọn A để lập Plan không đủ
  để đánh dấu Plan APPROVED. Sau approval ghi approver/date vào handoff/Plan.
- Skills Cook phải mở: [cook](../../../.agents/skills/cook/SKILL.md). Đây là backend
  API work; không áp dụng frontend-api-integration/security để triển khai quyền
  server vì scope các skill đó là browser. Theo Node conventions và ownership.
  Pha sau dùng [test](../../../.agents/skills/test/SKILL.md) và
  [review](../../../.agents/skills/review/SKILL.md); chỉ cần specialist FE khi bắt
  đầu PR FE thật. Không có backend specialist SKILL riêng trong skill index.
- Branch policy: dùng worktree/branch riêng hiện tại; V0 fetch main và ls-remote
  trước first edit. Nếu main tiến: fast-forward chỉ khi an toàn, không collision
  task docs; nếu cần thì preserve docs trong clean worktree dựa main mới, ghi rõ
  base. Refresh findings/Plan nếu relevant source/contract đổi. Không reset/clean/
  stash/rebase/force push; không sửa main worktree cũ.
- Node 22+ và npm đúng lockfile; Mongo native binary 7.0.24 cho replica-set tests.
  Cài bằng npm ci trong worktree, không symlink/reuse ESM resolution hack từ worktree
  khác như lần Scout. Không download hoặc start stack trong Plan.
- Không thêm dependency. Contract conformance dùng YAML hiện có, explicit Node
  assertions và HTTP responses; không claim full OpenAPI standards validation
  khi chưa có validator tương ứng. HTTP behavior tests là source of evidence.
- Không cần Docker/FE/Java/Chat build cho focused PR 2A checks. Root operation
  regression có cross-language test: khi cần chạy, tuần tự và ghi prerequisite.
- Historical PR #37 CI có Chat cancellation/hash failures và Maven HTTP429.
  Không assume chúng đã hết hoặc còn nguyên ở thời điểm Test: xác minh same check
  trên base riêng khi fail; không sửa Chat/test expectation hoặc disable job.
- Index/schema/migration chưa trong scope. Nếu query evidence yêu cầu, revise
  Plan trước implementation/migration; không thao tác dữ liệu thật.

## 8. Testing and verification strategy

Lệnh có sẵn hôm nay và prerequisites:

- **V0:** git status --short --branch; git log; git worktree list; git fetch origin
  main; git ls-remote origin refs/heads/main; git diff/check. Fetch chỉ ở Cook/
  publication preflight, Plan đã check remote read-only.
- **V1:** npm ci; build từng workspace tuần tự theo thứ tự common → http →
  auth-service → tenant-service bằng `npm run build --workspace <package>`; rồi
  `npm run typecheck --workspace @saas/tenant-service`. Root `npm run build` và
  `npm run typecheck` ở V6 chạy riêng, không background/concurrent services.
- **V2 (new files T1):** `node --test test/tenant-course-contract.test.js`.
- **V3 (new file T2):** `node --import tsx --test --test-concurrency=1 services/tenant-service/test/public-tenant-course.test.ts`.
- **V4 (new file T3–T5):** `node --import tsx --test --test-concurrency=1 services/tenant-service/test/public-tenant-course.integration.test.ts`.
- **V5 (new file T6):** `node --import tsx --test --test-concurrency=1 test/tenant-course.integration.ts`.
- **V6:** npm run build; npm run typecheck; npm test. Existing direct suites:
  npm run test:platform; npm run test:actor-delegation; `node --import tsx --test
  --test-concurrency=1 services/tenant-service/test/internal.integration.test.ts`.
  Sau T7, `npm run test:tenant-course` là script mới chạy V3 → V4 → V5 tuần tự,
  root npm test gọi nó. Không đặt new files ngoài test discovery rồi bỏ quên CI.
- **V7:** git diff --check; inspect whole diff including untracked; parse workflow
  YAML/extract Bash `-n`, evaluate actual scope script trên file diff; fixtures
  chứng minh unknown unrelated path vẫn bị reject. Sau 2A không có production
  gateway delta. Existing static checks: `node --test test/gateway-auth-config.test.js test/operations-config.test.js`.

Trong Test, root npm test bao gồm build/static/shared/platform/Auth/delegation +
suite mới sau T7; không cần lặp riêng mọi suite vừa pass trừ failure/new diff hoặc
cần evidence isolation. Không chạy Docker build song song. FE commands tồn tại
trong apps/web/package.json (typecheck/build/test/test:e2e), nhưng FE source không
đổi nên không yêu cầu FE suite cho backend-only PR 2A.

Schema helpers test-only phải assert exact DTO field sets, required/status/error
shape, ID/timestamp/pagination semantics theo contract; resolve mọi refs local và
common. Không triển khai validator framework; không dùng snapshot raw Mongo hoặc
TypeScript cast như bằng chứng runtime conformance. Fault doubles chỉ là fault
evidence, real Auth success/revocation phải qua V5.

V4 dùng real replica set, mounted public router và deterministic barriers ở test
harness/model/repository boundary, không thêm HTTP test hooks/env bypass vào code
production. Mutation test thay data thật và restore trong finally. V5 spawn Auth
rồi Tenant lần lượt, login thật, seed riêng hai databases và ít nhất hai tenants;
không giả danh identity bằng header. Fault server/proxy có thể chặn sau query để
thực hiện revoke thật trước final check. Setup/cleanup bảo vệ cả khi setup fail;
kill/wait chỉ owned child PIDs, database path dưới unique .test-data directory.

| Acceptance criterion | Check | Level |
| --- | --- | --- |
| AC1 contract đầy đủ | V2 parse/spec/refs/examples cho four GET/HEAD/OPTIONS/security/errors/405; V5 conformance | Contract / integration |
| AC2 projection/envelope | V3 corrupt DTO và exact shape; V4/V5 assert allowlist/no leakage/UTC/lowercase | Unit / integration |
| AC3 tenant scope | V4/V5 active/inactive/suspended/deleted tenants, active/revoked memberships, multitenant roles, empty actor | DB / real HTTP |
| AC4 course scope | V4 differential against canAccessCourse cho roles/status/assignment/enrollment; V5 cross-tenant/hidden/manager/draft matrix | DB / real HTTP |
| AC5 spoofing and revocation | V3 header/query/body rejection; V4 deterministic scope mutation/late deny; V5 real session/member/role/assignment/enrollment changes and in-flight check | Integration / controlled race |
| AC6 strict query and pagination | V3 invalid scalars/duplicate/operator/upperhex/bounds; V4 count/page/same-createdAt/regex/filter intersection/overshoot | Unit / DB |
| AC7 failure classification | V3 safe error mapper; V4 datastore/deadline failures; V5 Auth invalid/credential/network/malformed/timeout, no fake empty/logout | Unit / integration faults |
| AC8 HTTP compatibility | V3/V5 HEAD/CORS/OPTIONS/no-store/405/body/path isolation; V6 existing legacy/internal/Auth/dashboard checks; V7 diff | HTTP / regression |
| AC9 bounded resources and query | V4 snapshot/facet/limit/explain/budget/session cleanup, Mongo outage; V5 finite startup/owned cleanup + log scan | DB / integration |
| AC10 tests/CI and build order | V6 npm test demonstrably runs new suite; V7 scope positive/negative and workflow fail-fast; captured sequential builds | CI / commands |
| AC11 main/commits/no publication | V0 ancestry/fresh ref; git per-commit diff/scoped checkpoints; no unintended tracked/generated files | Git / review |
| AC12 handoff 2B/FE | README/api-map/ADR/evidence review, no gateway/FE delta, explicit PASS/PARTIAL/BLOCKED/FAIL mapping | Documentation / review |

Brainstorm AC1–AC8 map vào AC1–AC8 ở đây, AC12 xuyên hai PR map AC10–AC12.
Brainstorm AC9–AC11 (Kong HTTPS/OPA/runtime fixture) **deferred to PR 2B**, không
đánh PASS trong 2A. Không dùng direct HTTP suite làm chứng minh browser/gateway.

## 9. Risks and mitigations

| Risk | Mitigation / acceptance limit |
| --- | --- |
| Public router bắt nhầm dashboard hoặc errors/body parser trả legacy envelope | Full exact routes trước global middleware; regression target route ngoài phạm vi; local error handler |
| ACL query drift so với CourseService | Differential real DB tests across roles/status/actions; keep only course:read policy in new reads; no upload/chat inference |
| Stale rows/total/role sau revoke | Final Auth + fresh whole-query snapshot; không send initial or partially filtered result; deterministic races |
| Overclaim atomic revoke across services | Document final-check point; no global transaction; verify next request denial |
| Aggregate count/search đắt trên dữ liệu lớn | Server-side joins, limit/facet, finite maxTime/session timeout, no unbounded ID arrays; explain; performance SLA chưa hứa |
| Deadline chỉ ngừng chờ nhưng query vẫn chạy | Driver/session actual timeout + cleanup, no detached Promise.race; inspect query/fault evidence |
| Actor or DB details leak trong errors/DTO/logs | Explicit projections, fixed error messages/code whitelist, safe fieldErrors; no raw cookie/token/body/query logging |
| CI reject new files hoặc tests không chạy | Exact allowlist, npm test wiring assertion, no wildcard whole tenant-service allowance |
| Runtime fixture/OOM/leaked processes | Sequential builds/tests/start, one replica set per suite, cleanup protected during setup, unique dirs/PIDs |
| Main advances/PR #37 unrelated CI changes | Fresh fetch before Cook/publication; preserve work and refresh relevant findings; baseline rerun separately |
| Overbroad scope/dependency/schema change | Read-only input list; no auth/global error/OPA/index refactor; return to Plan for material changes |

Observability: no new telemetry service/metrics/cardinality. Evidence chỉ operation
name/status/error category/duration/counts cần thiết, không raw names, queries,
cookies, credentials, Auth profile hay response bodies chứa secrets. Tài liệu
nêu cách xem logs sanitized hiện có; không log payload lỗi để debug CI.

## 10. Acceptance criteria

- [x] AC1: Four GET/HEAD/OPTIONS operations, DTO/query/errors/security/cache and examples/refs được mô tả và khớp direct HTTP; unsupported direct method 405 rõ.
- [x] AC2: Success/failure mới dùng shared envelope và explicit DTO allowlists; ID/timestamp đúng; không raw metadata, người khác, counts/quyền giả.
- [x] AC3: Tenant list/detail chỉ active tenant/current membership, đúng role từng tenant; account chưa membership nhận empty 200.
- [x] AC4: Course reads đúng policy owner/admin/lecturer/student, role/status/filter intersection; platform role không bypass; không cross-tenant/course leak.
- [x] AC5: Header/query/body không cấp identity/scope; committed revocation có hiệu lực request kế tiếp; controlled in-flight changes không trả initial stale data/total.
- [x] AC6: Query strict và ID validation đúng; page/count/order/search/empty/bounds deterministic; không normalize filter trái yêu cầu.
- [x] AC7: SESSION_INVALID 401 khác Auth/DB 503; scoped deny/missing 404 chung; safe 500; dependency failure không fake empty/partial/logout.
- [x] AC8: HEAD/CORS/preflight/no-store/body/method behavior đúng và router không chặn dashboard; legacy/internal/Auth semantics giữ bằng regression.
- [x] AC9: Query và snapshot/final check bounded, no unbounded IDs/N+1 permission scans ngoài giới hạn, no writes/session/query/process leak; cleanup chỉ tài nguyên fixture.
- [x] AC10: Suite mới được chạy bởi npm test/CI với exact scope/default rejection; Node build/typecheck/relevant regressions chạy tuần tự, failures phân loại đúng.
- [x] AC11: Cook bắt đầu từ fresh main an toàn; checkpoint commit nhỏ/scope rõ, bảo toàn user work; không push/PR/merge/deploy ngoài yêu cầu riêng.
- [x] AC12: ADR/README/api-map/handoff phân biệt direct API readiness với gateway/FE pending, Test/Review có evidence và gate 2B rõ.

## 11. Rollback or recovery

- Pre-release: unregister public router mới để đóng reads; legacy middleware/routes
  và databases không bị sửa. Không cần data rollback vì không migration/write.
- Revert đúng task commits theo thứ tự ngược khi được yêu cầu; không reset branch
  shared hoặc rewrite pushed history. Remove script/wiring cùng endpoint nếu
  rollback để không còn broken discovery. Preserve reports/approved decision history.
- Fixture failure: stop exact child PIDs, end sessions/close cursors/connections,
  stop owned Mongo only và remove exact generated path sau canonical path check;
  không global kill/prune, không đụng real DB/network/volume.
- Deadline/ACL failure: return sanitized non-2xx; không serve cached initial
  result, không retry write, không disable Auth/ACL để phục hồi.
- Main conflict/dependency/index concern: giữ changes, ghi blocker/finding rồi
  update Plan phù hợp; không tự nới privacy/role/error policy.
- 2B rollback là chuyện riêng sau này; 2A không thay gateway/OPA/FE để cần rollback
  các phần đó. No production operation được duyệt bởi Plan này.

## 12. Completion checklist

- [x] User approve Plan, Status APPROVED với ngày/approver và handoff updated.
- [x] Fresh-main preflight, user work preserved, no dependency/lockfile surprise.
- [x] T0–T8 done; meaningful checkpoint commits, Cook evidence linked below.
- [x] Contract/examples/ADR và exact allowed implementation files khớp scope.
- [x] AC1–AC12 được `$test` map pass/fail/blocked với actual commands/evidence.
- [ ] `$review` decision recorded, unresolved defects không bị bỏ qua.
- [x] README/api-map/handoff/Cook/Test evidence chính xác; 2B/FE pending rõ ràng.
- [x] No secrets/generated fixture/user files staged; no schema/index/migration drift.
- [x] No gateway/OPA/FE source edits, automatic push/PR/merge/deployment.

Plan-stage verification: manifests/routes/policy/deadline patterns/CI/file paths
đã đọc; current git/remote matched; chưa chạy implementation checks, install/build,
tests hay services. Allowed writes của pha này chỉ bản Plan và handoff.

Cook completion — 2026-12-11: T0–T8 đã triển khai và kiểm tra theo Plan;
[`Cook report`](../../reports/2026-12-11/2026-12-11-public-tenant-course-contract-cook.md)
ghi kết quả thực tế và mapping AC1–AC12. Final root `npm test`: 123 pass, 0 fail,
0 skip; build tuần tự, typecheck và scoped regressions pass. Acceptance checkboxes
trong section 10 cùng Test/Review checklist ở trên để pha tương ứng xác nhận,
không tự coi Cook là formal Test/Review sign-off. Gateway/FE activation thuộc 2B
và các PR sau; chưa push/tạo PR 2A.

Test verification — 2026-12-11:
[`Test report`](../../reports/2026-12-11/2026-12-11-public-tenant-course-contract-test.md)
map AC1–AC12 PASS trong scope 2A. Final test commit `a2881fb` chỉ thêm ba acceptance
tests, production source không đổi; final root `npm test` PASS 126/126, fail/skip 0,
public suite 28/28, typecheck và targeted regressions pass. OPA CLI không có;
full Java/Python operations/FE/Kong/remote CI chưa chạy, không suy PASS. Deadline
cleanup/performance/cross-service atomicity có limits rõ trong report. `$review`
vẫn pending, 2B/gateway/FE live activation chưa được xác minh bởi Test này.

Cook Review follow-up — 2026-12-11: user yêu cầu sửa R1/R2 từ Review
REQUEST CHANGES. `8286740` sửa conditional GET/HEAD response; `61be2ec` sửa BSON-safe
literal NUL search. Không đổi design/scope. Final implementation checks:
`npm test` PASS 129/129, root typecheck PASS, internal 5/5 và targeted operations
4/4 PASS. Xem [fix evidence](../../reports/2026-12-11/2026-12-11-public-tenant-course-contract-review-fixes-cook.md).
Đây là Cook checkpoint; Test/Review cần reassess fixed HEAD. Các results/checkboxes
trước vẫn là record tại thời điểm chạy; không dùng chúng để ghi Review APPROVE.
S1 Low suggestion và PR 2B/gateway gate giữ riêng.

Test follow-up — 2026-12-11: verified fixed HEAD `d2f1c58`; root `npm test`
PASS 129/129 (fail/skip 0), root typecheck PASS, Tenant internal 5/5 và targeted Node
operations 4/4 PASS. R1/R2 regressions và AC1–AC12 PASS trong scope 2A; xem
[current Test evidence](../../reports/2026-12-11/2026-12-11-public-tenant-course-contract-review-fixes-test.md).
Không sửa implementation/test trong pha này. Review reassessment vẫn pending,
S1 optional timing-test suggestion và gateway/FE/remote CI limits giữ nguyên;
Test PASS không tự thay thế quyết định Review trước.
