# Handoff: 2026-12-11-public-tenant-course-contract

## Task

- Task ID: `2026-12-11-public-tenant-course-contract`.
- Original request: “push và tạo PR và bước tiếp theo 2. Chốt public Tenant/course
  contract và route gateway ... mà nhớ phải sync main github”.
- Branch / worktree: `feat/public-tenant-course-contract` at
  `a5002d234f6655d39a2832fe1c40eac4e713825f`,
  `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-tenant-course`.
- Owner: Codex. No parallel agents were started for this task.

## Approved decisions

| Date | Decision | Approved by | Source |
| --- | --- | --- | --- |
| 2026-12-11 | Push/open the reviewed local Auth PR, then prepare step 2 using fresh GitHub main | User | Conversation request |
| 2026-12-11 | Split work into multiple PRs, commit small completed changes, build services sequentially | User | Standing conversation instructions |
| 2026-12-11 | Chọn hướng A để lập Plan PR 2A: versioned read boundary với Tenant-owned ACL, rồi PR 2B gateway/E2E riêng | User | “$plan cho PR 2A” sau đề xuất A/2A → 2B |
| 2026-12-11 | Duyệt Plan PR 2A và triển khai Cook, giữ checkpoint commit nhỏ và build tuần tự | User | “xác nhận duyệt plan, $cook” |

Plan PR 2A đã APPROVED; Cook được phép trong scope. Gateway activation vẫn thuộc
PR 2B. Các stage entries trước đây giữ quyết định tại thời điểm đó.

## Stage log

### Publication / main preparation — 2026-12-11 — Codex

- Status: DONE for push/PR and clean main-based worktree preparation.
- PR A: https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/37,
  `feat/local-auth-runtime`, head `770f2b5`.
- Added the exact local-auth directory pattern to the Auth workflow dependency
  allowlist after first remote CI rejected its legitimate files. Workflow scope,
  Node regression and typecheck then passed. Gateway HTTPS CI passed.
- CI remains BLOCKED: operations repeats two existing Chat Python failures
  (523 passed, 2 failed, 2 skipped); Maven downloads get HTTP 429 even after a
  single failed-job rerun. Do not describe the PR as green or merged.
- Remote main fetched and independently checked by ls-remote: `a5002d2`, including
  merged Chat observability PR #34. Step 2 uses exactly that commit. Original
  dirty main and other worktrees are preserved. PR A remains separate/unmerged.

### Scout — 2026-12-11 — Codex

- Status: DONE / NEEDS DECISION for design.
- Report: `docs/reports/2026-12-11/2026-12-11-public-tenant-course-contract-scout.md`.
- Inputs: AGENTS, workflow/scout instructions, live main source/contracts/gateway,
  Tenant/Auth models/middleware/controllers/services, FE source/manifests and
  direct integration/static gateway tests; prior readiness scout was consulted
  without copying its stale main snapshot.
- Main finding: existing `/admin/tenant` reads have session/current membership/
  course ACL, but no public versioned browsing contract or corresponding Kong
  routes. Old `/api/tenants` remains OPA-denied. Dashboard is a separate exact
  versioned route and is not the missing tenant/course selector API.
- DTO risks: raw Mongo metadata, nonactive tenants in my-tenants list, lecturer
  assignment details in course detail, optional legacy reasonCode and unstable
  pagination ties. FE demo Course type/counts are not a production payload.
- Checks: fresh main/clean worktree/path inventory/route matching verified;
  optional static suite exit 1 with 12 pass and 1 module-resolution failure
  because the new worktree has no installed ESM mongoose dependency. No install,
  build, startup or new public E2E performed in Scout.
- Step 2 writes: this handoff and Scout report only; no source/config/contract
  implementation or commit/push for this branch.
- Open decisions: read-only initial scope; public paths/DTO/envelope;
  inactive/suspended visibility; machine errors/403 vs 404; pagination/filtering;
  service-owned exact-route ACL vs OPA integration.
- Proposal: contract + Tenant reads PR, then gateway + real Tenant HTTPS E2E PR;
  FE integration after the verified handoff. Proposal not approved.
- Next skill: `$brainstorm`. Do not start Plan/Cook until the user chooses and
  approves the required stages. Keep sequential builds and small commits.

### Brainstorm — 2026-12-11 — Codex

- Status: DONE / NEEDS DECISION. User invoked `$brainstorm`; this is not approval
  of an implementation direction.
- Record: `docs/reports/2026-12-11/2026-12-11-public-tenant-course-contract-brainstorm.md`.
- Remote main checked read-only by ls-remote, still `a5002d2`, matching branch
  HEAD. Existing untracked Scout/handoff preserved; no Git history mutation.
- Compared A: new versioned read façade with Tenant authorization; B: expose
  limited legacy reads with exact rewrite and legacy DTO; C: integrate trusted
  identity/OPA before exposing the APIs.
- Recommended A, as a proposed P1–P5 package: four authenticated reads under
  `/api/v1/tenants`, active tenant/current membership only, role-filtered courses,
  explicit minimal DTOs, shared `ApiResponse`, strict page/filter semantics,
  uniform 404 for unavailable/forbidden scope, distinct 401 vs dependency 503,
  exact HTTPS routes with service-owned Auth/Tenant ACL. Legacy OPA remains
  deny/fail-closed. New route authorization needs an explicit approved ADR.
- Proposed operations: tenant list/detail, tenant-scoped course list/detail;
  HEAD has the same enforcement/no body; OPTIONS preflight only. No CRUD/counts/
  invitations/enrollment/settings/Chat/upload capability is included.
- Proposed PRs: 2A contract/examples + DTO/validation/error/query/handlers + real
  direct Auth/Tenant/Mongo tests, then 2B gateway + isolated real HTTPS E2E.
  Each has small meaningful commit checkpoints and its own Test/Review. Plan
  2A first; 2B base must include 2A on fresh main or explicitly record stacking.
- Twelve acceptance criteria cover contract/projection, role/status/membership,
  spoofing/revocation/races, strict query/pagination, error/outage behavior,
  regressions, real Kong routing and cleanup/build isolation.
- Assumptions: minimal metadata/role is enough for first FE selector; no schema
  change until query evidence requires it; no Document/Chat/FE build for read
  gateway E2E. No benchmark or atomic cross-service revocation guarantee claimed.
- Writes: Brainstorm record plus this appended section only. No code/config/
  OpenAPI/ADR/dependency/test/commit/push/PR changes in this stage.
- Decision needed from user: approve package A and 2A → 2B, or revise the named
  design choices. Recommend A and `$plan` for 2A. No Plan/Cook until chosen.

### Plan PR 2A — 2026-12-11 — Codex

- Status: DONE / DRAFT, chờ phê duyệt Plan. User “$plan cho PR 2A” được hiểu là
  chọn hướng A để lập Plan, không tự coi là approval của Plan chưa được trình.
- Plan: `docs/plans/2026-12-11/public-tenant-course-pr-2a.md`, đủ 12 sections.
- Baseline vẫn `a5002d2`; ls-remote GitHub main khớp HEAD; no commits since Scout.
  Existing Scout/Brainstorm/handoff được giữ. Plan không fetch/merge/create branch.
- T0–T8: safe main/dependencies preflight; contract/examples/ADR; isolated public
  HTTP/DTO/error/deadline boundary; tenant reads; course ACL reads; final Auth +
  fresh snapshot/races; real Auth/Tenant/Mongo suite; npm test/CI wiring; docs.
- Exact new file list và checkpoint commits trong Plan. Build từng workspace/
  service và chạy integration suites tuần tự. Một owner, không agent song song.
- Implementation detail cần duyệt cùng Plan: direct-service unsupported method
  405/no side effect; new router trước global legacy parser/CORS nhưng chỉ handle
  exact operation shapes; final session check + whole-query snapshot mới, budget
  8s, Auth call tối đa 3s, read-only snapshots có timeout thực; no unbounded IDs.
- Giữ 4 reads/minimal DTO/shared envelope/active-only tenants/role ACL/404 scope
  denial của A. Legacy/internal/Auth/OPA/gateway/FE source không đổi. No index,
  migration hoặc dependency mới; return to Plan nếu query evidence yêu cầu.
- Twelve AC map tới contract/boundary/real DB/real services/CI/regression/diff
  checks. Brainstorm gateway AC9–11 thuộc 2B, không đánh pass ở 2A. Test schema
  assertions không bị gọi là full OpenAPI standards validation.
- Stage writes: Plan mới và handoff này. No code/config/contract/ADR/test/install/
  build/commit/push/PR changes; application checks chưa chạy trong Plan.
- Next: user approve Plan và chọn `$cook` PR 2A, hoặc yêu cầu sửa Plan. Chỉ sau
  approval mới cập nhật Status APPROVED và triển khai. PR 2B cần Plan/gate riêng.

### Cook PR 2A — 2026-12-11 — Codex

- Status: DONE T0–T8; ready for the Test stage, chưa có formal
  Test/Review sign-off hoặc remote CI cho PR 2A.
- Approval: user “xác nhận duyệt plan, $cook”, sau đó “tiếp tục code tiếp”.
  [Plan](../plans/2026-12-11/public-tenant-course-pr-2a.md) giữ APPROVED;
  [Cook report](../reports/2026-12-11/2026-12-11-public-tenant-course-contract-cook.md)
  ghi file/task mapping, commands/results, limits và acceptance evidence.
- Safe worktree `feat/public-tenant-course-contract`, base `a5002d2`; fresh
  fetch/ls-remote khi bắt đầu Cook và remote check khi hoàn tất vẫn cùng main.
  Original dirty main/user work được giữ. Một owner, không agent song song.
- Implemented contract/examples/ADR và bốn public GET/HEAD reads, anonymous
  OPTIONS, shared envelope/minimal DTO, strict query/body/path validation,
  no-store/CORS/local error boundary. Dashboard/admin/internal routes giữ riêng.
- Tenant active/current membership; course policy đối chiếu CourseService cho
  owner/admin/lecturer/student. Scoped deny/missing cùng 404; SESSION_INVALID 401
  khác dependency 503. Header/query/body không cấp identity hoặc role.
- Two Auth checks giữ actor/session binding; fresh final Tenant snapshot tính lại
  rows/count/role. Budget 8s, Auth tối đa 3s/call, bounded Mongo snapshots/cursors.
  Không có atomic transaction xuyên Auth/Tenant, production latency SLA hoặc index
  mới. Failpoint 150ms budget/1s server block settles khoảng 1.01s, không chứng
  minh hard wall 150ms gồm driver cleanup.
- Real Auth/Tenant/Mongo suite: 12 tests, bao gồm session logout in flight, scope
  changes, inactive/deleted records, Auth fault proxy, database failpoint và GET
  JSON/chunked body. Proxy forward real Auth bình thường; doubles chỉ inject fault.
- Initial real fixture failed login 400 do email `.test`; sửa fixture sang
  `@example.com`, không nới validator Auth. Final root `npm test` PASS 123/123,
  fail/skip 0, gồm public unit 4 + Mongo 9 + real HTTP 12. Build các workspace và
  integration suites tuần tự. Root typecheck PASS; Tenant internal 5/5 và targeted
  dashboard/reporting 4/4 PASS. Java/Python/full operations/FE/Kong HTTPS không chạy
  trong Cook 2A, không suy PASS từ các checks Node.
- CI gọi suite mới qua npm test; exact allowlist cho new files, unknown Tenant
  paths vẫn reject. Workflow YAML/Bash syntax, positive/negative scope và actual
  committed diff scope đều pass; explicit bash/tee failure propagation giữ.
- Explain fixture: 304 courses, 2 rows, 2 aggregate calls, docsExamined 304;
  không client-side unbounded IDs, không coi fixture là production performance.
- Checkpoint commits: `aeca8ac` T1, `281dad0` T2, `6d770bc` T3, `77cb29e` T4,
  `b4252b5` T5, `509dc73` T6, `071ce3d` T7, `531c003` additional T6 acceptance;
  T8 docs commit follows this record. Fixture PIDs/directories đã dọn sạch.
- No production source outside approved scope, dependency/lockfile/schema/index
  migration changes, gateway/OPA/FE edits, push/PR/merge/deploy. README/api-map
  ghi direct readiness và PR 2B gate. PR #37 history/CI ở trên chưa re-evaluate.
- Next: `$test` PR 2A, sau đó `$review`; PR 2B cần Plan riêng và exact HTTPS
  Auth/Tenant/Kong fixture trước FE live activation.

### Test PR 2A — 2026-12-11 — Codex

- Status: **PASS** cho scope direct-service PR 2A; AC1–AC12 được map evidence trong
  [Test report](../reports/2026-12-11/2026-12-11-public-tenant-course-contract-test.md).
  Đây chưa phải Review hoặc remote CI/gateway readiness.
- Initial clean Cook head `ee74568`; kiểm actual base diff, working/staged diff và
  untracked inventory. GitHub main vẫn `a5002d2`, ancestry khớp. Không sửa main
  worktree cũ, gateway/OPA/FE/Auth source, schema/index/migration hoặc dependency.
- Bổ sung đúng scope ba acceptance tests, commit `a2881fb`: final tokenId/CSRF
  binding đổi; final snapshot lỗi không fallback; all-four HEAD/method matrix và
  OPTIONS không gọi Auth/Mongo dù dependencies đang fail. Không sửa production
  code hoặc nới safeguards để làm test pass.
- Final `npm test` tại `a2881fb`: **126/126 PASS**, fail/skip/cancelled 0, build Node
  workspaces tuần tự. `npm run typecheck` PASS, final Tenant typecheck PASS.
  Public suite **28/28** (unit 6, Mongo 9, real HTTP 13); existing Tenant internal
  5/5 và targeted Node operations 4/4 PASS. Không cộng counts của các lần chạy
  trùng vào tổng final root.
- Contract/example/npm discovery/CI default rejection/tee propagation pass;
  unmodified workflow scope script trên actual branch diff exit 0; diff check,
  24 local documentation links và owned fixture cleanup pass. Không còn public
  fixture directories hoặc Auth/Tenant fixture PIDs.
- Required checks không fail, nên không có baseline failure cần phân loại.
  Không tạo baseline worktree hoặc sửa expectations. Cook/PR #37 failures là
  historical và không được suy lại kết quả từ Test này.
- Limits: OPA CLI unavailable, không chạy OPA tests; Node manifests không có lint.
  Không chạy full Java/Python operations, FE, Docker/Kong HTTPS hoặc remote Node22
  CI. Chúng ngoài scope 2A/thuộc stage sau; không mô tả là PASS.
- Deadline evidence: failpoint 150ms budget/1s block settles khoảng 1.02s; không
  phải hard-wall SLA. Explain 304 courses/2 rows/2 aggregates/docsExamined 304;
  no production performance claim hoặc atomic cross-service revocation guarantee.
- Logs: ignored `.test-data/pr2a-test-stage/`; report ghi exact commands/results.
  Sau test chỉ sửa report/handoff/Plan status, checkpoint docs riêng. No push/PR/
  merge/deploy. Next: `$review` PR 2A khi user gọi; gateway PR 2B cần Plan riêng.

### Review PR 2A — 2026-12-11 — Codex

- Decision: **REQUEST CHANGES**, reviewed head `980dd62`, base/live main `a5002d2`.
  [Review report](../reports/2026-12-11/2026-12-11-public-tenant-course-contract-review.md)
  ghi finding fields, reproductions và status từng AC. Không có Critical/High
  confirmed; hai Medium confirmed làm contract/input criteria chưa đạt.
- R1: Controller res.json dùng Express freshness mặc định. Matching/wildcard
  If-None-Match khiến GET/HEAD trả 304 rỗng dù no-store và contract không có 304.
  Probe dùng actual router/controller/service, labelled Auth/data doubles;
  cả hai Auth checks vẫn chạy, không phải bypass quyền.
- R2: search=%00 được validator nhận nhưng RegExp không serialize BSON được;
  repository biến input error thành 503 DEPENDENCY_UNAVAILABLE. Probe HTTP với
  Mongo thật/identity double xác minh reads trước/sau 200, NUL search 503.
- S1 Low suggestion, không phải production defect confirmed: test delay 1s với
  upper bound 2.5s không phân biệt abort và natural completion đủ chặt. Probe
  Review block 4s/budget150ms settle 181ms với command timings, không claim SLA.
- Reran contract 4/4 và unit 6/6 PASS; actual Test log xác nhận 126/126. Các ca đó
  chưa có R1/R2; giữ Test report/Plan như historical evidence, Review này là status
  hiện tại cho acceptance. AC1/2/6/7/8 FAIL bởi R1/R2; AC3/4/5/9/10/11/12 đạt với
  limitations ghi trong report. Không suy readiness từ test count.
- Reviewed scope/source/policy/contract/CI/tests; không có dependency/schema/
  gateway/OPA/FE/Auth implementation drift. Chỉ write Review report và handoff,
  không sửa implementation/test/Plan trong review-only run. Fixtures chỉ tài
  nguyên riêng và đã dọn; không touch main cũ, push/PR/merge/deploy.
- Next: user gọi `$cook` để sửa R1/R2 thành checkpoint nhỏ, bổ sung regression,
  rồi Test/Review lại; PR 2B/gateway activation giữ riêng. Không cần nới scope
  thiết kế để sửa hai lỗi này.

### Cook follow-up R1/R2 — 2026-12-11 — Codex

- User authorized: “$cook sửa 2 lỗi đi”. Status: DONE implementation và Cook
  verification; formal Test/Review reassessment pending. Giữ Review/Test trước
  như historical evidence, không tự đổi quyết định Review thành APPROVE.
- [Fix report](../reports/2026-12-11/2026-12-11-public-tenant-course-contract-review-fixes-cook.md)
  map files → T2/T4/T6/T8 và ghi exact commands/results, trước/sau mỗi fix.
- Clean starting head `bb601b2`; fetch + ls-remote xác nhận main vẫn `a5002d2`,
  đúng base. Không sửa main worktree cũ hoặc user work ở worktree khác.
- R1 commit `8286740`: exact public GET/HEAD bỏ qua If-None-Match và
  If-Modified-Since, giữ verified status/envelope/no-store. Raw node:http tests
  xác nhận matching/nonmatching/wildcard ETags trên cả bốn reads, cả hai Auth
  checks, anonymous 401/scoped 404; date-validator/legacy conditional semantics
  giữ đúng. README/OpenAPI mô tả hành vi 200 này.
- R2 commit `61be2ec`: escape NUL thành regex hex literal trong public query,
  không cấm input hoặc sửa helper legacy. Mongo thật xác minh NUL đơn/embedded
  trong name/code, literal backslash, regex metacharacters, empty/status/ACL.
- Cả hai regression fail đúng lỗi trước fix (R1 304≠200, R2 503≠200), rồi pass.
  Có một build fail do typing fixture headers mới; sửa typed array và build pass
  trước commit. Không nới production safeguards hoặc đổi expected để che lỗi.
- Final `npm test` tại `61be2ec` **129/129 PASS**, fail/skip/cancelled 0; public
  runtime 31 tests đã nằm trong tổng. Root typecheck PASS; Tenant internal 5/5 và
  targeted Node operations 4/4 PASS. Build/test service chạy tuần tự, không OOM.
- Exact CI scope/diff checks và owned fixture cleanup pass. Logs ignored tại
  `.test-data/pr2a-review-fixes/`. Không thêm dependency/schema/index/migration,
  Auth/OPA/gateway/FE source changes, push/PR/merge/deploy.
- Scope chỉ R1/R2; S1 Low suggestion giữ nguyên. Gateway HTTPS/browser/FE,
  cross-language/full operations và remote CI không được suy PASS. Next: `$test`
  và `$review` fixed HEAD khi user gọi; PR 2B vẫn riêng.

### Test follow-up R1/R2 — 2026-12-11 — Codex

- User gọi `$test` sau hai fix. Overall **PASS trong scope PR 2A**, tested HEAD
  `d2f1c58`, gồm R1 `8286740` và R2 `61be2ec`. Xem
  [Test follow-up report](../reports/2026-12-11/2026-12-11-public-tenant-course-contract-review-fixes-test.md)
  cho commands/results, mapping AC1–AC12 và limits. Review reassessment còn pending.
- Initial working/staged/untracked inventory clean. Actual base/fix diff đã đọc,
  GitHub main vẫn `a5002d2`, đúng ancestor/base. Không sửa production/test code,
  main worktree cũ hoặc unrelated work; chỉ ghi report/handoff/Plan status.
- Final `npm test` tại HEAD này **129/129 PASS**, fail/skip/cancelled 0. Build các
  Node workspaces tuần tự; root typecheck PASS. Existing Tenant internal **5/5**
  và targeted Node dashboard/reporting **4/4 PASS**. Public unit 7/Mongo 9/real HTTP 15
  đã nằm trong tổng 129, không cộng trùng các lần chạy.
- R1 regressions pass với node:http không che lỗi bằng fetch no-cache: cả bốn
  reads GET 200/envelope/HEAD 200, matching/nonmatching/wildcard validators, cả hai
  Auth checks, anonymous 401/scoped 404; date-validator/legacy behavior giữ đúng.
- R2 regression pass qua Mongo thật: NUL đơn/embedded name/code, literal backslash,
  escaped regex, nonmatches, status/ACL. Không còn 503 giả ở những ca này; dữ liệu
  fixture được dọn và count của ordinary reads trở về đúng.
- Exact CI scope/Bash/default-rejection/tee checks, diff whitespace, 29 local task/
  runtime links và owned fixture cleanup đều pass. Không còn public tempdirs hoặc
  Auth/Tenant fixture PIDs. Không required failure, nên không cần baseline failure
  comparison hay tạo scratch worktree.
- Limits giữ rõ: S1 optional test-strength suggestion chưa xử lý; failpoint này
  khoảng 1.01s không phải hard 150ms/SLA; no load/atomic cross-service guarantee.
  OPA CLI thiếu, Node không có lint script; FE/Kong HTTPS/full cross-language và
  remote Node 22 CI chưa chạy, không claim PASS. Không push/PR/merge/deploy.
- Next: `$review` fixed HEAD khi user gọi; Test này không tự thay Review
  REQUEST CHANGES trước thành APPROVE. PR 2B/gateway activation vẫn riêng.

### Review follow-up R1/R2 — 2026-12-11 — Codex

- Decision: **APPROVE cho scope PR 2A**, reviewed HEAD `d5a3767`, base/live main
  `a5002d2`. Xem [current Review report](../reports/2026-12-11/2026-12-11-public-tenant-course-contract-review-fixes-review.md)
  cho resolved findings, AC1–AC12, checks và limits. Không có unresolved confirmed
  Critical/High/Medium; không có acceptance criterion 2A còn thiếu.
- R1 resolved: ignore cache validators cục bộ ở exact public GET/HEAD; giữ 200/
  envelope và auth/ACL. R2 resolved: escape NUL sau regex metacharacters thành
  BSON-safe literal, không cấm input hoặc nới quyền. Legacy/global behavior giữ.
- Fresh Review checks PASS: contract **4/4**, public unit **7/7**, focused real
  Auth/Tenant/Mongo R1/R2 **2/2**. Actual Test logs xác nhận root **129/129**,
  typecheck, internal **5/5**, targeted operations **4/4**; HEAD sau Test chỉ thêm
  docs, implementation/tests giống nhau. Không suy correctness từ count đơn thuần.
- AC1–AC12 PASS trong approved scope. S1 vẫn là **Low Suggestion, nonblocking**:
  timing assertion của delayed-Mongo test có thể chặt hơn; không có current timeout
  defect được xác nhận và không biến suggestion thành điều kiện approval.
- Reviewed actual base/fix/current diff và unchanged authorization/error/query/
  snapshot boundaries. Main/ancestry/scope/CI/diff/fixture cleanup checks pass.
  No production/test/Plan edits trong Review; chỉ report này và handoff, không
  tác động main worktree cũ hoặc unrelated work.
- Approval này supersede REQUEST CHANGES trước cho fixed HEAD, không phải remote
  CI hoặc production/gateway readiness. Node 22 CI chưa chạy; OPA CLI thiếu;
  full cross-language/FE/Kong HTTPS không chạy. Performance/deadline và atomicity
  limits giữ nguyên. PR 2B cần Plan/gateway evidence riêng.
- Ready to accept implementation PR 2A. Push/open PR khi user yêu cầu riêng rồi
  đánh giá remote CI; không tự merge/deploy hoặc bật FE/gateway. Local review
  documentation checkpoint only, no push/PR/merge/deploy trong stage này.
