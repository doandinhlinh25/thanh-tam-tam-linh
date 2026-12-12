# Plan: PR 2B — public Tenant/course gateway và HTTPS integration

- Task ID: `2026-12-11-public-tenant-course-gateway-pr-2b`.
- Status: `APPROVED (by user, 2026-12-12)`.
- Approval: user “xác nhận plan $cook”, 2026-12-12.
- Ngày: 2026-12-11. Owner: Codex, một owner, thực hiện tuần tự.
- Direction đã duyệt: hướng A và cách chia 2A → 2B trong [handoff 2A](../../handoffs/2026-12-11-public-tenant-course-contract.md), [ADR 0002](../../decisions/0002-public-tenant-course-read-boundary.md). Request hiện tại “`$plan cho 2B`” chỉ cho phép lập Plan, chưa duyệt Plan này hoặc bắt đầu Cook.
- Inputs: [Scout 2B](../../reports/2026-12-11/2026-12-11-public-tenant-course-gateway-pr-2b-scout.md), [handoff 2B](../../handoffs/2026-12-11-public-tenant-course-gateway-pr-2b.md), [Brainstorm A/P5/AC9–AC12](../../reports/2026-12-11/2026-12-11-public-tenant-course-contract-brainstorm.md), [Plan 2A](public-tenant-course-pr-2a.md), [Node conventions](../../development/coding-conventions.md), [service boundaries](../../architecture/service-boundaries.md).
- Planning baseline: `feat/public-tenant-course-contract` tại `615b861ce0732df14193b18dfb12e6e5bb7dcfa5`, worktree `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-tenant-course`.
- Live main đối chiếu read-only trong Plan: `a5002d234f6655d39a2832fe1c40eac4e713825f`, kiểm lại lúc `2026-12-11T22:00:30+07:00`; PR #38 vẫn OPEN/unmerged. `git log 615b861..HEAD --oneline` rỗng; hai artifact Scout untracked được giữ nguyên. Chưa fetch, tạo branch hay thay implementation.

## 1. Objective and background

Mở bốn API đọc Tenant/course đã có trong PR 2A qua Kong HTTPS, kèm bằng chứng real Auth + Tenant + Mongo + Kong. Kết quả phải đủ rõ để PR FE tiếp theo viết adapter/selector theo session và quyền thật, thay cho dữ liệu demo.

2A đã chốt contract/DTO/validation và service-owned ACL. 2B hoàn thiện edge routing, isolated fixture, HTTPS success/denial/fault regressions và handoff vận hành. Một check config hoặc direct HTTP PASS không thay bằng chứng Kong; HTTPS HTTP client cũng chưa chứng minh hành vi browser SameSite/FE live.

## 2. Scope and non-goals

Trong PR 2B:

- Service entry Kong riêng cho đúng bốn shapes, GET/HEAD/OPTIONS qua HTTPS; giữ path/query, finite timeouts, retries=0.
- Mở rộng fixture hiện hữu bằng Tenant production runtime, Tenant DB/user riêng, dùng lại Node image; build từng image một.
- Test real login/session → Tenant reads, ma trận quyền, validation/query/DTO, CORS/no-store/conditional/HEAD/preflight, raw paths và committed/in-flight revocation.
- Fault injection riêng ở Kong→Tenant, Tenant→Auth và Tenant DB; OPA down vẫn deny legacy và không trở thành authority cho reads mới.
- CI discovery/allowlist, sanitization/evidence/cleanup, cập nhật contract publication metadata và docs theo bằng chứng.
- Nhiều commit nhỏ sau từng phần đã verify; nhánh/worktree riêng khi Cook.

Không thuộc PR này: course writes/enrollment/invitation/settings/metrics, OPA policy mới, thay Auth session/CSRF/cookie policy, FE code/live flag, Java/Python/AI feature fixes, dependency upgrades, schema/index migration hoặc deploy. Root package scripts đã đủ; không thêm npm command/dependency. Existing business service/source và OPA plugin chỉ được đọc/kiểm regression.

Hai lỗi Python kế thừa đang làm Operations CI đỏ cần owner xử lý riêng; không sửa hash expected, skip test hay nới guard để làm CI xanh trong 2B. Nếu runtime chỉ ra bug production ngoài ranh giới routing, ghi reproducer và quay lại Plan cho thay đổi đó.

## 3. Current-state findings

Các hàng dưới là **Verified**; lựa chọn thiết kế ở mục 4 là **proposed**, chưa phải code đã chạy.

| Finding | Evidence |
| --- | --- |
| Main vẫn `a5002d2`; PR #38 OPEN/unmerged tại `615b861`, mergeState BLOCKED; Auth/Gateway CI SUCCESS, Operations FAILURE. | `git ls-remote`; `gh pr view 38 --json state,mergedAt,mergeCommit,headRefOid,baseRefOid,statusCheckRollup,mergeStateStatus` trong Plan |
| 2A handlers/contract chưa có trên main; chúng nằm trong 17 commits sau `a5002d2`. | `git merge-base origin/main HEAD`; `git log origin/main..HEAD`; Scout mục 3 |
| Operations fail ở Python: 523 pass, 2 fail, 2 skip; bốn Node operations subtests pass. Chat/Retrieval không diff so với main. | Scout mục 3, run `48793710736`, artifact `16527535836`; không rerun trong Plan |
| Contract có bốn GET/HEAD/OPTIONS, `tokenAdmin`, shared envelope, uppercase path IDs, strict query, no-store, metadata gateway `pending-pr-2b`. | `contracts/openapi/tenant-course.v1.yaml`; `test/tenant-course-contract.test.js` |
| Router nhận segment shape rồi validate ID; Auth hai lần + final Tenant snapshot, 8s tổng/3s từng Auth call; direct unsupported method 405. | `services/tenant-service/routes/public-tenant-course.route.ts`; request DTO; service/config public read |
| Kong chưa có bốn reads; Auth/dashboard/document/feedback và legacy OPA có service entries riêng. | `infrastructure/gateway/kong/kong.yml:29`, `:81`, `:115` |
| Fixture có Auth/Kong/OPA/Mongo/fault/runner/client2 nhưng chưa Tenant; Mongo bootstrap chỉ cấp Auth app user. | `infrastructure/gateway/test/compose.yaml`; `mongo-init.js` |
| Fixture image chứa Auth/Tenant dist; runner mount test nhưng chưa contracts. Build hiện gộp Auth/Kong trong một lệnh. | `infrastructure/sandbox/Node.Dockerfile`; `scripts/gateway-auth.mjs:102` |
| HTTPS helper cũ gọi `new URL(path, base)`, chuẩn hóa dot segments trước khi gửi. | `test/gateway-auth.e2e.mjs:20`; raw-path probe trong Scout mục 5 |
| Root npm test tự discover `test/*.test.js`; Docker suite riêng. Auth CI có exact-path scope allowlist. Ba PR workflows chỉ target main. | `package.json`; `.github/workflows/auth-features.yml`, `gateway-auth.yml`, `backend-operations.yml` |
| Host đã có Docker/Compose/OpenSSL; static baseline 17/17 PASS trong Scout. OPA CLI thiếu; FE có manifest riêng. | Scout mục 6; `apps/web/package.json` |

**Unknown cho tới Cook/Test:** real Kong path normalization/priority/raw-query behavior mới; independent fault/recovery timings; resource peak; browser/live behavior. Không rerun build/test/install/fixture trong Plan, vì relevant implementation không đổi sau Scout.

## 4. Proposed design

### 4.1 Branch, base và dependency strategy

Plan này chọn sẵn hai trường hợp cho Cook, không cần hỏi lại lựa chọn base khi người dùng duyệt Plan:

1. Fetch/đối chiếu `origin/main` và branch PR #38, kiểm PR head/merge status bằng GitHub trước edit. Giữ checkout gốc và các worktree hiện có; không stash/reset/clean/prune.
2. Nếu 2A đã merge: branch `feat/public-tenant-course-gateway` trong worktree mới `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-tenant-course-gateway` từ main mới. Xác minh merge commit nằm trên main và handlers/contract phù hợp reviewed 2A; squash merge không bắt buộc original 2A HEAD là ancestor.
3. Nếu 2A chưa merge: branch/worktree mới dựa head 2A đã verify, merge main mới vào **nhánh 2B** nếu có delta; ghi rõ local dependency stack vào #38. Như vậy Cook có thể tiếp tục độc lập. Không đổi branch 2A hoặc tự merge PR #38.
4. Copy ba artifact task (Scout, Plan và handoff) sang worktree mới sau khi kiểm tra không đè file đang có; giữ bản gốc. Commit chỉ phần task 2B. Nếu upstream 2A/main đổi material contract/ACL, re-scout phần bị ảnh hưởng trước tiếp tục; không đoán cached state.
5. **Publication gate:** trước PR 2B vào main, 2A phải có trên fresh main; tích hợp main vào nhánh 2B, resolve theo approved semantics và chạy affected regressions. Diff `origin/main...HEAD` phải chỉ còn 2B. Không mặc định tạo stacked PR base branch 2A: ba workflow không target base đó. Không force-push, rebase public branch, bypass required CI hoặc tự merge/deploy.

Nếu path/branch đã tồn tại hoặc không đúng owner, kiểm state để reuse an toàn hoặc chọn tên mới được ghi trong handoff. Network failure chỉ cho phép ghi local evidence; không mô tả đã sync GitHub. Push/open PR cần request riêng như quy trình trước.

### 4.2 Kong routing và contract boundary

Thêm service `tenant-public-read-service` → `tenant-service:8080`, protocol nội bộ HTTP. `connect_timeout=3000`, `read_timeout=10000`, `write_timeout=10000`, `retries=0`; mỗi route `protocols:[https]`, `strip_path:false`, `path_handling:v0`, `methods:[GET,HEAD,OPTIONS]`. Không thêm plugin CORS/cache/JWT/OPA hoặc request identity transform.

| Route name | Proposed Kong regex path |
| --- | --- |
| `tenant-public-list` | `~/api/v1/tenants$` |
| `tenant-public-detail` | `~/api/v1/tenants/[^/]+$` |
| `tenant-public-course-list` | `~/api/v1/tenants/[^/]+/courses$` |
| `tenant-public-course-detail` | `~/api/v1/tenants/[^/]+/courses/[^/]+$` |

Bốn regex phải khớp đầu/kết thúc path theo actual Kong matcher. Trong Cook, `kong config parse` và real prefix/suffix probes là bắt buộc; nếu pattern cần chỉnh anchor/priority để đúng bốn shapes, chỉnh cục bộ và ghi evidence. Không thêm blanket prefix hoặc sửa router flavor để vượt test. Service validator quyết định ID, nên malformed nonempty ID nhận 400 sau Auth, uppercase hợp lệ vẫn được đọc.

Giữ nguyên entries Auth/dashboard/document/feedback/legacy. `/api/v1/tenants/{id}/courses/not-an-id` là course-detail shape malformed, **không** coi là suffix no-route. `/api/v1/tenants/{id}/courses/{id}/extra` mới là suffix ngoài shapes. `/admin`, `/internal`, `/health`, false prefix và extra operation không được mở.

| Request boundary | Expected behavior |
| --- | --- |
| HTTPS exact read, session hợp lệ | Giữ 200/400/404/500/503 + Tenant envelope/no-store theo contract |
| HTTPS GET/HEAD, thiếu hoặc Auth xác nhận invalid session | 401 `SESSION_INVALID`, không Set-Cookie |
| HEAD | Cùng auth/ACL/status/headers với GET; không response body |
| OPTIONS exact shape | 204 anonymous; chỉ configured origin nhận credentialed CORS; không đọc Auth/DB hoặc cấp cookie |
| POST/PUT/PATCH/DELETE trên bốn shapes | Kong no-route 404, không forward/write; khác direct-service 405 |
| HTTP trên bốn shapes | HTTPS-required 426; nếu pinned Kong phát redirect, chỉ chấp nhận khi đích HTTPS đúng path/query, không follow tự động hoặc gửi cookie qua HTTP; ghi actual status rõ |
| Suffix/prefix/private không thuộc route nào | Kong no-route 404; không metadata, cookie hay private handler side effect |
| Upstream Tenant connect failure/read timeout | Kong 502/503 hoặc 504 tương ứng; không biến thành Tenant session-invalid envelope |

Kong error body khác shared envelope và có thể non-JSON ở lỗi upstream. No-store/CORS guarantee của Tenant áp dụng khi response tới được Tenant; không tự gắn CORS hoặc chuyển mọi gateway failure thành auth failure.

Sau khi config và real suite PASS, cập nhật `x-gateway-publication` thành `configured-pr-2b`, sửa mô tả readiness và assertion marker tương ứng. Nhãn này chỉ nói repo configuration/fixture evidence, không nói đã deploy hoặc browser verified. Không đổi paths/DTO/status contract hoặc examples nghiệp vụ.

### 4.3 Reuse isolated real fixture

- Giữ project `duy-tam-gateway-<12hex>`, existing pinned images, internal edge/database networks và private Mongo replica set, không publish port. Thêm Tenant ở một IP edge riêng, cùng image `gateway-auth-node:<id>` đã build; không build thêm image trùng. Không sửa shared production/sandbox Dockerfile.
- `mongo-init.js` tạo `tenant_gateway` app user với đúng một `readWrite` role trên DB đó, song song về cấu trúc với Auth user nhưng xử lý bootstrap tuần tự. Runtime Auth/Tenant không nhận root credential hoặc DB của service kia. Có runtime assertion cross-DB access bị deny bằng từng app credential.
- Tenant production env: `NODE_ENV=production`, `PORT=8080`, Tenant URI/appName riêng, `AUTH_SERVICE_URL=http://auth-service:8080`, `AUTH_TENANT_TOKEN` cùng key Auth, configured origin/app URL `https://kong:8443`, `DASHBOARD_ENABLED=false`. Không bật feature flag khác hoặc dùng JWT secret tại Tenant.
- Tenant healthcheck gọi `/health/ready`; startup sau Mongo init/Auth ready; Kong wait Tenant trước positive phases. Runner nhận hai app URIs để seed/assert fixture; đó là fixture setup, không phải backend cross-DB query. Runner không có root Mongo credential.
- Mount `contracts/` readonly cho runner vì `test/helpers/tenant-course-contract.cjs` đọc contract. Giữ test CA verify/servername, không dùng `rejectUnauthorized:false` hoặc tắt Secure. `test/` vẫn mount readonly.
- Node image build một lần qua `build auth-service`, chờ xong mới `build kong`; `up --no-build` không âm thầm build tất cả. Không chạy Docker suite cùng root npm test/Mongo suites. Nếu startup cần thêm image pull thì cũng tuần tự; ghi đúng image dùng cho cả Auth/Tenant.

### 4.4 HTTPS client, dữ liệu và success/permission tests

Thêm client fixture-only `test/helpers/gateway-https-client.mjs` cho suite 2B. Dùng request options `hostname/port/servername/ca/path` để truyền raw target, giữ duplicate query/encoded octets. Không đưa path vào `new URL()` trước khi gửi; không follow redirect/retry; chỉ gắn cookie trên HTTPS gateway origin. Buffer response có giới hạn bytes, timeout và cleanup socket; default yêu cầu JSON/empty, chỉ raw boundary/fault probes được opt in status cụ thể để giữ non-JSON bounded. Không làm lỏng decoder Auth hiện hữu.

Suite `test/gateway-tenant-course.e2e.mjs` tự check fixture guard env; seed tài khoản bằng password hash thật rồi **login qua Kong HTTPS**, không tạo signed cookie giả. Seed Tenant-owned rows như direct suite, tối thiểu hai active tenant, inactive tenant, nhiều role (owner/admin/lecturer/student/platform_admin/outsider/empty), active/draft/archived/deleted course, enrollment/assignment. Dùng các IDs cố định fixture dễ kiểm uppercase/order, private field canaries để phát hiện projection leak. Không dump tài khoản/DB hoặc response chứa cookie vào logs.

Verify đủ bốn payload bằng contract helper: role đúng từng tenant, owner/admin draft/archive, lecturer/student assignment/enrollment, platform admin không bypass, cross-tenant/absent/denied 404 cùng shape, empty tenant list 200 thật. Kiểm raw query pagination/search/status/intersection, literal regex/NUL, unknown/duplicate/operator keys; GET/HEAD body không thể cung cấp identity/scope. Kiểm request không query không tự thêm field.

Raw-path matrix gồm false prefix, trailing slash, extra segment, case biến thể, raw/encoded/double-encoded dot/slash, duplicate slash và malformed percent. Path normalization có thể đưa raw path về một public path hợp lệ: trường hợp đó vẫn phải đi đúng owner/auth/ACL; không hứa chặn mọi spelling alias khác canonicalization của Kong. Private/admin/internal targets phải không public; encoded segment không thể đổi actor/scope hoặc vượt ACL. Từng probe ghi raw target, actual status/owner theo canary; không chấp nhận chung “bất kỳ 4xx”. Nếu Kong normalizes khác upstream, phải giải thích và chứng minh handler nhận path gì qua fixture-only probe, không nới assertion cho qua.

Existing dashboard probe dùng disabled flag: 403 `FEATURE_DISABLED` từ Tenant reporting, không bị public read handler trả shared 400/404. Auth/operations/personal-documents route ownership kiểm static đối chiếu chính xác; không gọi absent Chat/Document upstream rồi nhận 5xx như chứng minh toàn service E2E PASS.

### 4.5 Independent faults và revocation

Thêm `test/gateway-tenant-course-auth-probe.mjs` làm service `tenant-auth-probe` **chỉ ở fixture**, dùng chung Node image. Normal positive phases vẫn gọi Auth trực tiếp. Fault/race phases recreate Tenant với `AUTH_SERVICE_URL` trỏ probe bằng fixture env override; không thay production source hoặc persist production config.

Probe chỉ forward health và Auth introspect tới **Auth thật**. Control API riêng chỉ mở trên internal edge, cần random fixture control token, không log cookies/headers/payload. Không có API mock allow identity. Mode lỗi gồm connection disconnect, stalled response, malformed JSON/body, và thay service credential để Auth thật từ chối. Health có thể forward bình thường để startup ready; operation fault chỉ áp dụng introspect. Tất cả control/barrier/fetch/socket có deadline và finally cleanup.

| Scenario | Injection và assertion |
| --- | --- |
| Tenant→Auth transport/timeout | Probe disconnect/stall introspect; Tenant trả 503 `AUTH_SERVICE_UNAVAILABLE`, không partial/empty/logout; Auth `/me` qua Kong vẫn hoạt động với session đó |
| Bad service credential / malformed Auth | Probe sửa credential để Auth thật trả invalid hoặc inject invalid body; Tenant trả 503 đúng `AUTH_SERVICE_CREDENTIAL_INVALID`/`AUTH_RESPONSE_INVALID`, không 401 |
| Auth service unavailable | Stop Auth riêng, giữ Tenant/Mongo chạy; Tenant read bằng cookie đã cấp phải 503 dependency, không 401. Auth gateway route lúc đó có upstream failure; restart Auth và verify cả session read/Tenant read recover |
| Tenant database command failure | Mongo fixture thêm `enableTestCommands=1`; Tenant URI có appName `gateway-tenant-service`. New fixture-only `mongo-fault.js` root-admin command bật `failCommand` cho `aggregate` của đúng appName, nonretryable error trong phase; disable trong finally. Auth `/me` vẫn 200; Tenant GET/HEAD trả dependency 503 rồi recover |
| Kong→Tenant outage | Stop Tenant riêng để kiểm connect failure, giữ Auth/Mongo sống. Với read timeout, fixture-only DB-less reload đổi **chỉ** new read service upstream sang stalling existing fault server. Assert 502/503/504, zero cookie, timeout bounded, retries=0/count delta=1; restart/restore production config trong finally |
| OPA unavailable | Stop OPA rồi chạy existing legacy probe 503, new valid Tenant read 200/unauthorized denial đúng scope. Restore OPA, legacy lại default deny 403. Không đổi policy/fail_open |
| Dependencies down + preflight | Trong Auth/DB faults, all-four OPTIONS vẫn 204/no data/no cookie; counter cho introspection không tăng do OPTIONS. DB failpoint không được biến preflight thành lookup |
| Committed changes | Logout thật qua Kong, revoke membership/drop enrollment/remove assignment/role downgrade trên fixture DB, rồi request kế tiếp phải phản ánh quyền hiện tại; restore fixture state khi test cần reuse |
| In-flight changes | Probe giữ **trước lần introspection thứ hai** của một request đã arm, runner đợi barrier rồi commit logout hoặc Tenant mutation, release để Auth thật kiểm/final Tenant snapshot chạy. Assert không trả rows/count/role cũ; request sau cũng bị deny |

Mongo root credential chỉ dùng trong `mongo`/bootstrap `exec` script, không truyền cho Auth/Tenant/runner và không đặt secret trên command line. Filter appName phải có static + runtime proof và luôn reset failpoint; không dùng whole-Mongo stop để tuyên bố Tenant DB fault riêng. Nếu pinned Mongo không hỗ trợ filter như dự kiến, dừng implementation phần đó để ghi alternative fixture mechanism trước khi thay, không nới quyền app.

Sau mỗi fault/race phase phải restore original Kong config, Tenant Auth URL, probe mode, failpoint và DB rows; có recovery success probe. Không chứng minh atomic transaction giữa Auth/Tenant hoặc hứa thu hồi bytes sau final check. Existing Auth rate/MFA/fault suite tiếp tục chạy đủ; reset/seed đúng fixture-owned rate rows để các phase 2B không làm lệch two-client rate assertions.

### 4.6 Evidence, CI và docs

Mở rộng `runGatewayIntegration()` orchestration với file runner/phase rõ ràng; giữ existing Auth phases. New phase names: `tenant-functional`, `tenant-http`, `tenant-races`, `tenant-opa-down`, `tenant-auth-faults`, `tenant-db-faults`, `tenant-upstream-faults` và recovery assertions trong mỗi phase. Sequence: config/parse → startup → existing Auth/role reads → HTTP/raw/query/header → revocation → OPA/fault/recovery → existing whole-Mongo-down cuối cùng → cleanup. Không đổi exported deployment validator semantics.

Report JSON ghi commit và working-tree state, image IDs/versions, completed/failed phase names, durations, cleanup status và exact project. FAIL/SKIP/BLOCKED không thành PASS; deadline fail vẫn phải viết sanitized evidence và cleanup. Prefix/project cleanup giữ tương thích `gateway-auth.yml`; kiểm container/network/volume còn lại theo exact project label sau normal run và một controlled failed phase. Thêm fixture-only env `GATEWAY_TEST_ABORT_AFTER_PHASE=tenant-functional` để chủ động throw sau phase đó, giữ finally chạy và exit nonzero; chỉ nhận known phase, không có mode skip/override assertion. CI normal không đặt biến này. Không dùng global Docker prune/down volume shared hoặc mở rộng thành công cụ fault injection production.

CI vẫn dùng `npm run test:gateway-auth`; static step bổ sung new config suite + existing operations/contract checks. Giữ `gateway-auth` job/check name và 25-minute deadline, chỉ chỉnh thời lượng khi có evidence cần thiết và ghi deviation. Auth workflow allowlist chỉ thêm exact fixture/helper/test paths đã định ở mục 5. Root npm test discover new `.test.js`; không kéo Docker vào root Node test. Không đổi branch protection hoặc trigger toàn bộ base branches để hỗ trợ local stack.

Docs ghi rõ direct-service vs configured gateway/real fixture vs browser/deployment; update đúng readiness chỗ Tenant/course, giữ các màn hình/capability khác. Generated cert/.env/password/key/cookie/raw DB không commit/upload. Artifacts chỉ lấy report/steps/sanitized logs đang allowlist; add redaction cho control token/DB creds mới và canary scan trước kết luận.

## 5. Files and components affected

Đây là allowlist implementation; small necessary helper/name deviation phải ghi handoff. Không sửa source ngoài bảng mà không có lý do và scope review.

| Path | Change | Task |
| --- | --- | --- |
| `infrastructure/gateway/kong/kong.yml` | New read service/bốn exact routes, không đổi entries cũ | T1 |
| `test/gateway-tenant-course-config.test.js` (new) | Route/fixture/raw-client/CI/secret/cleanup boundary checks cần thiết | T1–T6 |
| `test/operations-config.test.js` | Cross-entry route ownership regressions, giữ existing cases | T1 |
| `infrastructure/gateway/test/compose.yaml` | Tenant/env/health/networks, probe, contract mount, Mongo test-only option/mount | T2/T5 |
| `infrastructure/gateway/test/mongo-init.js` | Scoped Tenant DB user + kiểm roles/auth riêng | T2 |
| `infrastructure/gateway/test/mongo-fault.js` (new) | Controlled appName-scoped failpoint on/off, sanitized errors | T5 |
| `scripts/gateway-auth.mjs` | Sequential builds, Tenant credentials/env, phase orchestration/fault restore/evidence/cleanup | T2/T4/T5/T6 |
| `test/helpers/gateway-https-client.mjs` (new) | Raw request path, TLS/HTTPS cookie, bounded responses/deadlines, opt-in fault decoding | T3 |
| `test/gateway-tenant-course.e2e.mjs` (new) | Real DB fixtures/login, success/ACL/query/HTTP/path/revoke/fault/recovery matrix | T3–T5 |
| `test/gateway-tenant-course-auth-probe.mjs` (new) | Internal Auth forwarder/control/barrier/fault; never fake successful identity | T5 |
| `.github/workflows/gateway-auth.yml` | Static discovery và phase/evidence descriptions, existing cleanup/check name giữ | T6 |
| `.github/workflows/auth-features.yml` | Exact new paths vào dependency allowlist, không broad wildcard | T6 |
| `contracts/openapi/tenant-course.v1.yaml` | Gateway publication metadata/description sau runtime PASS, không schema/API change | T7 |
| `test/tenant-course-contract.test.js` | Assert marker mới, actual CI allowlist nhận paths 2B và reject unrelated | T6/T7 |
| `infrastructure/gateway/README.md` | Tenant read routes/authority, sequential commands, test/fault/cleanup/rollout limits | T7 |
| `services/tenant-service/README.md` | Configured gateway/direct behavior và evidence/limitations | T7 |
| `docs/engineering/frontend-api-map.md` | Metadata reads có gateway evidence; FE adapter/browser vẫn cần PR riêng | T7 |
| `docs/decisions/0002-public-tenant-course-read-boundary.md` | Append 2B configuration/evidence status; giữ approved authority/limits | T7 |
| Task Scout/Plan/handoff và `docs/reports/2026-12-11/2026-12-11-public-tenant-course-gateway-pr-2b-cook.md` | Import docs vào nhánh mới; task/commit/check evidence và handoff | T0/T7 |

Read-only regression inputs: Auth/Tenant production TypeScript, contracts/examples nghiệp vụ, existing `test/gateway-auth.e2e.mjs`, response decoder, contract helper, direct integration, OPA policy/plugin, production Compose/Dockerfiles, `.github/workflows/backend-operations.yml`, FE source, `package.json`/lockfile. Không cần thay các file này để hoàn thành design trên.

## 6. Ordered implementation tasks

Owner mọi task: Codex. Tất cả tasks/build/integration suites **tuần tự**, không multi-agent/coordination record. T1/T2/T3 cùng chạm static tests; T2/T5/T6 cùng chạm runner/Compose; T6/T7 cùng chạm contract test, vì vậy không chia edit song song.

| ID | Task | Files | Verify with | Expected | Depends on |
| --- | --- | --- | --- | --- | --- |
| T0 | Approve Plan, fetch/verify base, tạo branch/worktree 2B an toàn, copy docs, npm ci đúng lockfile; record PR #38 dependency | New worktree + task docs | V0; V1; V7 baseline static | Main được đối chiếu; reviewed 2A có trong local base; user work intact; baseline recorded | Explicit approval |
| T1 | Add four Kong routes + exact boundary/ownership config regressions | Kong config, new config test, operations config test | V2; V3 khi image build xong; diff review | GET/HEAD/OPTIONS HTTPS only, malformed/uppercase IDs không bị loại, entries cũ không đổi | T0 |
| T2 | Tenant real fixture/DB user/env/health, contract mount, sequential build và cleanup scaffold | Compose/bootstrap/script/new config test | V2; V3 startup + isolation probes | Auth/Tenant ready bằng app creds riêng, cross-DB deny, no published port/root runtime; Node/Kong build từng cái | T1 |
| T3 | Raw HTTPS client + real login/seed + all-four DTO/role/query cases | New client và Tenant E2E/config tests | V2; V4 functional/query phases | Success/empty/role/404/validation đúng contract, no raw/private fields, no mocked success | T2 |
| T4 | HTTP/header/conditional/raw-path matrix và ownership probes | Tenant E2E/client, runner | V4 HTTP/raw-path phases; V2 regression | Raw bytes không normalize trước test; auth/ACL/status/no-store/CORS/HEAD/query đúng; private/write paths không mở | T3 |
| T5 | Scoped Mongo failure, Auth probe/race barrier, independent dependency/OPA faults + recovery | New probe/Mongo fault script, Compose, runner/Tenant E2E/static tests | V5 fault/race phases; V3 OPA test | 401/404/503/proxy error đúng loại; no stale rows/count/role; failpoint/probe/config restored | T4 |
| T6 | CI discovery/scope, evidence/redaction/cleanup on success/failure | Two workflows, runner/config/contract tests | V2; V6 controlled failure/cleanup/secret scan; V7 | Tests propagate failure, exact allowlist không broadening; no leaked secret/resource | T5 |
| T7 | Complete relevant docs/marker/ADR và Cook handoff; prepare Test evidence | Contract metadata/test + README/API map/ADR/task docs | V2; V4–V7 final checks; V8 artifact/diff audit | Marker có actual runtime evidence; docs không overclaim FE/deploy; all AC traceable | T6 |

Meaningful checkpoint commits sau phần nhỏ đã verify (user đã yêu cầu commit nhiều lần xuyên task):

1. `docs(plan): record public Tenant gateway implementation plan` — T0 docs/approval/base.
2. `feat(gateway): route public tenant and course reads` — T1 routes/static boundary.
3. `test(gateway): add isolated Tenant runtime and database user` — T2 fixture/permission/build order.
4. `test(gateway): verify real-session tenant and course reads` — T3 success/role/query.
5. `test(gateway): enforce raw path and HTTP read boundaries` — T4 headers/path/conditional.
6. `test(gateway): verify live scope changes and dependency faults` — T5 race/fault/recovery; split Auth-probe và Mongo portion thành hai commits nếu cần.
7. `ci(gateway): enforce Tenant HTTPS regressions and cleanup` — T6 discovery/scope/evidence.
8. `docs(gateway): publish verified Tenant read handoff` — T7 metadata/docs/results.

Không commit một checkpoint có relevant checks còn fail chưa được giải thích; không tạo commit rỗng chỉ để tăng số lượng. Build/check chỉ lặp khi implementation change, failure hoặc concern mới yêu cầu. Formal Test/Review vẫn là stage user gọi tiếp theo.

## 7. Dependencies and prerequisites

- Approval này phải được ghi `APPROVED (by user, YYYY-MM-DD)` trước T0. Cook mở [cook SKILL.md](../../../.agents/skills/cook/SKILL.md), approved Plan, handoff và quy chuẩn Node. Backend/gateway-only scope không cần frontend specialist skill; nếu scope sang FE thì dừng lập Plan theo frontend workflow. Không áp dụng frontend skill chỉ vì tên task có FE handoff.
- Branch policy theo mục 4.1. User work ở checkout gốc không phải file để dọn. Auth/2A remote head drift phải được verify; không gộp PR #37 local-auth.
- Docker Engine/Compose + OpenSSL SAN và network/image registry reachable; local resource còn đủ. Docker/registry fail là BLOCKED/FAIL có lý do, không skip thành successful integration. Không pull image mới chỉ để né pinned version lỗi.
- Dependency mới: **none**. Node image/npm lockfile/Kong/OPA/Mongo pins reuse; không thêm root package scripts. `yaml`, `mongoose`, `argon2`, contract helper đã có.
- Fixture-only admin command permission thuộc bootstrap; root secret không vào runtime. Private control key chỉ ở probe/runner/host fixture cần dùng; không expose trong browser/gateway routes.
- Main publication phụ thuộc #38 và current CI disposition. Inherited Chat Python failures vẫn report riêng; không tự phát thông điệp cho owner, đổi CI protection hay merge #38.
- Timings là test deadlines, không SLA: server public budget 8s, Auth 3s/call; Kong 3s connect/10s read/write; test request bound không quá 20s, barrier/control có timeout riêng. Restore/recovery waits hữu hạn. Không sleep không giới hạn hoặc spin.

## 8. Testing and verification strategy

Các command npm/git/docker dưới đã có. New test files, phases và fixture Mongo script là **planned additions**, chưa chạy được trước task tạo chúng; không ghi PASS ở Plan. Không dùng command của script tương lai chưa đặt tên. Logs vào `.test-data` ignored, chỉ allowlisted sanitized evidence publish khi có request.

| Check | Exact command / cách kiểm | Expected / scope |
| --- | --- | --- |
| V0 Git/base | `git status --short --branch`, `git worktree list`, `git log -5 --oneline`, `git ls-remote origin refs/heads/main refs/heads/feat/public-tenant-course-contract`, `gh pr view 38 --json state,mergedAt,mergeCommit,headRefOid,baseRefOid,statusCheckRollup`; trong Cook mới `git fetch origin`, ancestry/diff checks theo mục 4.1 | Evidence fresh base/dependency và no user-work loss. Publication diff chỉ 2B sau main có 2A |
| V1 dependencies/build | `npm ci`; khi cần focused build chạy từng lệnh `npm run build --workspace @saas/common`, rồi `@saas/http`, `@saas/auth-service`, `@saas/tenant-service` | Đúng lockfile/no dependency delta. Từng service/workspace một, không chạy song song Docker |
| V2 static/schema/scope | Existing `node --test test/gateway-auth-config.test.js test/operations-config.test.js test/tenant-course-contract.test.js`; sau T1 thêm `node --test test/gateway-tenant-course-config.test.js` | Exact routes/methods/services/fixtures; contract refs/examples còn đúng; execute actual CI scope logic accepts all planned paths, rejects unrelated Tenant/OPA/security changes |
| V3 Docker/config/OPA | `npm run gateway:auth:check`; `openssl version`; runner dùng `docker compose ... config --quiet`, `build auth-service`, rồi `build kong`, `run --rm --no-deps kong kong config parse /etc/kong/kong.yml`; OPA via `run --rm --no-deps opa test /policies` với command image đã có | Không host OPA CLI vẫn kiểm policy bằng pinned image; parse/startup/cross-DB permission pass. Compose arguments project/env/file do fixture tạo, không trỏ shared environment |
| V4 real HTTPS functional | `npm run test:gateway-auth` sau T3/T4; runner gọi existing Auth suite + planned `node /app/test/gateway-tenant-course.e2e.mjs <phase>` qua isolated Compose runner | All-four payload/role/query/path/HTTP/conditional và existing Auth rate/MFA/TLS tests pass, response schema strict, no private data |
| V5 fault/race | Cùng `npm run test:gateway-auth`, planned fault/race phases do runner chạy, OPA stop/start, Mongo fixture on/off và safe Kong reload được orchestrate tuần tự | Distinct fault matrix mục 4.5, barrier chứng minh interleaving, recovery và no stale successful output; OPTIONS độc lập deps |
| V6 resource/evidence | Normal fixture run + planned `GATEWAY_TEST_ABORT_AFTER_PHASE=tenant-functional npm run test:gateway-auth` cho controlled failure, không đổi assertion; `docker ps -a`, `docker network ls`, `docker volume ls` lọc exact `com.docker.compose.project` bằng project report. Scan known generated secrets/cookies/canaries trong logs/report và actual artifact allowlist | Controlled run phải nonzero/FAIL; exact owned resources hết sau cleanup; no raw secret. Không upload env/key/raw DB, không xóa project khác |
| V7 regression | `npm test` (đã build Node tuần tự); tiếp theo `npm run typecheck`; focused Node operations `node --import tsx --test --test-concurrency=1 --test-name-pattern='reporting policy|personal library context|dashboard composes|management reference' test/operations.integration.ts` | Required Node/direct/legacy/reporting regression PASS trên final implementation; không cần build lại ngay trước npm test. Full Python/Java Operations khác scope, remote status ghi riêng |
| V8 scope/docs | `git diff --check`, `git status --short --branch`, `git diff --stat`, `git diff --cached --stat`, `git diff <recorded-2B-base>...HEAD`; verify task links/metadata/evidence/secret scan | Only section 5 changes, 12 AC có evidence, actual base/head tracked, no code outside scope or false live claim |

Mỗi runtime report ghi phases đã chạy/chưa chạy; không chỉ dựa count tổng. Nếu dùng reduced phase run trong checkpoint, final required full suite vẫn phải chạy một lần ở final code. CI sau user publish phải chạy đúng head; distinguish workflow checkout head vs PR merge commit như Operations hiện tại. New code/AC failure ⇒ FAIL; environment missing ⇒ BLOCKED; coverage thiếu ⇒ PARTIAL. Không gọi 2B verified gateway khi V4/V5 chưa pass.

| Acceptance criterion (mục 10) | Check và evidence | Level |
| --- | --- | --- |
| AC1 Base/dependency | V0 + V8; commit/base/PR38 record, new worktree, incremental commits, prepublication diff | Git/process |
| AC2 Exact routing | V2 + V3 + V4: four HTTPS methods/shapes, uppercase/malformed ID, no write/private/prefix/suffix routing | Static + real gateway |
| AC3 Raw path/query | V4: raw client paths/duplicate queries/encoding/canonical owner matrix, no client normalization | Real gateway |
| AC4 Contract/data | V2 + V4 + V7: schema projection/strict keys, filtered pagination/search/NUL and no canary/private leak | Contract + real services |
| AC5 Current ACL | V4 + V5 + V7: roles/tenants/enrollment/assignment/status, committed/in-flight revoke, no header authority/stale data | Real Auth/Tenant/Mongo |
| AC6 HTTP semantics | V4 + V5: all-four GET/HEAD/OPTIONS, cookie/CORS/no-store/validators/body/method rules, preflight faults | HTTPS integration |
| AC7 Fault classification | V5: Auth credential/protocol/transport, Tenant DB appName failure, proxy connect/timeout, recover | Fault integration |
| AC8 OPA/compatibility | V2 + V3 + V4 + V5 + V7: legacy403/OPA503, new scope rules, Auth/dashboard/doc ownership, unchanged plugin/policy | Static + HTTP + regression |
| AC9 Fixture isolation | V2 + V3 + V6: distinct DB creds/cross-DB deny/private networks/no root/ports, contract/CA mounts | Config + runtime |
| AC10 Resource/evidence | V3 + V5 + V6: sequential image builds, bounded waits/bytes/no retries/barrier cleanup, normal/failure cleanup and secret scan | Runtime + evidence audit |
| AC11 Regression/CI | V2 + V7 + V8; existing Auth and new suite in V4, scoped CI discovery/failure propagation; actual remote status after publication | Node + pipeline + remote |
| AC12 Handoff/readiness | V2 + V8; marker/docs reference actual V4/V5 report; FE/browser/deployment gate explicit | Documentation + contract |

Mapping với approved Brainstorm: original AC9 → AC2/AC3; AC10 → AC5/AC6/AC7/AC8; AC11 → AC9/AC10; AC12 → AC1/AC11/AC12. Original 2A AC1–AC8 tiếp tục bằng V7 và selected real gateway assertions AC4–AC8, không đổi schema/authority.

## 9. Risks and mitigations

| Risk | Mitigation / stop condition |
| --- | --- |
| Main chưa chứa 2A, stack diff/CI dễ bị mô tả sai | Approved conditional branch policy mục 4.1; local stack làm được, publication gate main có 2A; không auto merge |
| Kong canonicalizes path trước matcher/upstream | Raw target tests, owner/ACL canaries và exact status theo từng case; không suy từ JS regex hoặc nới tests chung 4xx |
| Malformed course segment nhầm suffix; new route nuốt dashboard | Operation-shape matrix, dashboard FEATURE_DISABLED probe và static entry preservation |
| Fault injector che missing production success | Positive phases direct real Auth/Tenant; probe chỉ dùng fault/race và forward Auth thật, không fake success |
| Mongo failpoint tác động Auth hoặc leak admin creds | appName scope + Auth/me200 chứng minh, root chỉ bootstrap exec, disable finally; không broad role/test command ở production |
| In-flight tests flaky/chỉ dùng sleep | Explicit second-introspection barrier, commit before release, deadlines/counters/recovery; giữ cross-service final-check limit |
| OOM hoặc image build trùng | Một Node image reuse Auth/Tenant, build Node/Kong từng lệnh; integration chạy tuần tự; không build Java/Python/FE |
| Test failure/interruption để lại data/secret/resource | Finally restore + exact-project down và CI fallback, normal + controlled failure cleanup proof, redact known secrets, không Docker prune |
| CI broaden hoặc required check bị mất | Giữ job/check name/base trigger, exact path allowlist, execute deny regression; unrelated Python failures vẫn report |
| Docs dùng configured thay deployed hoặc browser tested | Marker `configured-pr-2b`, evidence head/phase explicit, FE flag untouched, actual remote result riêng |

Optional improvements tách khỏi required scope: tighten delayed-Mongo timing assertion S1 của Review 2A; hợp nhất hai HTTPS clients nếu sau này có duplication thực sự; production Node22/24/26 alignment, perf/scale benchmark, broad docs cleanup. Không lén thêm các mục này vào 2B.

## 10. Acceptance criteria

- [ ] AC1: Local base gồm reviewed 2A + main đã đối chiếu, branch/worktree riêng, user work intact, checkpoint commits nhỏ; trước PR vào main xác minh 2A đã merged và diff chỉ 2B.
- [ ] AC2: Bốn read shapes exact GET/HEAD/OPTIONS chỉ HTTPS, strip_path false, retries0/timeouts hữu hạn; valid uppercase/malformed IDs xử lý đúng; không expose writes/private/extra operations hoặc đụng route cũ.
- [ ] AC3: Raw path/encoded/canonicalization và duplicate/unknown/operator query probes gửi nguyên target; status/owner/ACL được verify từng case, không false pass từ client normalization.
- [ ] AC4: Bốn response schema/DTO/envelope, search/filter/count/order/page và empty semantics bảo toàn; không Mongo/private/canary leak, IDs lowercase/timestamps UTC.
- [ ] AC5: Auth/Tenant sở hữu quyền; role/tenant/course/status/enrollment/assignment và platform admin matrix đúng; spoof headers/body không cấp quyền; committed và deterministic in-flight revoke không trả data/count/role cũ tại final check.
- [ ] AC6: Cookie do Auth thật cấp qua HTTPS, reads/errors/preflight không cấp/clear cookie; allowed credentialed CORS/no-store/HEAD/conditional validators đúng; OPTIONS không phụ thuộc Auth/DB; gateway write denial khác direct405 rõ.
- [ ] AC7: Session invalid401, scope404, Auth/Tenant dependency503 và Kong502/503/504 phân biệt; independent faults/recovery chứng minh không empty/partial/logout giả, resource bounded.
- [ ] AC8: Legacy OPA deny403/fail-closed503 còn nguyên; OPA down không cho phép scope thiếu hoặc chặn public reads hợp lệ; existing Auth/dashboard/documents ownership và relevant regression giữ.
- [ ] AC9: Fixture riêng project/network/volume/DB users; cross-DB deny thực; runtime không root credential/no public ports; TLS CA verify, contract mount readonly.
- [ ] AC10: Build từng image/workspace, một Node image reuse; test/network/barrier/bytes/deadlines hữu hạn, no gateway retries; normal + controlled failed run cleanup đúng project, logs/artifacts không chứa secret.
- [ ] AC11: Root Node/typecheck/targeted operations và full existing/new gateway suite PASS; static/schema/CI exact allowlist/failure propagation đủ. Remote CI chỉ ghi khi đã chạy, inherited failures không bị giấu/bypass.
- [ ] AC12: Contract marker/README/ADR/API map và handoff phản ánh exact runtime evidence/head; chưa tuyên bố FE/browser/deploy/Chat/upload ready từ metadata hoặc HTTP tests.

Cook/Test ghi từng AC pass/fail/blocked theo evidence; chưa đánh checkbox trong Plan vì implementation chưa bắt đầu. AC1 publication subgate và remote CI portion chỉ hoàn tất khi đã được user cho phép publish; không ngăn local Cook/Test nhưng phải ghi outstanding rõ, không tuyên bố merge-ready khi chưa xong.

## 11. Rollback or recovery

- Chưa publish: giữ commit nhỏ để revert đúng task cần sửa trên nhánh 2B; không reset user work hoặc đổi nhánh 2A. Nếu merge main conflict material, giữ diff và quay lại Plan phần liên quan.
- Gateway config rollback sau review/authorization: revert **new read service/routes**, giữ Auth/dashboard/document entries và legacy OPA. Không rewrite tới admin, bật fail_open, trust-all hoặc thay cookie/CORS policy để duy trì UI.
- Fixture fault recovery: release/reset barrier, disable Mongo failpoint, restore original Kong config, Tenant AUTH_SERVICE_URL và rows, chờ readiness rồi verify success/legacy denial. Nếu recovery fail thì suite FAIL, không tiếp tục positive với corrupted state.
- Runner finally/CI cleanup dùng đúng generated env/project/compose file, `down --volumes --remove-orphans --timeout 10` chỉ cho project đã tạo. Không down/prune network/volume môi trường thật hoặc đọc user `.env`.
- Logs/report có secret thì không upload/commit; sửa redaction và chạy lại relevant evidence. Không đổi shared/personal credentials vì fixture-generated secret được cô lập.
- Không có production migration/data rollback trong scope. Nếu phát sinh deploy hoặc real DB change thì cần request/plan riêng.

## 12. Completion checklist

- [x] User duyệt Plan; Status APPROVED/date/approver trong Plan và handoff trước Cook.
- [ ] T0–T7 hoàn tất hoặc outstanding được ghi rõ và chấp thuận; actual base/head/dependency recorded.
- [ ] Bốn routes + real Tenant fixture/HTTP/raw/race/fault cases đã chạy, no mocked success claim.
- [ ] Normal/failed fixture cleanup và secret scan có evidence; build/service checks tuần tự.
- [ ] Root regression/typecheck/config/contract/existing Auth gateway tests PASS; remote/inherited failure limits rõ.
- [ ] AC1–AC12 mapping được `$test` verify; `$review` kiểm actual diff và ghi quyết định riêng.
- [ ] Marker/docs/examples liên quan/handoff đúng final evidence; không schema/migration/dependency/FE/security policy scope creep.
- [ ] Trước publication: fresh main có PR2A, diff chỉ2B, recheck affected tests; push/PR/merge/deploy không tự thực hiện trong Cook.

**Next:** người dùng duyệt Plan rồi gọi `$cook`, hoặc yêu cầu sửa Plan. Không bắt đầu implementation chỉ từ request lập Plan này.
