# Brainstorm: public Tenant/course contract và gateway

- Task ID: `2026-12-11-public-tenant-course-contract`.
- Ngày: 2026-12-11. Trạng thái: **PROPOSED — chờ chọn hướng**.
- Nhánh: `feat/public-tenant-course-contract`, HEAD `a5002d2`.
- Đầu vào: [Scout](2026-12-11-public-tenant-course-contract-scout.md),
  [handoff](../../handoffs/2026-12-11-public-tenant-course-contract.md), source và
  contract trên main đã kiểm chứng. `git ls-remote origin refs/heads/main` trong
  pha này vẫn trả `a5002d234f6655d39a2832fe1c40eac4e713825f`, khớp HEAD.
- Chỉ ghi tài liệu Brainstorm và nối handoff. Không triển khai OpenAPI, code,
  cấu hình, branch, dependency hoặc test; chưa tạo quyết định kiến trúc đã duyệt.

## Problem statement

Yêu cầu gốc:

> “bước tiếp theo 2. Chốt public Tenant/course contract và route gateway ...
> mà nhớ phải sync main github”

Yêu cầu hiện tại: `$brainstorm`.

FE đã có tài khoản Auth thật nhưng các workspace tenant/course vẫn dùng demo.
Tenant có membership, enrollment, lecturer assignment và kiểm tra quyền thật dưới
`/admin/tenant`; FE chưa có public contract và gateway route để lấy đúng tenant,
vai trò và course của tài khoản đang đăng nhập. Mở route trực tiếp tới các
controller cũ sẽ đưa cả cấu trúc Mongo và response legacy thành phụ thuộc của FE.
Scout đã xác minh điểm chặn này; đây không phải thiếu một danh sách course mẫu.

Người dùng chịu tác động: thành viên có nhiều tenant; student cần môn đã ghi danh;
lecturer cần môn được phân công; tenant_owner/tenant_admin cần phạm vi quản trị.
Platform admin không có membership không tự có quyền nội dung course.

“Public” ở đây nghĩa là API browser gọi qua Kong, **vẫn cần phiên hợp lệ**.

## Goals and non-goals

**Mục tiêu đề xuất:** chốt một contract đọc đủ để FE xây tenant/course selector
và điều hướng theo membership; triển khai và kiểm chứng contract đó theo hai PR
nhỏ trước khi nối workspace FE thật.

Phạm vi bước này đề xuất chưa gồm course CRUD, settings, invitations, quản lý
members/enrollment/lecturer, tự ghi danh, Chat/upload, billing/quota UI, ingestion,
lessons/progress hoặc streaming. Những nghiệp vụ đã có trong Tenant không bị
coi là đã được mở public chỉ vì có handler. Các capability này cần contract và
route riêng khi tới lượt tích hợp.

Không sửa Auth session/registration policy; không chuyển toàn bộ legacy API sang
envelope mới; không giải quyết lỗi Chat/Retrieval hay Maven của PR #37 trong PR
Tenant. Chúng được theo dõi như baseline, không bỏ qua test để có CI xanh.

## Functional and non-functional requirements

### Confirmed

| ID | Yêu cầu đã xác nhận | Nguồn |
| --- | --- | --- |
| C1 | Bước 2 xử lý public Tenant/course contract và gateway; bám main GitHub mới nhất | Yêu cầu người dùng; Scout mục 1/3 |
| C2 | Chia nhiều PR, commit sau các phần nhỏ hoàn tất; build từng service một để tránh OOM | Chỉ dẫn người dùng xuyên suốt hội thoại |
| C3 | Tenant sở hữu membership/course; danh tính phải được Auth kiểm chứng; tenantId/userId/role browser gửi không phải bằng chứng quyền | `services/tenant-service/helpers/auth.helper.ts`, `services/tenant-service/services/course.service.ts`, `docs/architecture/service-boundaries.md` |
| C4 | Quyền hiện có: owner/admin đọc course trong tenant; lecturer chỉ course active được phân công; student chỉ course active có enrollment active; platformRole không thay membership | `services/tenant-service/services/course.service.ts:38`, `:125`; `middlewares/admin/auth.middleware.ts` |
| C5 | FE gọi gateway, không gọi `/admin` hay `/internal`; dữ liệu demo không trở thành dữ liệu/quyền server | `docs/engineering/frontend-api-map.md:32`; `docs/documents/assignments/01-frontend-Thanh.md` là yêu cầu sản phẩm, không phải bằng chứng live |
| C6 | API cần DTO/envelope/error rõ ràng; backend tiếp tục quyết định quyền | `docs/development/coding-conventions.md`; assignment Platform mục contract/handoff |
| C7 | Pha hiện tại chỉ Brainstorm; Plan cần hướng được duyệt | `AGENTS.md`; `.agents/skills/brainstorm/SKILL.md` |

Assignment Platform còn mô tả Identity và luồng OPA bắt buộc, trong khi main hiện
dùng auth-service và đã có route dashboard kiểm quyền tại service. Mâu thuẫn này
cần ghi quyết định kiến trúc khi chọn A; không diễn giải assignment cũ thành bằng
chứng rằng policy OPA hiện tại đã cấp quyền được.

### Proposed: gói A được khuyến nghị

#### P1. Bốn operation chỉ đọc

| Method / path đề xuất | Payload trong `data` | Ý nghĩa |
| --- | --- | --- |
| `GET /api/v1/tenants` | `{tenants, pagination}` | Chỉ tenant active, chưa xóa, có membership active của actor |
| `GET /api/v1/tenants/{tenantId}` | `{tenant}` | Xác minh tenant đang chọn và trả role hiện tại |
| `GET /api/v1/tenants/{tenantId}/courses` | `{courses, pagination}` | Danh sách đã lọc quyền trong đúng tenant |
| `GET /api/v1/tenants/{tenantId}/courses/{courseId}` | `{course}` | Metadata course mà actor có `course:read` |

File contract dự kiến: `contracts/openapi/tenant-course.v1.yaml`, kèm examples.
Tên file và paths là **đề xuất**, chưa phải API đã tồn tại.

Mỗi operation GET có HEAD cùng status/quyền/header và không có response body.
OPTIONS chỉ phục vụ credentialed CORS preflight cho origin cấu hình, không đọc
dữ liệu tài khoản và không cấp cookie. Method ghi không được route và không có
side effect. GET/HEAD không thay đổi selected tenant trên server hay membership.

#### P2. DTO công khai và envelope

Đề xuất dùng `ApiResponse<T>` hiện có trong `@saas/common` cho các operation mới:

```json
{"successful":true,"data":{"tenants":[],"pagination":{"page":1,"limit":20,"total":0,"totalPages":0}},"error":null}
```

```json
{"successful":false,"data":null,"error":{"errorCode":"RESOURCE_NOT_FOUND","errorMessage":"Không tìm thấy tài nguyên.","fieldErrors":{}}}
```

Các ví dụ này chỉ là tài liệu thiết kế. Auth, dashboard và API legacy giữ contract
riêng; FE dùng transport chung rồi decoder phù hợp từng operation.

| DTO đề xuất | Các trường được phép |
| --- | --- |
| `TenantSummary` dùng cho list/detail | `id`, `code`, `name`, `description`, `status` (chỉ `active` trong v1), `role`, `createdAt`, `updatedAt` |
| `CourseSummary` dùng cho list/detail | `id`, `tenantId`, `code`, `name`, `description`, `status` (`active/draft/archived`), `createdAt`, `updatedAt` |
| `Pagination` | `page`, `limit`, `total`, `totalPages` |

DTO được project rõ ràng, schema đóng bằng `additionalProperties: false`, không
spread model. `description` là chuỗi (rỗng khi không có), timestamps ISO 8601 UTC,
ID trả về là chuỗi ObjectId hex lowercase. Path nhận đúng 24 ký tự hex, cho phép
uppercase rồi chuẩn hóa; malformed ID bị validation, không chuyển thành selector
header. `role` giữ đúng enum membership backend, không dùng `DemoRole` hay suy từ
platformRole. TenantId nằm trong Course DTO để FE kiểm scope của response.

Chưa public `_id`, `__v`, revision/search/deletion metadata, creator/assigner IDs,
danh sách sinh viên, raw assignments, plan/quota hoặc logo URL. Chưa thêm
documentCount/studentCount hay capability map: v1 không cần gọi Document/Chat
để dựng selector và không hứa action chưa có gateway. Đọc metadata course draft/
archived của owner/admin không cấp `chat:ask` hoặc `document:upload`.

#### P3. Query và phân trang

- Tenant list chỉ nhận `page`, `limit`; không nhận role/userId/tenantId/plan filter.
- Course list nhận `page`, `limit`, `search`, `status`. Search trim, tối đa 100 ký
  tự, so khớp tên/mã bằng regex đã escape. Chuỗi rỗng tương đương không search.
- Default mới thống nhất `page=1`, `limit=20`; limit 1..100. Giữ giới hạn page
  1..1,000,000 của validator hiện có. Không nhận array/object/duplicate/unknown
  query keys; không im lặng clamp giá trị lỗi. Detail không nhận query tùy ý.
- Lọc quyền trước khi tính total/page. Order cố định `createdAt DESC, id DESC`.
  `totalPages=ceil(total/limit)`, bằng 0 khi không có kết quả. Page vượt cuối vẫn
  200, danh sách rỗng, giữ page đã yêu cầu và total thực trong scope.
- Status là giao của filter yêu cầu và quyền: owner/admin mặc định đọc cả ba
  status; lecturer/student chỉ active. Ví dụ student yêu cầu `status=archived`
  nhận 200 với danh sách rỗng/total=0, không âm thầm đổi filter thành active.
- Total là số record trong scope/query hiện tại; offset pagination không hứa
  snapshot ổn định qua nhiều request khi dữ liệu đang thêm/xóa. Sort tie-break
  chỉ đảm bảo thứ tự xác định cho cùng một dataset.

Giới hạn page lớn là lựa chọn tương thích, không phải cam kết hiệu suất. Plan
phải đặt timeout hữu hạn trong budget gateway, kiểm tra truy vấn có bound và
tránh tải toàn bộ membership/assignment vào memory. Nếu cần index/schema hoặc
cursor để đáp ứng dữ liệu thực, ghi rõ trong Plan và duyệt thay đổi đó trước Cook;
không thêm migration ngầm trong PR gateway.

#### P4. Quyền và lỗi

Tenant mới có trạng thái inactive/suspended sẽ không hiện trong public list.
Member bị inactive/revoked/deleted không hiện tenant đó; list tenant của một tài
khoản hợp lệ chưa có membership là 200 rỗng. Không công bố lý do khóa tenant qua
API selector. Nếu muốn có hàng disabled kèm hướng dẫn hỗ trợ, đó là scope khác.

Các tenant/course ID chỉ là selector. Actor lấy qua session Auth; đọc database
chỉ thuộc Tenant. Mỗi request kiểm membership và course ACL hiện tại; không cache
kết quả cho phép giữa các request. Tái sử dụng `CourseService.canAccessCourse`
hoặc cùng predicate trong query của Tenant, không copy quy tắc quyền vào Kong/FE.

| HTTP / `error.errorCode` đề xuất | Tình huống và ý nghĩa cho FE sau này |
| --- | --- |
| 400 `VALIDATION_FAILED` | Path/query malformed, key lạ hoặc duplicate; fieldErrors chỉ mô tả field, không echo credential/input nhạy cảm |
| 401 `SESSION_INVALID` | Không có cookie hoặc Auth xác nhận session invalid/expired/revoked; không dùng cho lỗi kết nối Auth |
| 404 `RESOURCE_NOT_FOUND` | Tenant/course vắng, sai tenant, deleted/inactive hoặc actor không được đọc; cùng body, không lộ object có tồn tại không |
| 503 `AUTH_SERVICE_UNAVAILABLE`, `AUTH_SERVICE_CREDENTIAL_INVALID`, `AUTH_RESPONSE_INVALID` | Giữ phân biệt dependency của AuthClient hiện có; không phải yêu cầu đăng xuất |
| 503 `DEPENDENCY_UNAVAILABLE` | Tenant datastore không khả dụng hoặc không xác minh được scope trong budget; không trả dữ liệu rỗng giả |
| 500 `INTERNAL_ERROR` | Lỗi không mong đợi, response được sanitize |

Authenticate trước validation/ACL cho operation đọc đã match. Generic gateway
404/426/502/503/504 có body khác envelope; FE không suy session invalid từ những
response đó. V1 reads không có 403 nghiệp vụ; ACL denial dùng 404. Origin/CSRF
và 403 của API legacy/mutation không bị đổi theo quyết định này.

#### P5. Gateway và ranh giới triển khai

Chọn service entry riêng cho bốn path, chỉ HTTPS + GET/HEAD/OPTIONS, `strip_path:
false`, timeout hữu hạn và `retries=0`, theo pattern exact-route dashboard đã có.
Không rewrite tới `/admin`, không dùng blanket prefix `/api/v1/tenants/**`.

Đề xuất regex route khớp **hình dạng segment và kết thúc path**, validation ID
do public Tenant handler quyết định; như vậy malformed tenant/course ID trên một
operation hợp lệ nhận 400 theo contract thay vì bị regex ID tại Kong biến thành
generic 404. Suffix thừa, path prefix giả và method ghi không match. Plan cần ghi
và test path canonicalization/encoded segment theo router đang dùng; không tuyên
bố một regex JavaScript đã chứng minh hành vi Kong.

New entry không gắn OPA deny-all: Auth introspection + Tenant ACL là authority
của bốn route này, tương tự route dashboard. Đây là quyết định kiến trúc đề xuất
cần người dùng duyệt và ghi ADR/handoff rõ ràng. Các route legacy gắn OPA tiếp tục
deny/fail-closed; không đổi policy, fail_open hoặc forward identity do client gửi.
Nếu OPA down, chỉ các route phụ thuộc OPA bị ảnh hưởng; public Tenant reads vẫn
phải từ chối khi Auth/Tenant không xác minh được quyền.

Service dùng một nguồn CORS rõ ràng cho prefix mới, allowed origin có credentials,
GET/HEAD/OPTIONS, no-store kể cả lỗi, và không tạo plugin CORS thứ hai tại Kong.
Cookie/Origin không bị đổi; service credentials/Tenant port không đưa vào browser.

### Assumptions — cần kiểm chứng trong Plan/Test

- FE selector đầu tiên chỉ cần metadata + tenant role; chưa cần avatar, quota,
  disabled tenants hoặc counts. Đây là giả định về phạm vi, không phải user đã duyệt.
- Read v1 có thể reuse predicate hiện có và thêm query/projection riêng mà không
  thay hành vi `/admin`/internal. Cần diff và regression chứng minh khi Cook/Test.
- Auth, Tenant, Mongo replica set, Kong và OPA đủ cho E2E đọc; không cần build
  Document/Chat/AI/FE image trong PR gateway này.
- Không cần schema change nếu truy vấn hiện có đáp ứng; Scout chưa chạy explain
  hay benchmark. Không cam kết latency, query plan hoặc scale chưa đo.

## Options and trade-offs

| Hướng | Cách làm | Công sức / hiệu năng / chi phí | Tương thích, bảo trì và rủi ro |
| --- | --- | --- | --- |
| **A — API đọc v1 riêng, quyền tại Tenant** | DTO/envelope/validation boundary mới; reuse Auth và Tenant ACL; exact Kong paths | Vừa; thêm vài adapter/query, không thêm service hay license; không gọi AI/Document; phải kiểm query và timeout | Giữ legacy; FE nhận contract gọn; cần kiểm error boundary và ghi rõ quyết định quyền tại service |
| **B — Công khai có giới hạn API legacy** | Kong route/rewrite chính xác tới bốn read legacy; OpenAPI mô tả envelope `code/tenants/courses/_id`; bổ sung projection ở controller cũ | Ít code mới lúc đầu, thêm phụ thuộc rewrite; tránh façade mới | FE cần decoder legacy; sanitize controller ảnh hưởng client cũ; role/status/pagination quirks phải trở thành contract hoặc sửa với regression; public path và code legacy khó tách về sau |
| **C — Nối danh tính đáng tin cậy vào OPA trước** | Chốt identity propagation, Auth/Kong/OPA policy và outage behavior rồi mở APIs có DTO | Cao; thêm policy/integration và coupling availability; vẫn cần Tenant business checks | Phù hợp khi product bắt buộc một policy chung cho nhiều service; mở rộng phạm vi bước 2 và kéo dài thời gian có API selector |

B có thể phù hợp nếu có client đã phụ thuộc công khai vào legacy và cần tương
thích ngay; Scout chưa thấy client FE như vậy. C phù hợp khi cần policy tập trung
cho toàn bộ business APIs trước release. Với bước nhỏ mở khóa tenant/course FE,
A có phạm vi rõ nhất và dùng ranh giới quyền đang tồn tại trên main.

## Recommendation

**Chọn A**, kèm P1–P5 như một gói quyết định. Khởi đầu chỉ đọc. Tách thành:

| PR đề xuất | Kết quả review được | Những checkpoint commit nhỏ |
| --- | --- | --- |
| **2A — Public Tenant/course read contract + handlers** | OpenAPI/examples, DTO/validation/error boundary, query/ACL reads, direct real Auth/Tenant/Mongo tests, CI scope và handoff | Contract/examples; DTO/validation/error mapping; tenant reads; course reads; integration/regression + tài liệu |
| **2B — Gateway routes + HTTPS integration** | Bốn exact public paths, isolated Tenant DB user/service fixture, thật Auth/Tenant/Kong HTTPS E2E, hướng dẫn vận hành | Route config/static boundary; fixture/config; real positive/negative E2E; verification/docs |

Mỗi checkpoint commit sau khi phần nhỏ đã chạy kiểm tra thích hợp. Hai PR vẫn
đi qua Test/Review riêng; PR 2A chưa có gateway thì chưa tuyên bố browser-live.
PR 2B bắt đầu từ main mới đã có 2A; nếu 2A chưa merge, phải ghi dependency/stack
rõ thay vì trộn code hoặc tuyên bố đã có trên main. Không gộp PR #37 vào nhánh này.

Khi được duyệt, `$plan` nên lập kế hoạch chi tiết **2A trước**, ghi interface/gate
2B và mapping tiêu chí test. Chỉ triển khai gateway sau khi contract/handlers ổn.
Mọi service build/test runtime đều tuần tự theo chỉ dẫn tránh OOM; không dùng
compose build đồng thời cho cả stack.

FE workspace thật là PR tiếp theo sau 2B. Handoff cho FE cần nêu loading, empty
membership/course, validation, scope unavailable, dependency outage và session
invalid riêng; đổi tenant phải hủy request cũ và bỏ data/cache của scope cũ. Việc
đọc role/course không tự bật Chat/upload. Khi làm UI sẽ bổ sung keyboard/focus,
thông báo trạng thái và responsive acceptance; Brainstorm này chưa đổi UI.

## Edge cases

| Trường hợp | Kết quả đề xuất / giới hạn |
| --- | --- |
| Tài khoản đăng ký mới chưa thuộc tenant | Tenant list 200 rỗng; không seed role hoặc enrollment |
| Cùng user thuộc nhiều tenant với role khác nhau | Mỗi Tenant DTO có role riêng; course list luôn ràng tenant path |
| Tenant suspended/inactive/deleted hoặc membership revoked | Không hiện list; scoped reads 404; không tự logout |
| Course của tenant B ghép tenant A trong URL | 404 chung; không tên, ID, lecturer/count metadata tenant B |
| Lecturer chưa assigned, student dropped/completed | Course không hiện và detail 404; membership thôi chưa đủ |
| Owner/admin đọc draft/archived | Metadata đọc được; không suy ra quyền Chat/upload |
| Giả user/role/tenant qua header/query | Không đổi actor hay scope; selector query không hỗ trợ bị 400 |
| Auth sai credential/malformed/down | 503; không trả empty/partial, không SESSION_INVALID |
| Query lạ/duplicate/Mongo operator/ID invalid | 400 theo schema; không đưa input vào truy vấn raw |
| Filter status không thuộc tập course actor được đọc | 200 rỗng, total=0; không đổi filter hoặc tiết lộ record bị ẩn |
| Nhiều records cùng createdAt / empty / page cuối | ID tie-break; total trong scope; page vượt cuối 200 rỗng |
| Thay role/enrollment trong lúc đọc | Không cache allow; kiểm scope hiện hành trước trả dữ liệu, fail-closed nếu không xác minh được; Test điều khiển interleaving tại boundary |
| Session/member revoke đã commit trước request kế tiếp | Bị chặn ngay ở request sau; không dùng token/role FE cũ để cho phép |
| Revocation xảy ra sau lần kiểm quyền cuối của request đang chạy | Không hứa atomic transaction giữa Auth DB và Tenant DB; response chỉ phản ánh điểm kiểm quyền cuối, request kế tiếp phải đọc quyền lại |
| Không kiểm chứng được một phần list/count | Không gửi 200 partial trộn quyền hay dựng total=0; dependency error và no-store |
| HEAD hoặc preflight | HEAD giữ auth/ACL, không body; OPTIONS không trả resource/cookie |
| HTTP, method ghi, extra suffix, admin/internal path | Gateway từ chối đúng boundary; không retry/side effect; real Kong E2E kiểm chứng |

## Acceptance criteria

Các tiêu chí dưới đây là **đề xuất để Plan ánh xạ sang Test**, chưa phải kết quả
đã chạy. Tiêu chí theo PR giúp tránh đánh đồng direct HTTP và gateway evidence.

| ID / PR | Tiêu chí quan sát được | Bằng chứng cần có |
| --- | --- | --- |
| AC1 / 2A | Contract định nghĩa đủ bốn operation, input/DTO/envelope/error/HEAD/pagination; examples và refs resolve | Parse/validate contract + examples đối chiếu HTTP |
| AC2 / 2A | Success/error mới dùng shared envelope; DTO chỉ có field allowlist, ID lowercase/timestamp UTC, no raw metadata/credential/count giả | Real endpoint schema assertions cho cả list/detail và lỗi |
| AC3 / 2A | Tenant list chỉ active tenant/membership, đúng role theo tenant; valid user chưa membership nhận 200 rỗng | Fixtures ít nhất hai tenant, nhiều role/status, page-bound count |
| AC4 / 2A | Owner/admin, assigned lecturer, enrolled student đúng ma trận; platform_admin không membership bị chặn | Real Auth/Tenant ACL matrix cho list/detail; draft/archived/hidden/cross-tenant |
| AC5 / 2A | Giả identity/header không đổi quyền; revoke session/member, đổi role/remove assignment/drop enrollment có hiệu lực; không rò data ở interleaving được điều khiển | Integration tests có mutation thật và in-flight synchronization |
| AC6 / 2A | Validation strict, duplicate/unknown/operator input bị chặn; defaults/bounds/filter intersection/order/page vượt cuối đúng | Boundary/filter tests, records cùng createdAt, search có ký tự regex |
| AC7 / 2A | 401 chỉ session invalid; Auth network/credential/malformed và datastore outage không giả logout/empty; ACL 404 thống nhất | Failure injection và so shape/status, không raw error disclosure |
| AC8 / 2A | Legacy/internal/Auth/dashboard contract và quyền không đổi; workflow chỉ thêm đúng paths đã chọn | Existing root build/typecheck/tests + targeted API/ACL regression + diff review |
| AC9 / 2B | Chỉ bốn path chính xác GET/HEAD/OPTIONS qua HTTPS; malformed ID tới validator; HTTP/method/suffix/encoded traversal/private path bị xử lý đúng; không đụng route Auth/dashboard/documents | Config tests, Kong parse và real HTTPS positive/negative route probes |
| AC10 / 2B | Cookie/CORS/no-store/HEAD/status được bảo toàn; new reads dựa Auth/Tenant, legacy OPA vẫn deny/fail-closed; upstream outage không mở quyền | Real Kong/Auth/Tenant tests, Auth/Tenant/OPA outage probes độc lập |
| AC11 / 2B | Fixture riêng project/network/volume/DB credentials; build service từng cái, cleanup chỉ resource của test; không lộ secrets | Runtime logs được sanitize, build order, cleanup/isolation checks |
| AC12 / cả hai | Main được fetch/đối chiếu trước Cook/publication, commit nhỏ và PR tách; báo cáo phân biệt baseline failure/test môi trường và lỗi mới | Git/CI/Test/Review handoff; chưa tuyên bố FE live khi chưa qua 2B |

Pha này không chạy build/test vì không thay implementation. Scout đã ghi module
resolution failure ở worktree chưa cài dependencies; Plan phải cài đúng lockfile
trong Cook/Test rồi mới dùng kết quả integration. Tình trạng CI #37 trong Scout
là snapshot lịch sử; Brainstorm không rerun hoặc sửa PR đó.

## Unresolved decisions

**Quyết định cần người dùng chọn:** có duyệt gói **A (P1–P5)** và cách chia **2A →
2B**, để sang `$plan` chi tiết 2A không? Khuyến nghị: duyệt A.

Những điểm trong gói A thực sự đổi thiết kế là: chỉ reads; active-only tenant;
DTO tối thiểu/envelope chung; ACL denial 404; page-based/filter intersection; và
Tenant kiểm quyền trên exact public routes thay vì mở rộng OPA trong bước này.
Nếu muốn disabled tenants, counts, CRUD hoặc bắt buộc OPA trước khi mở route,
chọn sửa gói tương ứng trước Plan. Không cần hỏi lại từng field DTO hay tên file
nếu đã duyệt cả gói; Plan được phép xử lý chi tiết triển khai trong phạm vi đó.

Sau phê duyệt sẽ ghi quyết định được duyệt trong handoff và ADR phù hợp. Hiện
không tạo ADR mang trạng thái accepted và không coi `$brainstorm` là đồng ý A.
Handoff và record này là đầu vào cho lựa chọn tiếp theo; chưa bắt đầu Plan/Cook.
