# Scout: PR 2B — public Tenant/course gateway và HTTPS integration

- Task ID: `2026-12-11-public-tenant-course-gateway-pr-2b`.
- Ngày khảo sát: 2026-12-11, Asia/Ho_Chi_Minh; remote checkpoint cuối trước khi ghi: `2026-12-11T21:25:42+07:00`.
- Status: **DONE cho Scout; chưa có Plan/Cook/Test/Review PR 2B**.
- Nhãn: **Verified** = có source/contract/command/remote evidence được dẫn; **Assumption** = hướng triển khai đề xuất; **Unknown** = chưa được kiểm chứng. Các bảng evidence bên dưới đều là Verified, trừ hàng ghi nhãn khác.
- Handoff: [PR 2B](../../handoffs/2026-12-11-public-tenant-course-gateway-pr-2b.md).

## 1. Request and scope as understood

**Verified — yêu cầu hiện tại:**

> `$scout sang phần 2B`

**Verified — yêu cầu xuyên suốt:** sync main GitHub trước implementation, chia PR riêng, commit sau các phần nhỏ hoàn tất, build từng service/image một để tránh OOM. Nguồn: hội thoại; `docs/handoffs/2026-12-11-public-tenant-course-contract.md:19`; Brainstorm trước mục Recommendation/AC12.

**Verified — phạm vi 2B đã được tách trong hướng A:** đưa bốn read paths của PR 2A qua Kong HTTPS; bổ sung Tenant thật, DB credential riêng và positive/negative/fault HTTPS integration. Quyền thuộc Auth introspection + Tenant ACL; legacy OPA tiếp tục deny/fail-closed. Nguồn: `docs/decisions/0002-public-tenant-course-read-boundary.md:17`; `docs/plans/2026-12-11/public-tenant-course-pr-2a.md:210`; Brainstorm trước P5 và AC9–AC11.

**Verified — giới hạn stage:** đọc `AGENTS.md`, `.agents/skills/scout/SKILL.md`, workflow và handoff template. Scout chỉ ghi report/handoff này, không sửa source/config/contract/test, fetch, checkout, tạo branch, install, build, khởi động fixture, commit, push, merge hoặc tạo PR. Không có nested `AGENTS.md` trong live tree đã tìm bằng `rg --files --hidden -g AGENTS.md`.

**Assumption — phạm vi tiếp theo:** 2B không cần CRUD, schema/index migration, thay Auth policy, mở OPA diện rộng, FE adapter/UI hoặc build Chat/Document/AI. Nếu phát hiện nhu cầu đó trong Plan/Cook, phải ghi thành scope mới; không suy quyền Chat/upload từ metadata course.

## 2. Project overview, limited to this task

| Verified finding | Evidence |
| --- | --- |
| Root npm workspaces là `packages/*`, `services/*`; build/typecheck/test root phục vụ Node. FE có manifest riêng ngoài root workspaces. | `package.json`; `apps/web/package.json` |
| Auth/Tenant chạy Express/TypeScript/Mongoose; Tenant gọi Auth qua `/internal/auth/introspect`, không truy vấn Auth DB. Public read dùng session cookie `tokenAdmin`. | `services/tenant-service/helpers/auth.helper.ts`; `contracts/openapi/tenant-course.v1.yaml:277` |
| Public read router mount trước parser/CORS legacy; chỉ nhận bốn exact shapes. HEAD cùng auth/ACL; OPTIONS không lookup session/resource; unsupported method trực tiếp trả 405. | `services/tenant-service/index.ts:31`; `routes/public-tenant-course.route.ts`; `middlewares/public-tenant-course.middleware.ts` |
| Kong DB-less dùng `traditional_compatible`, TLS, custom OPA plugin. Auth/dashboard/operations có route riêng; legacy `/api/tenants` vẫn gắn OPA. | `infrastructure/gateway/compose.yaml`; `infrastructure/gateway/kong/kong.yml` |
| Live tree đã có React/Vite frontend và Auth adapter; Tenant/course workspace vẫn là demo theo API map. | `apps/web/package.json`; `apps/web/src/features/auth/config/authConfig.ts`; `docs/engineering/frontend-api-map.md:16` |
| Các mô tả “apps/web empty”, “chỉ service skeleton”, “chưa có Docker local/remote CI” ở discovery/README cũ không còn mô tả đúng toàn bộ hiện trạng. | Đối chiếu `AGENTS.md`, `docs/engineering/frontend-skill-discovery.md`, `infrastructure/gateway/README.md` với live manifests, Docker version và CI ở mục 3/6 |

**Verified:** ownership/service boundary và quy chuẩn Node vẫn áp dụng: DTO/validation ở HTTP boundary, business rule tại Tenant, repository chỉ đọc DB service mình; dùng response envelope chung cho bốn read mới. Nguồn: `docs/architecture/service-boundaries.md`; `docs/development/coding-conventions.md`; ADR 0002. Các mô tả Identity sẽ làm Auth hoặc OPA áp dụng cho mọi API trong tài liệu kiến trúc cũ phải đọc cùng ADR 0002 và source hiện hành.

**Verified:** không có `docs/README.md`; entry workflow là `docs/workflow/README.md`, skill index ở `.agents/skills/README.md`. Root README, manifests, architecture liên quan và contract được kiểm tra thay vì coi handbook là implementation.

## 3. Git state, including the base commit

### Local và remote checkpoint

| Verified item | Result / command |
| --- | --- |
| Worktree khảo sát | `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-tenant-course` |
| Branch / HEAD | `feat/public-tenant-course-contract` / `615b861ce0732df14193b18dfb12e6e5bb7dcfa5` (`git rev-parse HEAD`) |
| Working tree lúc bắt đầu | Clean, không tracked/staged/untracked delta (`git status --short --branch`) |
| Live GitHub main | `a5002d234f6655d39a2832fe1c40eac4e713825f` (`git ls-remote origin refs/heads/main`, kiểm tra nhiều lần trong stage) |
| Cached `origin/main` | Cùng SHA live ở checkpoint này; không chỉ dựa vào cache (`git rev-parse origin/main`) |
| Remote branch 2A | `615b861ce0732df14193b18dfb12e6e5bb7dcfa5`, khớp local (`git ls-remote`) |
| Merge base / số commit 2A | `a5002d2`, 17 commits (`git merge-base origin/main HEAD`; `git rev-list --count origin/main..HEAD`) |
| Checkout gốc | `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh`, local `main` tại `365ca45a34c609962f05836fb3ecd0b0118258b4`, behind cached main 60 commits; không tracked/staged diff nhưng có untracked user work |

**Verified:** đã chạy đủ `git status --short --branch`, `git branch -vv`, `git log -10 --oneline`, `git worktree list`. Mười commit cuối đi từ `615b861` đến `531c003`, gồm Review APPROVE, Test, hai fixes cache-validator/NUL và các checkpoint 2A. Main gần nhất là merge PR #34 Chat observability (`a5002d2`). Nguồn: output các lệnh trên.

**Verified:** checkout gốc có `.aws`, `apps/web/test-results/`, nhiều `docs/*`, `thanh_assignment/` untracked. Các worktree `-local-auth`, `-bt3`, `-fe-api-errors`, `-fe-auth-pr`, `-fe-auth-session` và worktree tạm vẫn tồn tại trong danh sách. Không đọc nội dung `.aws`, không reset/stash/clean/prune hay đổi branch/worktree nào.

**Verified:** Scout chỉ đối chiếu remote read-only, **chưa sync/fetch checkout**. Bước Cook sau phải refresh main lại. Hiện chưa có branch/worktree riêng cho 2B; hai artifact Scout được giữ uncommitted trong worktree 2A sạch ban đầu để không ghi lên checkout gốc chứa user work.

### PR 2A và remote CI

**Verified:** [PR #38](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/38) OPEN, chưa merge, head `615b861`, base `main/a5002d2`, `mergeable=MERGEABLE`, `mergeStateStatus=BLOCKED`. Nguồn: `gh pr view 38 --json state,headRefOid,baseRefOid,mergeStateStatus,mergeable,statusCheckRollup,url`.

| Check hiện tại của PR #38 | Verified result |
| --- | --- |
| Auth and Actor Session dependency | **SUCCESS**, [run 48793710613](https://github.com/doandinhlinh25/thanh-tam-tam-linh/actions/runs/48793710613), exact-head checkout theo workflow |
| Gateway Auth HTTPS integration | **SUCCESS**, [run 48793710669](https://github.com/doandinhlinh25/thanh-tam-tam-linh/actions/runs/48793710669), existing Auth fixture; chưa phải Tenant/course 2B |
| Backend operations native API and Mongo regressions | **FAILURE**, [run 48793710736](https://github.com/doandinhlinh25/thanh-tam-tam-linh/actions/runs/48793710736); bốn Node operations subtests PASS, Python native subtask FAIL |

**Verified — đã đọc sâu lỗi Operations:** `gh run view 48793710736 --log-failed` và artifact `backend-operations-48793710736-1` (ID `16527535836`) qua API. ZIP chỉ đọc trong memory, không download ra filesystem. `ci-operations/head.txt` là temporary PR merge SHA `ecd0f23010730f8ff9fcd88e4fc53f1dbaccaac1`; không gắn nhầm kết quả này cho exact-head checkout. `operations-python-native.log` ghi **523 passed, 2 failed, 2 skipped**:

1. `tests/unit/test_actor_delegation.py::test_cancellation_after_issue_before_retrieval_has_no_retrieval_side_effect`: `retrieval_calls` đã là `['called']`, expected `[]` (`services/chat-service/tests/unit/test_actor_delegation.py:268`).
2. `tests/contract/test_retrieval_contract.py::test_retrieval_contract_is_pinned_canonical_blob`: expected SHA-256 `9aadee…cacaf8`, actual `9c6c50…50233b` (`services/chat-service/tests/contract/test_retrieval_contract.py:8`).

**Verified:** `git diff --exit-code origin/main HEAD -- services/chat-service contracts/openapi/retrieval.v1.yaml` trả **0**, không diff. Hai lỗi nằm trong phần được kế thừa từ main, không phải file 2A vừa sửa. Python fail khiến Java native subtask sau nó chưa chạy trong bước Operations này (`test/operations.integration.ts:229`). Auth workflow có Java regression riêng đã SUCCESS, không đồng nghĩa native Operations Java đã PASS.

**Unknown:** chưa rerun Python trên fresh main trong Scout; chưa kết luận mọi yếu tố timing/root cause của cancellation test. `gh run list --workflow backend-operations.yml --branch main --limit 3 ...` trả `[]`. Không bỏ test, đổi expected hash hoặc sửa Chat/Retrieval trong stage này.

**Dependency cho 2B:** main hiện **chưa chứa PR 2A**. Plan có thể soạn ngay, nhưng trước Cook phải chọn rõ: main mới đã merge 2A, hoặc stack có dependency ghi minh bạch. Không tự merge #38. Nếu stacked PR dùng base là branch 2A, cả ba workflow hiện chỉ nhận `pull_request.branches: [main]`; không mặc nhiên có CI cho stacked base. Nguồn: ba workflow trong `.github/workflows/`.

## 4. Relevant files and modules

| Verified path | Vai trò và liên quan 2B |
| --- | --- |
| `contracts/openapi/tenant-course.v1.yaml` + `contracts/examples/tenant-course.v1.json` | Bốn GET/HEAD/OPTIONS, cookie, DTO/errors/query. Marker cuối file vẫn `pending-pr-2b`. |
| `services/tenant-service/routes/public-tenant-course.route.ts` | Exact shape/strict case/trailing slash, method boundary; cần Kong tương thích, không dùng blanket prefix. |
| `services/tenant-service/middlewares/public-tenant-course.middleware.ts` | Một nguồn CORS/no-store, bỏ cache validators cho GET/HEAD; không cấp cookie. |
| `services/tenant-service/services/public-tenant-course.service.ts`, `repositories/public-tenant-course.repository.ts` | Auth hai lần + final Tenant snapshot; 8s request budget, 3s/Auth call; chỉ Tenant DB. |
| `services/tenant-service/index.ts`, `config/database.ts`, `.env.example` | Startup env, replica set/model indexes, readiness phụ thuộc Auth; fixture Tenant cần env/healthcheck đúng. |
| `infrastructure/gateway/kong/kong.yml` | Chưa có bốn read paths. Có exact Auth/dashboard/document/feedback; legacy OPA services riêng. |
| `infrastructure/gateway/compose.yaml`, `.env.example`, `kong/Dockerfile` | TLS, exact proxy peer, local Admin binding, pinned Kong/OPA images, custom plugin. |
| `infrastructure/gateway/test/compose.yaml` | Isolated Auth/Kong/OPA/Mongo/fault/runner/client2; chưa có Tenant service/env/database credential. |
| `infrastructure/gateway/test/mongo-init.js` | Replica set bootstrap và app credential chỉ cho `auth_gateway`; chưa tạo Tenant DB user. |
| `scripts/gateway-auth.mjs` | Random project/secrets/network, build/start/phases/fault/cleanup/evidence; đang build Auth/Kong trong một lệnh. |
| `test/gateway-auth.e2e.mjs`, `test/gateway-auth-response.mjs` | HTTPS CA, Cookie/Origin, Auth tests, OPA/connect/timeout/Mongo faults, bounded decoder; helper hiện chuẩn hóa URL. |
| `test/gateway-auth-config.test.js`, `test/operations-config.test.js` | Existing route/topology/OPA/isolation/pipeline checks; không phải real Kong matcher proof. |
| `.github/workflows/gateway-auth.yml`, `auth-features.yml`, `backend-operations.yml` | Docker CI, exact scope allowlist, Node regression và cross-language baseline; cleanup/artifact paths cần giữ phù hợp. |
| `infrastructure/sandbox/Node.Dockerfile` | Fixture image build toàn bộ Node workspaces một lần, có Auth/Tenant dist; không COPY `contracts/` hay `test/`. |
| `test/tenant-course.integration.ts`, `test/helpers/tenant-course-contract.cjs` | Direct real Auth/Tenant/Mongo role/revocation/fault assertions có thể tham khảo; helper cần đọc contract từ `contracts/`. |
| ADR 0002, Tenant README, gateway README, `docs/engineering/frontend-api-map.md` | Approved boundary và các nhãn direct/gateway/browser readiness cần cập nhật theo evidence sau 2B. |

**Verified:** README/workflow source và các file gateway trên đã được đọc, không chỉ tìm tên. OpenAPI đã được đọc để đối chiếu method/status/query/ID semantics; không coi các examples là deployed endpoints.

## 5. Existing implementation and conventions to follow

### HTTP và quyền đã có ở 2A

**Verified — contract/source:**

| Shape | Payload dưới shared `data` |
| --- | --- |
| `/api/v1/tenants` | `{tenants, pagination}` |
| `/api/v1/tenants/{tenantId}` | `{tenant}` |
| `/api/v1/tenants/{tenantId}/courses` | `{courses, pagination}` |
| `/api/v1/tenants/{tenantId}/courses/{courseId}` | `{course}` |

**Verified:** GET/HEAD xác thực trước validation; IDs nhận 24 hex có uppercase, output lowercase. Tenant active + membership active; owner/admin đọc các course status chưa deleted, lecturer/student chỉ active được assigned/enrolled. Scoped denial/absence cùng 404; thiếu/invalid session 401; Auth credential/protocol/network hoặc Tenant DB lỗi là 503, không phải empty list/logout. Nguồn: OpenAPI, public request/service/repository/response/helper và `test/tenant-course.integration.ts`.

**Verified:** strict raw query giữ duplicate/unknown key errors; search literal hỗ trợ NUL đã escape an toàn cho BSON. No-store GET/HEAD bỏ `If-None-Match`/`If-Modified-Since` để giữ verified status 200; legacy unaffected. OPTIONS có thể trả 204 không CORS grant cho origin không được phép; CORS không thay auth/ACL. Nguồn: public DTO/middleware/repository, direct HTTP regressions và Review fixes report 2A.

### Gateway boundary và fixture gap

| Verified hiện trạng | Hệ quả cần giải quyết trong 2B (Assumption/recommendation) |
| --- | --- |
| Exact dashboard/Auth services đã dùng HTTPS, `strip_path:false`, finite upstream timeouts, `retries:0`. | Reuse pattern service entry riêng cho bốn reads; Tenant budget 8s nằm trong upstream read timeout phù hợp. Không gắn OPA deny-all vào entry mới theo ADR. |
| Tenant handler nhận segment shape rồi validate ID; dashboard/doc routes cũ dùng ID regex hẹp hơn. | Không copy `[a-f0-9]{24}` cho mọi read route mới: malformed ID hợp lệ về shape phải tới Tenant validator, uppercase ID không bị gateway loại. |
| Direct unsupported method là 405 nhưng Kong chưa có route mới. | Gateway chỉ route GET/HEAD/OPTIONS; write method dự kiến no-route, không forward để nhận direct 405. Test/docs phải phân biệt hai boundary. |
| `test/gateway-auth.e2e.mjs:20` gọi `new URL(path, base)`. Read-only Node probe cho thấy `%2e%2e`/`..` segments bị rút gọn trước request. | Bổ sung raw request-target probe với TLS CA/servername đúng; không dùng chỉ helper hiện tại để chứng minh encoded traversal. Chưa biết actual Kong normalization cho mọi case cho tới real E2E. |
| Existing Mongo fixture chỉ có Auth app account. | Tạo Tenant app account scoped riêng `tenant_gateway`; runtime Tenant không dùng root/Auth credential. Test cross-DB denial và readiness/transaction thật. |
| Một Mongo replica set dùng chung cho fixture; dừng toàn Mongo sẽ tác động Auth và Tenant cùng lúc. | Muốn chứng minh riêng Tenant DB failure phải inject tại Tenant credential/connection hoặc ranh giới fixture riêng; whole-Mongo down không chứng minh phân loại hai outage độc lập. |
| Fixture Node image đã có cả Auth/Tenant build; runner bind mount `test/`, chưa mount `contracts/`. | Có thể reuse shared Node image, tránh build trùng; thêm fixture-only read-only contract mount nếu dùng helper schema. Không cần build Java/Python/FE image. |
| `scripts/gateway-auth.mjs:102` dùng `docker(["build", "auth-service", "kong"])`. | Tách build từng image/service thành từng lệnh tuần tự; không dùng build toàn stack song song. |
| Existing faults reload fixture-only Kong upstream rồi restore original config; success Auth tests dùng production routes mount nguyên trạng. | Positive Tenant/course E2E cũng phải dùng production config + Auth/Tenant thật. Fault doubles chỉ chứng minh lỗi; không tính mocked success thành E2E. |
| Service đọc không phát cookie; Auth login mới phát Secure/HttpOnly/SameSite cookie. | Login thật qua Kong, dùng cookie đó đọc Tenant; verify no Set-Cookie từ reads/preflight/errors. HTTP integration chưa phải browser SameSite enforcement. |

**Verified — probe nguyên đường dẫn:**

```text
new URL('/api/v1/tenants/%2e%2e/%2e%2e/internal/auth/introspect', origin).pathname
  => /api/internal/auth/introspect
new URL('/api/v1/tenants/x/courses/../private', origin).pathname
  => /api/v1/tenants/x/private
new URL('/api/v1/tenants/x%2Fy/courses', origin).pathname
  => /api/v1/tenants/x%2Fy/courses
```

**Assumption — cần Plan/Test phủ:** all-four success/HEAD/preflight/errors; invalid/uppercase IDs; raw encoded slash/dot/double encoding/trailing slash/prefix/suffix/method matrix; query/filter/conditional validators xuyên gateway; multi-tenant/role/forged headers và committed revoke; Auth/Tenant/OPA outages độc lập; request timeout/no retry; resource/log cleanup. Route ownership của Auth/dashboard/documents phải giữ nguyên, không nhận nhầm qua Tenant read entry. Không cần dựng Chat/Document service để chứng minh static route ownership, nhưng cũng không tuyên bố toàn bộ existing operations runtime đã PASS.

## 6. Commands available and baseline results

### Verified commands từ manifests/workflows

| Command | Vai trò / giới hạn |
| --- | --- |
| `npm run build`, `npm run typecheck`, `npm test` | Node workspaces; npm test gồm build + shared/static/platform/Auth/actor/public Tenant suites. Không bao gồm FE hoặc Docker HTTPS suite. |
| `npm run build --workspace @saas/common`, `@saas/http`, `@saas/auth-service`, `@saas/tenant-service` | Build targeted theo thứ tự dependency, mỗi workspace một lệnh. Không chạy trong Scout. |
| `npm run test:tenant-course` | Public unit → real Mongo → direct real Auth/Tenant integration, tuần tự. |
| `npm run gateway:auth:check` | Docker/Compose prerequisite check; không khởi động fixture. `--deployment --env-file ...` kiểm thêm env/TLS deployment. |
| `npm run test:gateway-auth` | Existing full real Kong/Auth HTTPS fixture; sẽ build/start/fault/cleanup, vì vậy không chạy trong Scout. |
| `npm run test:operations` | Node + native Python/Java integration; remote hiện có inherited Python failures. |
| `npm run build --prefix apps/web`, `npm run typecheck --prefix apps/web`, `npm run test:e2e --prefix apps/web` | FE commands riêng; ngoài scope 2B backend/gateway này. |

**Verified:** không có root/Auth/Tenant `lint` script trong manifests đã đọc. Không tự sáng tác lệnh lint.

### Baseline thực chạy trong Scout

**Verified — read-only static check, exit 0:**

```bash
node --test test/gateway-auth-config.test.js test/operations-config.test.js test/tenant-course-contract.test.js
```

**17 PASS, 0 FAIL, 0 SKIP, 0 CANCEL**: gateway config 9, operations config 4, public contract 4. Static suite không khởi động Auth/Tenant/Mongo/Kong; không chứng minh routes 2B hoạt động.

| Read-only command | Verified result |
| --- | --- |
| `git diff --check` | Exit 0, không whitespace error của tracked delta |
| `node --version`; `npm --version` | `v24.14.0`; `11.9.0` |
| `docker version --format '{{.Server.Version}}'` | Docker Engine reachable, `29.8.1` |
| `docker compose version --short` | `5.5.1` |
| `openssl version` | OpenSSL `3.0.2` |
| `command -v opa` | Không có OPA CLI trên PATH; existing fixture có OPA image nhưng không khởi động trong Scout |
| `git diff --exit-code origin/main HEAD -- services/chat-service contracts/openapi/retrieval.v1.yaml` | Exit 0; inherited source/contract không đổi |

**Verified — evidence đã có, không rerun:** PR2A local Test/Review ghi root 129/129, typecheck, internal 5/5, targeted operations 4/4 tại fixed implementation; remote status ở mục 3. Nguồn: `docs/reports/2026-12-11/2026-12-11-public-tenant-course-contract-review-fixes-test.md`, `...-review-fixes-review.md`. Không dùng số pass này cho code/fixture 2B chưa viết.

**Unknown:** chưa pull/build image, Kong config parse bằng binary, HTTPS Tenant runtime, browser cookie behavior, memory peak hoặc performance SLA. Node fixture/CI dùng 22, host dùng 24, production Node Dockerfile hiện dùng `node:26-alpine`; image hiện hữu không thay trong Scout (`infrastructure/sandbox/Node.Dockerfile`; `infrastructure/node/Dockerfile`).

## 7. Constraints, risks, assumptions and open questions

| Classification | Risk / decision | Evidence hoặc người xử lý sau |
| --- | --- | --- |
| Verified dependency | #38 chưa merge; bắt đầu branch từ main hiện tại sẽ thiếu contract/handlers. | Main/PR checkpoint mục 3; chốt base strategy trong Plan trước Cook. |
| Verified CI blocker | Operations đỏ ở inherited Python; chưa phải PR 2A hoàn toàn xanh. | Run/artifact ở mục 3; owner Chat/Retrieval cần xử lý riêng hoặc có explicit disposition. Không bypass trong 2B. |
| Verified CI constraint | Stacked PR base khác main không kích hoạt ba PR workflows hiện tại; Auth scope script cũng chặn các file mới ngoài allowlist. | Workflow `on.pull_request.branches` và actual allowlist; Plan phải kiểm đúng file paths/CI strategy. |
| Unknown | Kong/Nginx path canonicalization, route priority/collision và raw query preservation cho new shapes. | Phải chứng minh bằng real Kong cùng production config, không chỉ JavaScript regex. |
| Verified test gap | Existing helper có client normalization; fixture chưa Tenant/contract mount/Tenant DB user. | Source mục 4/5; tránh false-positive boundary tests. |
| Verified resource constraint | Current runner gọi multi-image build chung; user yêu cầu tuần tự. | `scripts/gateway-auth.mjs:102`; đổi trong approved Cook scope sau này. |
| Unknown | Cách inject Tenant DB outage độc lập mà không làm Auth outage; cách đồng bộ revocation race qua gateway. | Plan chọn fixture-only mechanism có bounded cleanup; không thêm production test hook. |
| Verified isolation boundary | DB/service credentials, generated cert/private key và cookie không được vào source, log hoặc uploaded artifacts; cleanup chỉ exact project. | Existing script redact/cleanup và workflow artifact allowlist; phải mở rộng đúng secret mới. |
| Verified compatibility | Legacy OPA/plugin, Auth, dashboard/document/feedback routes đang có riêng; 2B không được mở thêm prefix hoặc tin role headers. | ADR 0002; `kong.yml`; operations config tests. |
| Verified documentation drift | Discovery/gateway README có historical claims về empty FE/no local Docker/no remote CI. | Live tree + runtime prerequisite + GitHub CI; cập nhật phần liên quan trong 2B, không refactor docs toàn repo. |
| Assumption | Reuse existing fixture/script thay vì thêm full stack/CI thứ hai sẽ giảm build trùng và giữ Auth regressions. | Hướng khuyến nghị để Plan quyết định chi tiết, chưa implementation. |
| Unknown release boundary | HTTPS integration không tự chứng minh browser FE activation, actual deployment hoặc scale. | Cần FE/browser/rollout evidence riêng; không bật live flag trong 2B. |

**Verified — không mở lại quyết định A:** current membership/course scope, DTO, 404 denial, service-owned Auth/Tenant ACL đã được duyệt và ghi ADR; không cần một vòng Brainstorm chỉ để duyệt lại. Plan 2B vẫn chưa tồn tại/được approve. Nếu đổi yêu cầu sang policy tập trung hoặc mở writes, mới cần Brainstorm lại.

## 8. Recommended next step

**Recommendation: sang `$plan` cho PR 2B**, dựa trên A/ADR đã duyệt. Plan ghi rõ dependency #38, base/CI strategy, exact file scope, meaningful small commits, sequential builds và cách chứng minh AC9–AC12 của Brainstorm trước. Đây là khuyến nghị chuyển stage, chưa tự bắt đầu Plan.

**Assumption — hướng ưu tiên:** chờ 2A vào main rồi fetch/đối chiếu và tạo worktree/branch 2B riêng trong Cook; có thể soạn Plan khi chờ. Nếu cần stack sớm, phải ghi dependency/base/CI rõ ràng, không gộp PR #37 hoặc âm thầm coi 2A đã có trên main.

**Verified — completion boundary:** chỉ report Scout này và handoff mới được ghi. Không có thay đổi source/config/contract/test hay Git history. Sau ghi, `git status` phải chỉ liệt kê hai artifact untracked; `git diff --stat`, `git diff --cached --stat`, `git diff --check` không có tracked delta. Checkout gốc và các worktree khác giữ nguyên.
