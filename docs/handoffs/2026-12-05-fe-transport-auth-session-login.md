# Handoff: 2026-12-05-fe-transport-auth-session-login

## Task

- Task ID: `2026-12-05-fe-transport-auth-session-login`.
- Original request: “$scout transport FE, adapter Auth, session và form đăng nhập cho tài khoản đã cấp.”
- Branch / worktree: `main@365ca45a34c609962f05836fb3ecd0b0118258b4`, `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh`.
- Owner: Codex — Scout. Chưa có owner triển khai hoặc plan mới được duyệt.

## Approved decisions

| Date | Decision | Approved by | Source |
| --- | --- | --- | --- |
| 2026-12-05 | Thực hiện Scout cho transport/Auth/session/login tài khoản đã cấp | User | Yêu cầu gốc ở trên |
| 2026-12-05 | Login thật tại `/login`; chuyển entry demo sang `/demo/login` (D1). Chưa duyệt toàn bộ thiết kế Auth hoặc scope Tenant | User | Trả lời câu hỏi lựa chọn trong lượt Brainstorm: “Login thật tại /login; chuyển entry demo sang /demo/login (đề xuất)” |
| 2026-12-05 | Duyệt phương án A theo recommendation: shared HTTP + Auth adapter/session riêng, account summary/MFA/bootstrap/logout, FE preparation trước và live gate riêng (D2/D3). BE/gateway vẫn ngoài scope; chưa duyệt implementation plan/Cook | User | “xác nhận phương án A, phần này có sửa be không” — trả lời đề nghị duyệt A và hai mốc trước `$plan`; đã giải thích A không sửa BE |

| 2026-12-05 | Duyệt implementation plan FE và bắt đầu Cook; không sửa BE/gateway | User | Yêu cầu `$cook` ngay sau khi trình plan cụ thể |

## Stage log

### Scout — 2026-12-05 — Codex

- Status: `DONE`.
- Inputs read: root AGENTS, Scout/FE workflow/Git flow, discovery và workflow index; source FE/Auth, Auth OpenAPI, Kong/OPA/sandbox; Scout BE cùng ngày và artifacts transport 27/11. Chi tiết và citations trong [report](../reports/2026-12-05/2026-12-05-fe-transport-auth-session-login-scout.md).
- Git: HEAD/cached origin/main/`git ls-remote origin refs/heads/main` cùng `365ca45`; remote đọc được. Root có sẵn untracked docs/test-results/assignment, tracked/staged diff trống. Worktree `../thanh-tam-tam-linh-fe-api-errors` ở `8aaceec`, còn staged demo import và unstaged transport fix; giữ nguyên. Hai `/tmp` worktrees được Git đánh dấu prunable; không prune hay dùng làm nguồn sửa.
- Completed: xác định shared envelope khác Auth; transport main mất business errors non-2xx và chưa phân biệt abort. Đã đối chiếu bản sửa ba file shared API tại worktree cũ; review historical APPROVE chỉ slice A, chưa đưa fix lên main.
- Auth verified: `/api/v1/auth/login` có 200 hoặc MFA 202; `/login/2fa` dùng OTP/recovery; `/me` trả account; `/csrf` có handler nhưng chưa OpenAPI; `/logout` thu hồi server session và clear cookie, cần CSRF nếu session còn hợp lệ.
- Session verified: cookie JWT HttpOnly/SameSite Strict, record active server; FE hiện chỉ có DemoUser trong bộ nhớ, chưa bootstrap thật. `/me` chỉ platformRole, không tenant role/courseIds; không map thành role workspace demo.
- Baseline: `node apps/web/node_modules/typescript/bin/tsc --noEmit --incremental false -p apps/web/tsconfig.json` exit 0. Chưa chạy build/Vitest/Playwright/backend suite/service live mới. Các số test trong review cũ là historical.
- Files written: report và handoff này. Git kiểm tra cuối: root tracked/staged source/config diff trống; không sửa worktree khác, không remote mutation.
- Assumptions: account mục tiêu đã active; slice có MFA completion khi account đã bật, chưa gồm activation/signup/security-management.
- Open decisions — Product/FE: entry login thật và demo, trang account sau login, bootstrap/logout recovery và nhiều tab; kiến trúc transport/decoder được chọn tại BA/Analyze.
- Dependencies — Auth/Platform: versioned `/csrf`, public gateway URL/path, Origin/CORS/cookie/CSRF, MFA startup env và Mongo replica set, account test ngoài repo. Sandbox compose stock chưa truyền MFA vars; chưa chứng minh browser live.
- Remaining: `$brainstorm` cho BA + Analyze, rồi Plan và approval trước Cook. Khi đến Cook cần preflight nhánh/worktree từ main được xác minh lại; chỉ lấy bounded diff transport, không nhập cả staged tree cũ.
- Recommended next skill: `$brainstorm` — các quyết định boundary phiên thật/demo và trang đích còn mở. Không bắt đầu stage tiếp theo trong lượt Scout này.

### Brainstorm — 2026-12-05 — Codex

- Status: `NEEDS DECISION` — BA/Analyze và record đã hoàn tất; D1 đã duyệt, D2/D3 chờ user.
- Inputs read: [Scout](../reports/2026-12-05/2026-12-05-fe-transport-auth-session-login-scout.md), handoff, user choice D1, FE workflow/feature-record, FE assignment, source transport/App/routes/query setup và Auth handlers/DTOs; đối chiếu hướng dẫn API/forms/security cho các ràng buộc thiết kế.
- Baseline: `main@365ca45`, HEAD không đổi so với Scout; root tracked/staged source diff trống, untracked user artifacts còn nguyên. Không tạo nhánh hoặc chạm worktree transport.
- Completed: [Brainstorm record](../reports/2026-12-05/2026-12-05-fe-transport-auth-session-login-brainstorm.md) có Confirmed/Proposed/Assumption, ba options, recommendation A, route/session/UI/error map, integration owners và AC1–AC16. Đây là BA + Analyze của workflow FE, không lặp lại hai stage này khi Plan nếu yêu cầu không đổi.
- Approved D1: `/login` cho account thật, `/demo/login` cho entry demo; ghi [decision 0001](../decisions/0001-auth-and-demo-entry-routes.md). Decision record chỉ chốt entry routes, không nâng proposal còn lại thành approved.
- Recommended D2: lớp gửi HTTP dùng chung + shared decoder giữ strict + Auth adapter/session riêng; login/remember/MFA completion, bootstrap, account summary `/account`, logout. Giữ workspace demo, không lấy platformRole làm tenant role. Legacy `/signup` → `/demo/signup` và các chi tiết còn lại vẫn Proposed.
- Recommended D3: chuẩn bị FE với test fixtures trước, live opt-in chưa bật khi chưa có gateway/contract evidence. Tách FE preparation PASS khỏi live smoke AC16; không gọi service trực tiếp để né Kong.
- Failure/concurrency decisions proposed: operation-aware 401/403/429/5xx, mutation một lần, safe-read reconciliation khi mất phản hồi POST, stale-read protection và revalidate khi quay lại tab; không giả rollback server bằng AbortController hoặc fake logout success.
- Assumptions: account được cấp đã active; người dùng có factor nếu bật MFA; không thêm activation/reset/security-management/Tenant vào scope mặc định.
- Dependencies: Auth versioned `/csrf`; Platform public route/origin/cookie/CSRF/MFA startup/Mongo replica set; QA accounts/factor test ngoài Git. Chưa kiểm live trong lượt này.
- Files written: brainstorm report, append handoff này, decision D1; không code/config, không install/build/test/deploy/commit/push/merge/PR.
- Remaining: user duyệt D2/D3 hoặc yêu cầu sửa; rồi `$plan` với AC mapping và Git preflight cho Cook. Không tự chạy Plan trên silence hoặc coi lựa chọn D1 là duyệt cả recommendation.
- Recommended next skill: `$plan` **sau khi** user duyệt gói A + FE preparation. Các thay đổi yêu cầu đáng kể cần cập nhật BA/Analyze trước.

### Direction approval và Plan — 2026-12-05 — Codex

- Status: `DONE` cho việc lập Plan; implementation plan **DRAFT**, chờ user duyệt trước Cook. Trạng thái NEEDS DECISION D2/D3 trong entry Brainstorm bên trên đã được thay thế bằng approval direction A; giữ entry cũ làm lịch sử.
- User steering: “xác nhận phương án A, phần này có sửa be không”. Đã trả lời A chỉ sửa FE/tài liệu FE; Auth/Platform cung cấp contract `/csrf`, public route và cấu hình cookie/Origin/CSRF riêng. Không coi câu hỏi BE là authorization sửa BE.
- Inputs: Scout/Brainstorm/handoff, plan skill/template, FE composition/test helpers/scripts, specialist API/architecture/forms/UI/security/testing/Git guidance. BA/Analyze được sử dụng lại, không hỏi lại route/option A.
- Baseline: `main@365ca45`; `git log 365ca45..HEAD --oneline` trống, tracked/staged source diff trống; user artifacts và old transport worktree còn nguyên.
- Deliverable: [FE implementation plan](../plans/2026-12-05/fe-transport-auth-session-login.md), có 12 sections, exact file allowlist, T1–T9 và AC1–AC16/check mapping.
- Boundaries: chỉ apps/web và docs FE/task trong Cook đề xuất. Không services/packages/contracts/infrastructure, root package/lockfile, dependency upgrades, migrations, deployment hoặc live activation mặc định.
- Planned implementation: bounded transport port/extraction → Auth adapter/config → session reconciliation/lifecycle → forms/account → real/demo route/cache boundary → browser fixtures/regression → docs/diff review. Không giao thêm agent hoặc coordination record khi một owner.
- Live gate: T9/AC16 chỉ khi Auth/Platform/QA bàn giao public environment, versioned `/csrf` và account/factor test ngoài Git; nếu thiếu ghi BLOCKED và không đổi BE để unblock dưới task FE.
- Written this stage: plan và append handoff này. Không code/config/branch/install/build/tests/remote mutation. Chưa tạo ADR kiến trúc mới trong Plan vì skill Plan chỉ cho ghi plan/handoff/coordination; accepted direction đã được lưu đầy đủ ở Approved decisions.
- Remaining: user duyệt plan cụ thể, sau đó set APPROVED và `$cook`; branch preflight phải verify lại remote/main khi đến Cook. Không tự bắt đầu implementation từ approval direction.

### Cook — 2026-12-05 — Codex

- Status: `DONE` for FE preparation T1–T8; T9/live AC16 `BLOCKED` by Auth/Platform environment/contract/account handoff.
- Plan approval: user invoked `$cook` after the concrete plan was presented; status set APPROVED before source edits.
- Branch/worktree: `feat/fe-auth-session@365ca45`, `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-fe-auth-session`; `git fetch origin main` verified baseline. Root remains main with original untracked work; old transport/staged demo tree preserved.
- Implemented: shared HTTP/strict shared decoder + Auth operation adapter; memory session with bootstrap/MFA/logout/revalidation/reconciliation and stale-read guard; real login/account and demo entry split; separate query/component lifetimes, default-disabled live flag, FE docs/config and tests. No BE/contracts/gateway/package/lockfile changes.
- Verification: typecheck/build PASS, 122 Vitest / 11 files PASS, 7 default/demo + 3 Auth fixture Chromium tests PASS. `git diff --check`, path allowlist, manifest/lockfile preservation and synthetic Auth marker build scan pass. Initial launch/mock/assertion/typecheck/zoom failures corrected and recorded in report.
- Minor deviations: redirect rejection tightens gateway fence; class/context session owner instead of reducer; query-family tests live in AuthPages rather than changing query helper; no dependency upgrades.
- Limits: live gateway smoke not run; real Auth remains disabled. Screen reader/native browser zoom not run; keyboard/focus, 390/1440px and CSS zoom200% exercised. Formal Test/Review not started.
- Full file/task map, failures, commands and ignored evidence: [Cook report](../reports/2026-12-05/2026-12-05-fe-transport-auth-session-login-cook.md).
- No commit/push/merge/PR/deploy. Recommended next skill: `$test` approved plan in the feature worktree; report AC16 as BLOCKED while handoff is missing.

### Test — 2026-12-05 — Codex

- Status: **FAIL**. Cook verification PASS là lịch sử; Test mới phát hiện hai defects bằng coverage bổ sung, không sửa production.
- Tested diff: `feat/fe-auth-session@365ca45`, feature worktree `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-fe-auth-session`; tracked + new untracked modules được đọc, staged diff trống.
- Actual commands: typecheck/build exit0; initial 122/122 Vitest pass; final **132 passed / 2 failed / 134 total**, exit1; **7 default/demo + 3 Auth fixture Chromium** pass, exit0. Logs/evidence mới trong ignored `.test-data/fe-auth-session-test/`.
- F1 (Medium): Auth getMe decoder dùng String(platformRole), chấp nhận array `["user"]` và trả sai DTO thay vì invalid-response. New regression `authApi.test.ts` đỏ; AC3 fail.
- F2 (Low): POST login lỗi mạng + reconcile GET me401 làm unmount/remount form và mất email. New regression `AuthPages.test.tsx` đỏ; recoverable-input requirement/AC8 fail.
- AC mapping: 11 PASS; AC3/AC8/AC15 FAIL; AC13 BLOCKED native zoom/screen-reader signoff, AC16 BLOCKED public gateway/csrf/account live handoff. Fixtures không chứng minh backend authorization/revocation.
- Baseline: detached `/tmp/fe-auth-session-test-base-20261205@365ca45`, baseline Vitest 58/58 pass. Auth adapter/session/LoginForm mới không có trên base; F1/F2 thuộc feature mới, không có equivalent live Auth path trên main cũ.
- Test changes: thêm 12 ca trong ba test modules API/model/pages (10 pass, 2 expose defects); không bỏ/nới ca cũ, không source/config/backend/package/lockfile change. Production hashes trước/sau Test khớp; user work/old worktrees được bảo toàn.
- Full evidence, repro steps, source locations và AC table: [Test report](../reports/2026-12-05/2026-12-05-fe-transport-auth-session-login-test.md).
- Recommended next skill: `$cook` sửa F1/F2 trong plan đã duyệt, giữ regression tests; sau đó `$test` lại trước Review. Không tự triển khai fixes hoặc chuyển Review trong lượt này.

### Cook fixes F1/F2 — 2026-12-05 — Codex

- Authorization: user “`$cook sửa lỗi`”; tiếp tục approved FE-only plan và feature worktree `feat/fe-auth-session@365ca45`.
- Status: **DONE — F1/F2 fixed, Cook verification PASS**. Previous Test FAIL giữ nguyên như lịch sử; independent re-Test chưa bắt đầu.
- F1/T3: decoder chỉ nhận string literals user/platform_admin, bỏ coercion và unchecked AuthAccount assertion.
- F2/T5–T6: email draft ở LoginPage, LoginForm nhận seed/update callback để khôi phục sau checking; password/factor không được đưa ra khỏi form hoặc persist. Draft bị clear khi rời login subtree.
- T7: thêm một browser regression cho lost login response, email retained/password cleared, một POST, storage rỗng và rời demo/quay lại không giữ draft. Hai regression gốc cùng toàn bộ test modules gốc của Test giữ nguyên assertions/byte content.
- Changed this turn: ba production files (`authApi.ts`, `LoginPage.tsx`, `LoginForm.tsx`), append browser case trong `auth.fixture.spec.ts`, report/handoff; FE source khác giữ nguyên theo hashes.
- Verification: targeted 32/32, full **134/134 Vitest**, typecheck/build PASS; **4 Auth fixture + 7 default/demo Chromium** PASS; diff-check, dependency preservation và fixture-marker build scan PASS. Logs/fingerprints/focused diff tại ignored `.test-data/fe-auth-session-fixes/`.
- Full report and commands: [Cook fixes report](../reports/2026-12-05/2026-12-05-fe-transport-auth-session-login-cook-fixes.md).
- Limits/outstanding: native zoom/screen-reader signoff và live gateway AC16 vẫn chưa đạt; live flag false. Không BE/contracts/gateway/dependency changes; không commit/push/merge/deploy.
- Next: `$test` lại fixes để cập nhật formal AC3/AC8/AC15, rồi Review theo kết quả. Không tự đổi Test report FAIL cũ thành PASS.

### Re-Test sau F1/F2 — 2026-12-05 — Codex

- Status: **PARTIAL** — automated FE checks PASS; **14 AC PASS, 0 FAIL, AC13/AC16 BLOCKED**. F1/F2 được xác nhận fixed trên regression tests gốc, cập nhật trạng thái hiện tại mà không xóa Test FAIL lịch sử.
- Baseline/diff: `feat/fe-auth-session@365ca45`, feature worktree `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-fe-auth-session`; fresh source snapshot khớp Cook fixes, staged diff trống.
- Fresh checks: typecheck/build exit0; **134/134 Vitest / 11 files PASS**; **7 default/demo + final4 Auth fixture Chromium PASS**.
- Browser investigation: initial Auth run 3pass/1fail ở Back sau chỉ chờ URL demo; repeat original case 3pass/2fail. Trace chỉ ra URL có thể đổi trước React commit destination. Test-only thêm chờ persona demo visible trước Back và return URL; giữ nguyên email/password/storage/no-replay assertions. Sau sửa **5/5 repeat + full4 Auth suite PASS**; không dùng sleep hoặc bỏ assertion.
- Production và regression modules F1/F2 không đổi trong Test. Chỉ `e2e/auth.fixture.spec.ts` thêm synchronization assertions; không BE/gateway/contracts/manifests/lockfiles/source changes. Hashes/path/diff/build-marker checks pass.
- Coverage limits: native zoom/screen-reader full signoff AC13 chưa chạy; public gateway/csrf/account handoff và live smoke AC16 BLOCKED. Live remains default false; fixtures không chứng minh backend enforcement.
- Evidence: ignored `.test-data/fe-auth-session-retest/`, exact commands/exits, source fingerprints, failed+final traces/logs và focused test diff.
- Full report: [Re-Test report](../reports/2026-12-05/2026-12-05-fe-transport-auth-session-login-test-retest.md).
- Next: `$review` FE preparation với hai gates còn mở; không tự commit/push/merge/deploy/activate live.

### Review — 2026-12-05 — Codex

- Decision: **REQUEST CHANGES**. Review actual tracked/untracked diff và exact Re-Test snapshot; cùng Codex session, không có reviewer/agent thứ hai.
- R1 — Medium, confirmed: session-read429 giữ retryAt nhưng refresh/error UI không chặn; logout429 mất retryAt sau reconcile và cho POST lại ngay. AC7 chưa đạt dù login/MFA cooldown đã có.
- Fresh evidence: Vite source-loader probe tái hiện immediate duplicate attempts; Chromium với response429 + Retry-After60 cho2 logout POST trong130ms và session retry GET trong53ms. Chỉ fixtures synthetic/local test server, không live gateway evidence. Server/browser đã đóng.
- Re-Test source fingerprints khớp66 FE files; full checks lịch sử trên cùng snapshot vẫn134/134 Vitest,7 default/demo +4 Auth browser PASS. Coverage chưa có cooldown read/logout429 nên không mâu thuẫn với finding mới. F1/F2 vẫn fixed.
- Review AC table: **13 PASS, AC7 FAIL, AC13/AC16 BLOCKED**. Native zoom/screen reader và live gateway prerequisites vẫn mở; real Auth default false.
- Report: [Review report](../reports/2026-12-05/2026-12-05-fe-transport-auth-session-login-review.md). Ignored artifacts: `.test-data/fe-auth-session-review/` với snapshots, repro JSONs và screenshots.
- Không sửa implementation/tests/config/plan, không BE/contracts/gateway/dependencies hoặc remote mutations. Chỉ report/handoff và diagnostic evidence.
- Next: `$cook` sửa R1 trong approved FE plan, rồi `$test` trước Review mới. Không tự chuyển stage hoặc kích hoạt live.

### Cook sửa R1 — 2026-12-05 — Codex

- Authorization: user “`$cook sửa R1`”; approved FE-only plan, existing `feat/fe-auth-session@365ca45` worktree. Preflight/snapshot khớp cuối Review, staged diff trống; không chuyển branch hoặc import user work.
- Status: **DONE — R1 implemented, Cook verification PASS**; formal Test/Review mới chưa chạy. Giữ Review REQUEST CHANGES và Re-Test cũ làm lịch sử.
- T4: refresh chặn read429 trước retryAt; logout giữ deadline riêng qua reconcile/visibility và cả read429 trung gian, chặn POST trước hạn, clear ở anonymous/success/dispose.
- T5: hai pages dùng RetryAction cho countdown/disabled native action; timer không gửi request hoặc đổi focus, hết hạn chỉ mở nút. Header thiếu/sai không bịa delay. Minor deviation là helper feature-local mới21 dòng, không dependency/refactor forms cũ.
- T4/T5/T7: thêm9 unit/component cases và3 browser cases; giữ assertions F1/F2 và browser synchronization cũ. Red trước sửa **7 fail/29 pass**; targeted sau sửa36/36 pass. Fresh typecheck/build PASS, **143/143 Vitest**, **7 Auth +7 default/demo Chromium PASS**. Countdown60→1, keyboard explicit retry, no POST replay được assert bằng controlled clocks.
- Changed this Cook:4 production files (session,2 pages,new RetryAction),2 test modules,Auth browser spec vàREADME; report/handoff. Other FE files/config/parser/manifests/lockfiles/BE/contracts/gateway được giữ nguyên; no remote mutations.
- Report: [Cook R1 report](../reports/2026-12-05/2026-12-05-fe-transport-auth-session-login-cook-r1.md). Evidence/snapshots/focused diff/actual exit logs/screenshots: ignored `.test-data/fe-auth-session-r1/`.
- Limits: native zoom/screen-reader AC13 và live gateway T9/AC16 vẫn BLOCKED; flag false. Next: **`$test`** lại R1 trước Review mới, không tự chuyển stage hoặc bật live.

### Test R1 — 2026-12-05 — Codex

- Status: **PARTIAL — R1/AC7 FIX VERIFIED**,14 AC PASS,0 FAIL,AC13/AC16 BLOCKED. Không thay Review REQUEST CHANGES cũ thành approval; Review mới chưa chạy.
- Actual working diff trên `feat/fe-auth-session@365ca45` được đọc gồm untracked files;67 FE fingerprints đầu lượt khớp cuối Cook R1, staged diff trống.
- Fresh checks: typecheck/build exit0; **148/148 Vitest /11 files**, **7 Auth fixture +7 default/demo Chromium PASS**, đều qua lần đầu. No failure/retry/sleep workaround.
- Added5 scoped tests:4 cases missing/invalid Retry-After qua actual decoder→read/logout UI và1 timer deadline-update/expiry/unmount cleanup. Chỉ2 test modules đổi, giữ assertions cũ; production/config/model/browser spec không đổi.
- R1 evidence: action guards trước/sau hạn,read60s/logout60s độc lập khi reconcile read10s,visibility safe reads không xóa logout deadline,countdown60→1 và Enter explicit retry; expiry không auto-request. F1/F2 vẫn xanh.
- Hashes/scope/diff/fixture-marker checks PASS; no BE/contracts/gateway/manifests/lockfiles changes. Root tracked/staged source giữ nguyên; không commit/push/merge/deploy.
- Report: [Test R1 report](../reports/2026-12-05/2026-12-05-fe-transport-auth-session-login-test-r1.md). Fresh evidence: ignored `.test-data/fe-auth-session-test-r1/` với command exits/logs,snapshots,test-only diff và screenshots đã xem.
- Limits: screen-reader/native zoom và actual public gateway smoke chưa thực hiện; flag default false. Next: **`$review`** final FE diff; không tự kích hoạt live.

### Review sau R1 — 2026-12-05 — Codex

- Decision: **APPROVE WITH CONDITIONS — FE preparation**. R1 closed, F1/F2 vẫn fixed; không có confirmed code defect mới cần Cook. Cùng Codex session, không có reviewer/agent thứ hai.
- Actual tracked/untracked diff và67 FE fingerprints khớp exact cuối Test R1. R1 guard nằm ở action và UI; logout deadline giữ riêng qua safe reads/read429/visibility, timer không auto-request và cleanup đúng.
- Evidence: Test R1 trên exact snapshot có typecheck/build,148/148 Vitest và7 Auth +7 demo/default Chromium PASS. Fresh Review critical command model/components/pages **45/45 PASS**,exit0. Không lặp full build/browser khi snapshot không đổi.
- AC status: **14 PASS,0 FAIL,AC13/AC16 BLOCKED**. Conditions C1 (Medium Concern): versioned `/csrf`/public gateway/live session enforcement evidence. C2 (Low Concern): screen-reader/native zoom signoff. Đây là gaps chưa kiểm chứng, không phải code defect mới; flag default false.
- Minor RetryAction helper deviation đã ghi trong Cook là phù hợp3 call sites/2 pages, không thêm dependency hoặc broaden auth policy. Scope vẫn FE/docs, no BE/contracts/gateway/dependency changes.
- Full report: [Review sau R1](../reports/2026-12-05/2026-12-05-fe-transport-auth-session-login-review-r1.md). Fresh evidence: ignored `.test-data/fe-auth-session-review-r1/` với snapshots,status,critical command/log và preservation summary.
- Read-only implementation/tests/config/plan được giữ; no stage/commit/push/merge/PR/deploy. Previous REQUEST CHANGES report giữ lịch sử; current snapshot nhận decision có điều kiện này.
- Next: hoàn tất evidence C1/C2 trước mốc live/full accessibility; không cần Cook thêm cho R1. Git integration/activation chỉ thực hiện khi user yêu cầu riêng.

### User-requested local containers — 2026-12-05 — Codex

- User yêu cầu build containers tuần tự để test local. Task đóng gói local đã thực thi trên feature worktree;12 final images exit0,14 containers chạy +3 init exit0,không OOMKilled. FE http://localhost:3000/login.
- Local-only overlay bật Auth qua Nginx/Kong,không đổi production defaults/application code/shared gateway policy. Account/secret local riêng trong ignored `infrastructure/local/.env`;67 reviewed FE file hashes giữ nguyên.
- Actual browser no interception: login200,reloadme/csrf200,wrong-CSRF403,logout200 rồime401. Đây là evidence mới cho local password/session flow; chưa MFA202/versioned `/csrf` hoặc screen-reader/native zoom nên không đóng toàn bộ AC13/AC16.
- Local container report (`2026-12-05-local-containers-cook.md`, chưa từng được commit vào repo),local instructions (`infrastructure/local/README.md`, chưa từng được commit vào repo). Chat/Retrieval process live200 nhưngreadiness503 do prerequisites riêng. Stack được giữ chạy cho user.
