# BRAINSTORM — BT3-23001898-VT001

**Sinh viên:** Đoàn Đình Linh (23001898) · **Team:** SE2026-T01 · **Project:** AI-01 · **Variant:** VT-001  
**Branch:** `Linhbtvn` · **Baseline:** `6619a1d444a39ca8099f2b99e54a6ea37339192a`  
**Trạng thái:** `BRAINSTORM_READY_FOR_OWNER_APPROVAL` — đề xuất kỹ thuật chờ chủ sở hữu P02 xác nhận phạm vi trước khi lập plan; chưa có test hay code BT3 được thực hiện.

## 1. Git state và baseline

- **Verified:** HEAD, `Linh` và `Linhbtvn` đều tại baseline `6619a1d444a39ca8099f2b99e54a6ea37339192a`. Branch hiện tại là `Linhbtvn` (`git status --short --branch`, `git rev-parse HEAD`, `git rev-parse Linh`). Không fetch/reset/checkout/rebase/commit/push/merge.
- **Verified:** Worktree có thay đổi sẵn: tracked edits ở `docs/documents/assignments/02-platform-saas-Duy-Tam.md`, `infrastructure/gateway/README.md`, `infrastructure/gateway/kong/plugins/opa-authorizer/handler.lua`, `infrastructure/gateway/opa/policies/authz_test.rego`; untracked worktree/test results/reports/handoffs/plans/prompts/gateway tests/output và `docs/architecture/document.pdf`. Không file nào trong các thay đổi này được sửa trong BRAINSTORM.
- **Verified:** Nhiều worktree tồn tại; có các worktree `ai/p02-tenant-r0`, `integrate/p02-*`, `ai/linh/p01-auth-cook`, `ai/p04-chat-r0-from-Linh`, `ai/p05-frontend-r3`, và các worktree tích hợp khác. Branch/task ownership đang song song, nên tránh tích hợp/chỉnh file P01–P10 ngoài phạm vi được chủ sở hữu xác nhận. `git worktree list`.
- **Verified:** `docs/documents/assignments/02-platform-saas-Duy-Tam.md` gán `services/tenant-service/`, course, enrollment, role/permission và test cho Người 2/P02; assignment P03 của Linh gán Document, retrieval và authorization integration. Phương án A dưới đây sửa P02-owned service/test, dù chỉ trên branch cá nhân; cần P02 owner review trước khi Cook.
- **Unknown:** Remote branch freshness; không fetch. Không phát hiện rebase/historical rewrite trong lần kiểm tra này; nhiều integration worktrees là rủi ro xung đột nếu merge sau này, không phải bằng chứng nhánh hiện tại sai.

## 2. Evidence từ SCOUT và repository

- Scout bắt buộc: [2026-11-08-bt3-vt001-scout.md](2026-11-08-bt3-vt001-scout.md). Project workflow yêu cầu một stage mỗi lần và user approval trước PLAN/COOK: `docs/workflow/README.md` (workflow/gates) và `.agents/skills/brainstorm/SKILL.md`.
- **A — unenroll:** `CourseService.unenrollStudent()` trong `services/tenant-service/services/course.service.ts:312-332` chạy trong `withTenant(tenantId, actorId, [tenant_owner, tenant_admin], ...)`, cập nhật đúng `{ tenantId, courseId, userId, status: active }` thành `dropped`, và báo lỗi khi không có enrollment active. Route `services/tenant-service/routes/admin/course.route.ts:87-93` yêu cầu `resolveTenant` rồi `checkPermission("course-enroll-student")`. Controller lấy `tenantId` từ resolved tenant/URL và `userId` từ path (`controllers/admin/course.controller.ts:192-209`).
- Enrollment model `services/tenant-service/models/course-enrollment.model.ts:5-12,16-55` có trạng thái `active | dropped | completed`, timestamps và unique `{ courseId, userId }`; **không có** dropped actor/time, undo receipt, provenance hay recovery window. `CourseService.enrollStudent()` có thể đổi enrollment hiện tại về active và đặt lại `enrolledAt`, `completedAt` (`course.service.ts:273-309`); do đó `dropped → active` đơn thuần có thể đảo nhầm một hành động cũ hoặc ghi danh mới.
- `withTenant()` (`services/tenant-service/helpers/tenant.helper.ts:8-37`) validate tenant/actor ObjectId, mở transaction, tăng tenant revision, xác nhận tenant đang active và membership hiện hành, kiểm tra role allowlist, chạy nghiệp vụ rồi audit. Route middleware cũng xác nhận session và tenant role (`routes/admin/index.route.ts:8-12`, `middlewares/tenant/tenant.middleware.ts:9-27`, `middlewares/admin/auth.middleware.ts:18-57`). Cần giữ kiểm tra ở cả API và business boundary.
- IDs trên course route: `validateParams()` chỉ chấp nhận đúng 24 ký tự hex cho `tenantId`, `courseId`, `userId` (`services/tenant-service/helpers/validation.helper.ts:17-28`). Đây là BVA thật hiện có; empty/missing segment thường không match route/được reject trước controller, 23/25 ký tự và 24 non-hex trả 400. Không có max/min ID nào khác trong API A.
- Tenant integration test hiện có khởi động `MongoMemoryReplSet` (MongoDB 7.0.24, một node) và HTTP server thật trên loopback (`services/tenant-service/test/internal.integration.test.ts:1-18,63-68,89-131,134-187`); fixture hiện có hai tenant, owner/admin/student, course và enrollments (`:154-175`). Test file này **không được khai báo** bởi `services/tenant-service/package.json` (chưa có script `test`); root có `tsx` và `mongodb-memory-server`, nên có thể gọi rõ bằng lệnh `npx tsx --test services/tenant-service/test/internal.integration.test.ts` nếu runtime/cache cho phép. Đây là đề xuất lệnh, chưa chạy.
- **B — document:** `contracts/openapi/document.v1.yaml:62-96` mô tả GET/DELETE; DELETE cần quản lý tài liệu, trả 202, không cho search thấy tài liệu sau DELETING và lặp delete khi đang xóa không tạo task mới. `documentId` schema hiện có `minLength: 1`, không có max; idempotency key upload mới có `1..128` (`:145-160`). `services/document-service/README.md:42` nói rõ hiện chỉ upload, get/delete/retrieval chưa triển khai. Java code hiện có upload/controller, persistence PostgreSQL, storage S3 và queue Redis; không có delete/undo endpoint. Thêm delete rồi undo đòi hỏi contract, lifecycle/retention, storage/index cleanup, authorization, worker coordination và có thể schema migration; không phải patch nhỏ.
- **C — course delete:** `CourseService.deleteCourse()` (`services/tenant-service/services/course.service.ts:205-224`) đánh dấu course `deleted: true`, đổi *mọi* enrollment của course sang `dropped`, rồi `LecturerAssignment.deleteMany()` trong transaction. Chỉ bật lại `deleted` sẽ không phục hồi trạng thái enrollment ban đầu hay assignment đã xóa; nếu một số enrollment vốn dropped/completed, không thể phân biệt sau update. Không đủ history để undo đầy đủ.
- Test hiện có cho tenant boundary, enrollment và quyền tập trung ở `services/tenant-service/test/internal.integration.test.ts:278-317`; hiện chưa có test riêng cho public/admin `unenroll` route hay undo.

## 3. Problem statement

> **Change request VT-001:** “Thêm Undo cho một thao tác có nguy cơ mất dữ liệu.”

Khi quản trị viên tenant hủy ghi danh một sinh viên, lỗi thao tác làm sinh viên mất quyền vào course. Hệ thống hiện giữ enrollment với trạng thái `dropped`, nhưng không ghi nhận thao tác cụ thể nào có thể khôi phục; chuyển mọi enrollment `dropped` trở lại `active` sẽ có thể khôi phục nhầm hành động cũ hoặc trạng thái thay đổi sau đó. Cần cơ chế undo giới hạn theo đúng thao tác, đúng tenant/course/student, đúng actor/quyền và chỉ dùng một lần.

Đây là **đề xuất** chọn A, không phải yêu cầu đã được chủ sở hữu P02/product phê duyệt. “Mất dữ liệu” ở A được hiểu là mất trạng thái ghi danh/quyền học đang hoạt động; enrollment record không bị xóa vật lý.

## 4. Mục tiêu, non-goals và yêu cầu

### Confirmed — brief VT-001

- Có Undo cho một hành động có nguy cơ mất dữ liệu.
- Trọng tâm là dữ liệu rỗng/biên vượt validation; dùng Boundary Value Analysis.
- Có deliberate mutation bỏ authorization ở một đường đi và test phải phát hiện; mutation chỉ ở nhánh/commit tạm, không ở kết quả cuối.
- Kiểm tra 80 tác vụ đồng thời; mục tiêu p95 ≤ 2.5 giây.
- AI patch nhỏ nhất; không đổi framework/thêm dependency nếu chưa chứng minh cần.
- Giữ workflow Spec → Test → AI-assisted Change → Verify → Review; phải có RED → GREEN, mutation, performance evidence, traceability, reflection ở các stage sau.

### Proposed — cần owner approval

- Ưu tiên A, vì thao tác đã tồn tại, trạng thái `dropped` được giữ lại và test harness Mongo replica set cùng API HTTP có sẵn.
- Thao tác unenroll phát hành **receipt ngẫu nhiên dùng một lần**, gắn tenant/course/student và thao tác cụ thể; chỉ hash receipt lưu trong enrollment. Phản hồi trả receipt một lần và hạn dùng.
- Undo yêu cầu receipt hợp lệ, chưa hết hạn, enrollment vẫn `dropped` từ đúng thao tác, course/tenant vẫn tồn tại và active, người gọi đang là manager tenant có quyền. Khuyến nghị ràng buộc actor tạo hành động; nếu product muốn manager khác undo thì cần quyết định tường minh.
- Hạn undo đề xuất 10 phút để tạo nghĩa “vừa thực hiện”; giá trị này là lựa chọn sản phẩm, không có trong code/contract hiện tại. Định nghĩa receipt hết hạn khi `now >= expiresAt` để biên thời gian không mơ hồ.
- Undo chỉ đổi status bằng conditional atomic update và tiêu thụ receipt trong cùng Mongo transaction; không reset `enrolledAt`/`completedAt` ngoài contract đã thống nhất, không ghi lại bằng chứng đăng ký học mới.
- Không thêm dependency; dùng crypto API/UUID có sẵn của Node và Joi/Mongoose sẵn có nếu implementation chọn receipt.

### Assumptions / unknowns

- P02 owner sẽ chấp thuận cho nhánh cá nhân thay đổi code Tenant; nếu không, không được sửa P02-owned code và phải quay lại chọn phạm vi P03 hoặc fallback harness, nhưng harness không tạo chức năng Undo.
- Chưa có public OpenAPI contract cho route admin Tenant enrollment; route path/API response là hiện trạng riêng của Express service. Chưa rõ UI hoặc client nào gọi unenroll nên cần tránh phá response hiện hành.
- Chưa có quyết định nghiệp vụ về thời hạn, cùng actor hay mọi manager, trạng thái `completed`, và hệ quả enrollment học vụ của restore.
- `mongodb-memory-server` download/runtime và test file chưa có script package; khả năng chạy trong môi trường này chưa được xác nhận.

### Non-functional constraints

1. **Authorization/isolation:** Mọi unenroll/undo đều ràng buộc tenant, course, student; chỉ actor có membership active và role được phép; không tin tenant/user ID do client tự khai ngoài route identity đã xác thực. Undo không tạo thêm quyền cho user đã bị revoke/inactive.
2. **Atomicity/concurrency:** Receipt dùng một lần; hai request undo cạnh tranh không thể cùng thành công hoặc khôi phục sai enrollment; trạng thái cuối phải nhất quán cùng transaction.
3. **Performance target:** 80 operations độc lập đồng thời, tất cả kết quả đúng, p95 ≤ 2500 ms trên môi trường harness được ghi rõ. Kết quả MongoDB memory/local không được diễn giải thành production SLO.
4. **Compatibility/scope:** Không thêm framework/dependency; giữ Node/TypeScript/Mongoose và response hiện có, trừ response receipt được chủ API duyệt.

### Invariant/contract quan trọng nhất

**Invariant:** Một receipt chỉ có thể khôi phục duy nhất enrollment `dropped` do đúng thao tác unenroll đã phát hành receipt đó, trong đúng tenant/course/student và trước hạn; thao tác tiêu thụ receipt và chuyển trạng thái phải nguyên tử. Token sai, rỗng, hết hạn, dùng lại, gắn sai tài nguyên, hoặc request không đủ quyền không được làm thay đổi dữ liệu.

## 5. So sánh phương án

| Tiêu chí | A — Undo unenroll | B — Undo xóa tài liệu | C — Undo xóa course |
|---|---|---|---|
| **Code hiện có** | Unenroll + enroll + route + schema đã có (`course.service.ts:273-332`, `course.route.ts:77-93`). | Delete chỉ có contract, README xác nhận upload only (`document.v1.yaml:62-96`, Document README:42). | Soft delete hiện có (`course.service.ts:205-224`). |
| **Rủi ro mất dữ liệu** | Trạng thái dropped còn lại; rủi ro chính là khôi phục nhầm/stale hoặc actor không hợp lệ. | Có thể mất metadata, file S3, chunks/index, queue state; lifecycle chưa code. | Cao hơn: assignment bị xóa, mọi enrollment đổi dropped, trạng thái trước đó không còn phân biệt. |
| **Khả năng undo đầy đủ** | Khả thi nếu bổ sung receipt/provenance + atomic consume; không đủ nếu chỉ `dropped → active`. | Chưa thể biết trạng thái khi delete tiến đến physical cleanup; cần thiết kế workflow/tombstone/retention trước. | Không đầy đủ với dữ liệu hiện tại; cần snapshot/audit/soft-delete assignments và enrollment prior states. |
| **Authorization** | Route: verified identity + tenant membership + manager permission; service `withTenant` lặp xác minh role. Có thể test cả hai tầng. | Document interceptor hiện chỉ áp dụng POST upload (`UploadCourseAuthorizationConfiguration.java:29`, interceptor:37-44); DELETE chưa được bảo vệ/triển khai. | Route và `withTenant` có quyền manager như A; cần giữ cả hai. |
| **BVA** | Bằng chứng cụ thể: URL IDs phải 24 hex; receipt UUID đề xuất 36 ký tự; time window đề xuất 10 phút với sát biên ±1 ms. | Chỉ documentId `minLength 1`, không max; contract không mô tả token/time window Undo. | ID 24 hex; receipt/time-window vẫn cần thêm contract; BVA không sửa được thiếu history. |
| **Mutation khả thi** | Bỏ kiểm tra allowlist manager trong service branch của undo; gọi service trực tiếp bằng student phải bị 403. API tests vẫn test route check. | Mutation bỏ DELETE auth hiện tại có thể sống vì chưa có route/controller thật; harness không chứng minh production path. | Bỏ service role check trong restore có thể test, nhưng correctness data-restoration còn thiếu.
| **Test-first RED → GREEN** | Có HTTP+MongoMemoryReplSet integration test hiện hữu; gọi file explicit. Phải thêm test suite/runner command vì package chưa khai báo test script. | Không có delete API để viết test endpoint fail đúng behavior; cần xây endpoint/contract và test nhiều module trước. | Có test DB transaction hiện hữu; nhưng test undo đủ cần snapshot side-effects mới.
| **80 concurrent operations** | Có thể tạo 80 student/enrollment fixtures riêng và gọi API undo cùng tenant; tenant revision transaction có khả năng serialize/contention. | Chưa có endpoint; distributed S3/Redis/DB workload không thể đo bằng đơn giản mock. | Cùng tenant transaction + batch side effects; 80 realistic workloads tốn fixture hơn và cạnh tranh chính sách P02.
| **Patch tối thiểu** | Trung bình: service/controller/route/model + integration tests; response contract change cần chốt. Không thêm framework. | Lớn, vượt một patch nhỏ vì delete chưa tồn tại và cần worker/storage/index orchestration. | Trung bình/lớn: lưu snapshot và khôi phục assignment/enrollment đúng trạng thái trước đó.
| **Xung đột công việc nhóm** | **Cao:** Tenant/course/enrollment thuộc P02; có nhiều worktree `ai/p02-*`/`integrate/p02-*`. Cần P02 owner duyệt và review. | **Trung bình/cao:** Document Service thuộc P03 của Linh, nhưng mở rộng delete vượt phạm vi upload hiện tại và cần phối hợp P02/Chat. | **Cao:** cùng P02 service, và rộng side-effects. |

## 6. Lựa chọn đề xuất

### Ưu tiên: A — undo hủy ghi danh, có điều kiện

A là phương án duy nhất hiện có thao tác destructive tương đối nhỏ, record còn tồn tại và test integration bao phủ service + HTTP + Mongo replica set. Nó có thể mang ý nghĩa Undo thật nếu bổ sung operation receipt và kiểm tra trạng thái/tenant/quyền một cách nguyên tử; không chấp nhận bản sửa chỉ bật lại trạng thái dropped.

**Gate bắt buộc trước PLAN/COOK:** P02 owner xác nhận quyền sửa phạm vi Tenant trong nhánh cá nhân; API owner chấp thuận response receipt và TTL 10 phút; product chốt ai được undo và trạng thái nào được phục hồi. Nếu các quyết định này chưa có, không lập implementation plan như thể chúng đã được duyệt.

### Dự phòng: B — characterization/test harness tại Document boundary, không tuyên bố đã giao Undo

Nếu P02-owned files không được chạm, B chỉ dùng được theo fallback assignment: executable characterization/harness cho validation/auth boundary hiện có và ghi rõ delete/undo chưa triển khai. Đây **không** thỏa yêu cầu functional Undo, không được mô tả thành feature hoàn thành. Chỉ nên chọn khi giảng viên/owner chấp thuận fallback; không tự xây cả delete pipeline chỉ để tạo đường cho undo.

C không được đề xuất làm fallback: side-effects đang xóa lecturer assignments và làm phẳng enrollment state nên không thể phục hồi đầy đủ từ dữ liệu hiện tại.

## 7. Specification sơ bộ (chưa được duyệt)

### Problem statement

Một tenant manager có thể hủy nhầm ghi danh sinh viên. Hệ thống phải cho phép hoàn tác đúng lần hủy vừa thực hiện, không phục hồi trạng thái cũ/đã đổi khác và không cho request thiếu quyền hoặc dữ liệu rỗng/biên vượt validation thay đổi enrollment.

### Acceptance criteria đề xuất

1. Khi manager hợp lệ hủy một enrollment `active`, response cấp một undo receipt không rỗng và một thời hạn rõ ràng; enrollment chuyển `active → dropped`.
2. Trước thời hạn, manager có quyền gửi receipt đúng cho đúng tenant/course/student và enrollment vẫn là kết quả của thao tác đó; undo thành công một lần và khôi phục trạng thái theo contract đã duyệt.
3. Receipt missing/null/blank/sai định dạng/sai resource/hết hạn/đã dùng hoặc enrollment đã thay đổi bị từ chối; enrollment không bị thay đổi bởi request bị từ chối.
4. Request không xác thực, actor không phải active tenant member, role không đủ, hoặc course/tenant mismatch bị từ chối ở API và service boundary; không có mutation dữ liệu.
5. Trong race hai undo cùng receipt, nhiều nhất một request thành công; trạng thái và receipt consumption nhất quán sau commit.

### Decisions chưa được giả định là đã chốt

- TTL 10 phút; ở chính xác `expiresAt` receipt đã hết hạn (`now >= expiresAt`).
- Receipt là UUID v4 36 ký tự; giới hạn exact theo format, không nới chỉ vì length đúng.
- Actor tạo thao tác là actor duy nhất được dùng receipt; actor vẫn phải là tenant manager đang active tại thời điểm undo.
- Undo chỉ hợp lệ cho enrollment trước đó active và hiện dropped; không khôi phục completed, dropped lâu năm, hoặc record được re-enroll/đổi sau thao tác.
- Undo không đổi `enrolledAt` trừ khi nghiệp vụ xác định lại semantics; cần giữ timestamp gốc khi active trước unenroll hoặc snapshot đúng dữ liệu cần restore.

## 8. Risk-based test strategy — đề xuất cho PLAN

### Phân tầng

- **Unit:** cần cho predicate/receipt validation/expiry rule (missing, malformed, wrong binding, exact expiry) nếu tách helper thuần; kiểm tra branch boundary với fake fixed `now`. Không dùng sleep để test thời gian.
- **Integration/API:** bắt buộc. Reuse `internal.integration.test.ts` pattern: `MongoMemoryReplSet`, HTTP loopback server, verified test identity, real route middleware, real transaction/model writes. Kiểm tra trạng thái DB sau từng response, không chỉ status code.
- **E2E:** chưa cần cho vertical slice backend vì `apps/web/` không có source/UI undo và endpoint chưa được frontend contract gọi. E2E cả auth service/gateway/browser chỉ cần sau khi product path được tích hợp; chạy nhiều service ở đây không chứng minh tốt hơn các API boundary test cho invariant này.
- **Failure-path:** test lỗi transaction/write trong boundary service và xác nhận receipt/enrollment không bị commit một phần. Hiện chưa có repository abstraction/fault injection; PLAN cần chọn seam kiểm thử không làm suy yếu production. Không giả vờ Mongo outage thật nếu chưa có harness đáng tin.

### BVA cho phương án A

1. `tenantId`, `courseId`, `userId`: validator hiện tại yêu cầu chính xác **24 hex chars**. Test 23 (dưới), 24 hợp lệ (tại/giá trị hợp lệ), 25 (trên), 24 non-hex; test empty/missing path segment và whitespace separately. Các biên này bắt nguồn trực tiếp từ regex `^[a-fA-F0-9]{24}$` (`validation.helper.ts:17-28`), không phải giả định.
2. `undoToken` chưa tồn tại; nếu owner chấp nhận UUID v4, test 35 chars, 36 đúng định dạng, 37 chars và 36 chars với malformed hyphen/hex. Bổ sung `missing`, explicit `null`, `""`, whitespace-only và unknown JSON fields nếu request body được chọn; không áp dụng test này trước khi API shape được duyệt.
3. TTL 10 min là proposed: ở `expiresAt−1 ms` thành công, tại `expiresAt` bị từ chối, `expiresAt+1 ms` bị từ chối. Fixed clock, không wall-clock sleep; policy `now < expiresAt` quyết định biên.
4. ID length/UUID length là biên thấp=cao do schema exact-length; các sentinel 23/25 và 35/37 xác nhận sai sót off-by-one. `null`, omitted, empty, whitespace là các dạng khác nhau, không gộp vào “empty”.

### Test cases dự kiến (15)

| ID | Risk/criterion | Level | Preconditions / input | Expected result | Priority |
|---|---|---|---|---|---|
| T01 | AC1 normal transition | Integration/API | Owner active; valid enrollment active; valid request | Unenroll succeeds; dropped and one receipt response | P1 |
| T02 | AC2 valid undo | Integration/API | Fresh T01 receipt, same resource/actor, before expiry | One success; state restored to prior active semantics; receipt consumed | P1 |
| T03 | BVA IDs below boundary | API | tenant/course/user path ID length 23 | 400; no DB writes | P1 |
| T04 | BVA IDs at and above boundary | API | valid 24-hex IDs; separately 25-char ID | Valid-shaped identifier reaches resource logic; overlong returns 400 | P1 |
| T05 | BVA malformed fixed-length ID | API | 24 chars with non-hex | 400; no lookup/mutation | P1 |
| T06 | Empty/missing/whitespace receipt | API | body missing token, null, empty string, spaces | Validation failure; no enrollment change | P1 |
| T07 | Receipt length/format BVA | Unit + API | 35, valid 36 UUID, malformed 36, 37 chars | Only valid UUID accepted (for correct active operation) | P1 |
| T08 | TTL just before boundary | Unit + API | fixed clock `expiresAt−1 ms` | Undo allowed once | P1 |
| T09 | TTL exact and after boundary | Unit + API | fixed clock exactly at and `+1 ms` | Both expired; no state change | P1 |
| T10 | Negative: no identity/invalid session | API | Missing cookie or invalid identity | 401; service/DB not mutated | P1 |
| T11 | Negative: insufficient role | API + direct service unit | Active student/lecturer attempts undo | 403; integration route and service boundary both deny | P1 |
| T12 | Cross-tenant binding | API | valid manager in tenant A supplies tenant B/course or receipt from B | 403/404 per current contract; no cross-tenant mutation | P1 |
| T13 | Stale receipt after change | Integration/API | re-enroll or otherwise change enrollment, then use old receipt | Conflict/not found; must not undo newer enrollment event | P1 |
| T14 | Failure path/atomicity | Integration (fault seam TBD) | Force DB update/transaction failure during undo | Error response; neither status nor receipt consumed partially | P1 |
| T15 | Concurrency/idempotency | Integration/API | Two requests concurrently use same receipt | At most one success; one final consistent active state; receipt unusable afterward | P1 |
| T16 | 80-operation load and state | Performance integration | 80 independent pre-seeded student/enrollment/receipt records, one manager and tenant | All expected responses; record per-call latency; p95 ≤ 2500 ms target | P1 |

Failure-path test T14 requires plan to select a deterministic test seam: inject a store/service boundary or test Mongo failpoint if supported by the existing memory server. Do not use arbitrary sleeps or claim a failure test from malformed input alone.

## 9. Mutation experiment design (chưa thực hiện)

- **Authorization layers:** admin router has `verifyOrigin → verifyToken → verifyCsrf` (`routes/admin/index.route.ts:8-12`); route then `resolveTenant` + `checkPermission("course-enroll-student")` (`course.route.ts:87-93`); service must revalidate current tenant/member/manager role through `withTenant()` (`tenant.helper.ts:8-37`). These checks defend different boundaries.
- **Mutation point:** in the *temporary mutation copy/commit*, remove the manager-role allowlist for the undo service operation (equivalent to passing no permitted roles to `withTenant` for that operation), while retaining the approved test suite. Do not mutate production files in this BRAINSTORM. Directly call service boundary with a valid active `student` identity so the HTTP route middleware cannot mask the missing service authorization.
- **Killer test:** T11 direct service-level test expects rejection/403 and verifies `CourseEnrollment` unchanged. With service authorization bypassed, the student call would perform the transition and this assertion must fail. Separately, API T11 tests route authorization. A mutation that removes *only* the route `checkPermission` may survive because `withTenant` is defense in depth; do not claim that route-only mutation was killed if result stays 403. The experiment must report the exact mutation and which layer caught it.
- **Residual risk:** role test with student detects service role omission; add lecturer and cross-tenant fixtures because any-membership or wrong-tenant bugs are distinct. Preserve no mutation in final submission branch.

## 10. Performance experiment design (chưa chạy)

- Reuse the local integration harness and existing `mongodb-memory-server`; call the actual Express undo API, not a pure helper. This measures Node + local HTTP + Mongoose + one-node in-memory replica-set transaction path.
- Preseed **80 distinct** students/enrollment records/undo receipts under the same tenant/course and authorize one manager. Make no request share a receipt or student row. Run a separate warm-up against another record before timing; reset fixtures outside the measured window.
- Launch the 80 fetches concurrently with `Promise.all`; measure each end-to-end call with monotonic `performance.now()`, including response body read. Record all 80 statuses and verify final DB state/receipt consumption for all records.
- Sort latencies ascending; nearest-rank p95 is item `ceil(0.95 × 80) = 76` (one-based, zero-based index 75). Report the full sample count, median, p95, max, failures, runtime/OS, Node/Mongo versions, and whether warmup/fixture time is excluded. p95 criterion only passes if every expected response/state is correct and the measured p95 ≤ 2500 ms.
- 80 requests all increment the same tenant `revision` inside transaction (`withTenant`); expect write contention/retries and potentially fail p95. This is part of the workload, not a flaky artifact to hide. Use independent enrollment records but same tenant because it is the real tenant isolation path.
- **Limit:** MongoMemoryReplSet is local/single-node in-memory Mongo, not production Mongo, network, browser, authentication service or realistic deployment. Passing is a harness result only; it does not prove production SLO or 80 human users.

## 11. AI-assisted PLAN preparation (không phải implementation plan)

- **Smallest candidate scope if approved:** model fields for operation-specific undo receipt/provenance, one service method to issue/consume receipt with transaction, one controller/route, DTO validation for request token, focused tests in existing tenant integration test, README test command if required. No new package/framework. Need first inspect and approve API compatibility, TTL, actor binding, and P02 ownership.
- **Likely files:** `services/tenant-service/services/course.service.ts`; `services/tenant-service/controllers/admin/course.controller.ts`; `services/tenant-service/routes/admin/course.route.ts`; `services/tenant-service/models/course-enrollment.model.ts`; `services/tenant-service/validates/admin/course.validate.ts`; `services/tenant-service/test/internal.integration.test.ts`; optional `services/tenant-service/README.md` for repeatable command. This is candidate scope only.
- **Do not modify:** `services/auth-service/` (P01), gateway/Kong/OPA and shared assignments with existing edits (P06/P02), Document Service/contract (P03) unless fallback/alternative is separately approved, unrelated branch worktrees, `main` or `Linh`.
- **Existing dependencies:** Express, Joi, Mongoose, Node `crypto`, Node test runner/tsx, `mongodb-memory-server`; no dependency justified currently. `tenant-service/package.json` lacks test script, so later plan must define an explicit reproducible command or safely add a script after verifying root workflows.
- **Verification sequence for later stages:** add test first and capture RED for missing operation; implement minimum patch; run focused unit/API integration and build/typecheck; run final tests; perform temporary authorization mutation and test kill; run 80-op harness; inspect diff and ensure mutation removed; independent Review; traceability and artifacts. This is only an outline, not a PLAN.
- **Rollback:** revert only BT3-owned diff on `Linhbtvn` after checking `git diff`/untracked ownership; do not reset/clean shared worktree. If schema fields are introduced, application rollback must be backward compatible (nullable fields); no real DB migration or data mutation without authorization.

### Hai điểm AI plan cần review bằng repository evidence ở PLAN

1. If AI proposes “undo = set `status: active` for any dropped enrollment,” reject/correct it: model has no action provenance and `enrollStudent()` itself reactivates dropped records and resets timestamps (`course.service.ts:273-309`, `course-enrollment.model.ts:5-12`). Require operation-specific receipt + conditional atomic transition.
2. If AI proposes “route `checkPermission` alone is enough” or removes service reauthorization to reduce file count, reject/correct it: current service performs its own tenant/member/role checks via `withTenant()` (`tenant.helper.ts:8-37`) and route separately validates tenant role (`course.route.ts:87-93`). Test the direct service boundary and HTTP boundary.
3. If AI claims a passing local 80-request MongoMemory run proves production p95, limit the claim: fixture is a one-node in-memory replica set and one shared tenant revision serializes writes (`internal.integration.test.ts:134-152`, `tenant.helper.ts:19-37`).

## 12. Deliverables for later stages (not created here)

Track the requested PDF `BT3_23001898_VT-001.pdf` (≤8 main-content pages), AI Usage Log and execution logs, branch/PR link and README test instructions, baseline SHA, AI plan and ≥2 evidence-based corrections, ≥10 traceable test cases with BVA, RED→GREEN evidence, temporary auth mutation caught and removed, line/branch coverage where supported plus risk coverage, ≥2 flaky-test risks, honest 80-concurrency/p95 result, traceability, two untrusted AI-generated examples, and student-authored 250–350 word reflection. The PDF front page must include identity/team/project/repository/variant/baseline/branch link and the exact responsibility declaration in the assignment. No PDF or reflection produced during BRAINSTORM.

## 13. Decisions required before PLAN

1. **P02 ownership:** May this personal branch change P02-owned Tenant code and its integration tests? Recommended: obtain explicit P02 owner review/approval first because the assignment assigns these files to P02 and parallel P02 worktrees exist.
2. **Undo semantics:** Approve A with a one-use operation receipt, 10-minute window, exact expiry behavior, binding to action/resource and same manager actor? Recommended: yes, with same actor + current manager membership and `now >= expiresAt` rejected. Otherwise specify the actor/time-window policy.
3. **Enrollment restoration:** Should undo restore only the prior `active` state and preserve the original `enrolledAt`, or have another academic rule? Recommended: restore the exact pre-unenroll active state and timestamp; reject if anything has changed since the operation.
4. **Fallback:** If P02 change is disallowed, may the assignment use a P03 characterization harness even though it cannot implement Undo? Recommended: only if instructor/owner explicitly accepts the fallback; report that functional Undo remains unmet.

No code, tests, mutation, load test, fetch, or external integration was performed in this stage.
