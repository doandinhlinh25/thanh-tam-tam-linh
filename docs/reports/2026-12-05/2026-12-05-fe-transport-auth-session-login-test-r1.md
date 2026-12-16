# Test: FE Auth sau sửa R1

- Task: `2026-12-05-fe-transport-auth-session-login`.
- Date: 2026-12-05.
- **Overall status: PARTIAL.** R1/AC7 **FIX VERIFIED**; toàn bộ automated FE checks PASS. AC13 và AC16 còn thiếu bằng chứng, không công nhận live hoặc full accessibility signoff.
- Inputs: [approved plan](../../plans/2026-12-05/fe-transport-auth-session-login.md), [Review R1](2026-12-05-fe-transport-auth-session-login-review.md), [Cook R1](2026-12-05-fe-transport-auth-session-login-cook-r1.md), [handoff](../../handoffs/2026-12-05-fe-transport-auth-session-login.md).
- Report mới ghi trạng thái hiện tại; giữ nguyên Test FAIL, Re-Test và Review REQUEST CHANGES cũ làm lịch sử. Chưa thực hiện Review mới.

## Scope and environment

- Worktree `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-fe-auth-session`, branch `feat/fe-auth-session`, base/HEAD `365ca45a34c609962f05836fb3ecd0b0118258b4`; implementation uncommitted, staged diff trống.
- Đã đọc actual tracked diff và untracked modules/tests/configs, không dựa riêng Cook report. Range base…HEAD trống; source thực tế nằm ở working tree.
- Fresh snapshot67 FE files đầu Test khớp exact cuối Cook R1. Đã kiểm session action guards, RetryAction timer, consuming pages, Auth decoder/config, HTTP, route/cache/provider boundaries và các assertions browser/model/pages.
- Node `v24.14.0`, npm `11.9.0`, Linux; scripts đọc từ `apps/web/package.json`. Chromium đã có, không cài/nâng dependency. Browser configs dùng dedicated Vite ports4173/4174, strictPort và không reuse server.
- Test thêm5 cases trong2 module tests hiện có; production/config/browser specs không đổi. Tất cả checks bên dưới chạy sau khi thêm coverage, trên cùng production source cuối Cook.

## Exact commands and results

Logs, exact command argv và actual subprocess exit codes lưu riêng tại ignored `.test-data/fe-auth-session-test-r1/`. Đây là kết quả chạy mới trong lượt Test này.

| Command / check | Exit | Result |
| --- | --- | --- |
| `npm run typecheck --prefix apps/web` | 0 | PASS |
| `npm run build --prefix apps/web` | 0 | PASS,103 modules |
| `npm test --prefix apps/web -- --run` | 0 | **PASS148/148 tests,11 files** |
| `npm run test:e2e --prefix apps/web -- --config=playwright.auth.config.ts --workers=1 --output=/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-fe-auth-session/.test-data/fe-auth-session-test-r1/browser-auth` | 0 | **PASS7/7 Auth fixture Chromium** |
| `npm run test:e2e --prefix apps/web -- --workers=1 --output=/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-fe-auth-session/.test-data/fe-auth-session-test-r1/browser-demo` | 0 | **PASS7/7 default/demo Chromium**,390/768/1440px |
| `git diff --check`, scope/fingerprints/test-preservation/build-marker checks | 0 | PASS; production unchanged, existing assertions preserved, no BE/contracts/gateway/dependency changes |
| FE lint/formatter | — | SKIP: manifest không có scripts |
| Root Node/backend/OPA suites | — | SKIP: không thuộc diff FE và không thay cho FE verification |
| Screen-reader/native browser zoom exercise | — | Chưa thực hiện; không coi CSS zoom là native zoom |
| Live public gateway smoke | — | BLOCKED: chưa có environment/contract/account handoff và cookie/Origin/CSRF/revocation evidence thật |

Không có failed command hoặc failed assertion trong lượt Test này; không thêm retry/sleep/timeout workaround và không sửa expectation để làm xanh. Cảnh báo NO_COLOR/FORCE_COLOR của tooling không làm check fail.

## R1 verification and added coverage

| Behavior | Result | Evidence |
| --- | --- | --- |
| `/me` hoặc `/csrf`429 có Retry-After60 | PASS | Model cases gọi refresh/revalidate trước hạn không tạo request;59999ms vẫn chặn,60000ms chỉ có request khi action được gọi chủ động |
| Logout429 qua safe reconciliation và visibility refresh | PASS | Deadline logout không mất sau reads thành công; POST không phát lại trước hạn; browser sau expiry vẫn chỉ1 POST cho đến thao tác Enter rõ ràng |
| Logout60s + reconcile read42910s | PASS | Error retry dùng10s của read; read hồi phục sau10s không mở POST logout trước60s |
| Countdown/disabled/manual retry ở `/login` và `/account` | PASS | Component + browser kiểm60→1 giây, disabled trước hạn, enabled sau hạn, không request tự động. Keyboard Enter sau hạn khôi phục account |
| Missing/invalid Retry-After qua HTTP decoder đến UI | PASS | **4 cases mới**: read/logout × header thiếu/`garbage`; decoded429 hiện lỗi tổng nhưng không countdown giả, nút enabled và explicit retry thành công. Adapter cases zero/negative/unsafe delay hiện có vẫn PASS |
| Timer lifecycle | PASS | **1 case mới** kiểm thay deadline chỉ còn1 timer, hết hạn còn0, unmount trước hạn còn0, advance clock sau unmount không gọi action |

Hai module sửa trong Test: `apps/web/src/features/auth/pages/AuthPages.test.tsx` (append4 cases) và `components/AuthForms.test.tsx` (imports + append1 case). Giữ toàn bộ tests/assertions cũ. Model regression R1 và browser specs giữ byte content cuối Cook; không thay production, config, fixtures hoặc dependency.

Đã xem trực tiếp screenshots mới ở mobile390px cho read cooldown và desktop cho logout cooldown. Nội dung countdown và nút khóa hiển thị trong card; browser assertions xác nhận countdown không kéo focus khỏi demo link và Enter retry hoạt động sau hạn. Đây không phải screen-reader signoff.

## Acceptance criteria

PASS dưới đây áp dụng mức FE/contract fixtures; server enforcement và môi trường thật thuộc AC16.

| AC | Status | Evidence / limit |
| --- | --- | --- |
| AC1 — route split | PASS | App/page/default browser: `/`→`/login`, real account, demo entry/guards và legacy signup alias; persona chỉ demo |
| AC2 — shared transport | PASS | Shared business/status/cancel/malformed matrix, gateway path/origin/credentials/signal/redirect guards |
| AC3 — Auth decoding | PASS | Operation/status DTO cases, F1 array-shaped platformRole regression; malformed không thành session |
| AC4 — login validation/DTO | PASS | Normalized email, password bounds/raw value, remember, rapid-submit guard và browser payload assertions |
| AC5 — MFA | PASS |202 chưa account, OTP giữ0 đầu/recovery XOR, expiry/error/restart và no replay; browser factor completion |
| AC6 — bootstrap/reload | PASS | `/me`+`/csrf` mới ready, mixed failures mask account, decoded401 khác malformed401; browser reload restore |
| AC7 — context errors/Retry-After | **PASS — R1 FIX VERIFIED** | Fresh model/component/browser cases ở bảng trên; valid/missing/invalid header, read/logout deadlines riêng và no invented countdown |
| AC8 — uncertain POST | PASS | Safe reads/expected identity, no mutation/factor replay; F2 email retained/password cleared/no-replay regression và completed-route Back check |
| AC9 — logout | PASS | Exact CSRF header, mask pending, success clear,403/500/network reconciliation không fake success;429 cũng giữ deadline |
| AC10 — lifecycle/races | PASS | Stale read generation/dispose, visibility/pageshow, query family disposal; timer cleanup mới. Không claim multi-tab/request snapshot atomic |
| AC11 — demo isolation | PASS | Demo zero Auth calls, no AuthAccount→DemoUser/role mapping; separate state/cache lifetime;7 default/demo cases vẫn qua |
| AC12 — sensitive boundaries | PASS | Source/storage/build marker checks và inert metadata/no external avatar; no runtime fixture fallback hoặc secret storage/log sink trong changed Auth source |
| AC13 — responsive/accessibility | **BLOCKED** cho full signoff | Keyboard/focus/errors,390/1440px,long text,CSS zoom200% có evidence; screen reader và native zoom chưa exercise |
| AC14 — default-disabled | PASS | Config/page/default browser không network khi disabled; generic unavailable + demo link; live flag vẫn false |
| AC15 — FE checks/preservation | PASS | Fresh typecheck/build148 tests +14 browser cases, hashes/path/test-preservation/diff checks; không dùng historical checks thay fresh results |
| AC16 — live gateway | **BLOCKED** | Không public gateway smoke thật, `/csrf` còn source-derived, chưa xác minh browser cookie/Origin/CSRF/revocation/MFA thật |

**14 PASS,0 FAIL,2 BLOCKED → PARTIAL.** R1 không còn tái hiện trong các nhánh được kiểm; không suy ra toàn bộ tích hợp live đã đạt.

## Regression analysis and failure details

- Không có failure mới cần phân loại introduced/pre-existing hoặc sửa trong lượt này. Vì không có failed check, không cần tạo baseline worktree mới hoặc chạy lại toàn bộ base suite.
- Baseline scratch `/tmp/fe-auth-session-test-base-20261205` vẫn ở365ca45; source AuthSession/RetryAction mới không tồn tại trên base. Test cũ đã ghi baseline58/58 PASS; đây là **historical evidence**, không phải lượt chạy mới hoặc bằng chứng R1 hiện tại.
- Cook R1 có historical red→green:7 failed/29 passed trước sửa, targeted36/36 sau sửa. Fresh148 suite giữ các ca đó và thêm5 ca coverage, xác nhận chúng xanh mà không nới assertion.
- F1/F2 cũ vẫn PASS trong full suite. Browser navigation synchronization trước đó giữ nguyên; full7 Auth cases qua ngay lần chạy đầu, không lặp đến khi xanh.

## Preservation, gaps and handoff

- Production fingerprints đầu/cuối khớp; chỉ2 test modules được thay đổi trong Test. Existing assertions được kiểm qua prefix/normalized import comparison; Auth API/model/browser regression files nguyên vẹn. Root tracked/staged diff trống, không thao tác worktree khác.
- `.test-data/fe-auth-session-test-r1/` chứa environment/snapshots,tracked diff,status,5 command logs/exit JSONs,`test-only-change.diff`,`preservation.json`,`summary.json` và browser screenshots/output. Không overwrite evidence Cook/Review cũ.
- Source/build scan không tìm các synthetic Auth markers đã chọn hoặc thêm storage/log/rawHTML sink. Phạm vi scan không thay thế security audit/backend authorization checks.
- AC13 cần screen reader/native zoom; AC16 cần Auth/Platform/QA handoff và browser qua public gateway không interception. Fixtures không chứng minh HttpOnly/SameSite/CORS/Origin/CSRF hoặc revocation. Không đổi BE/gateway/contracts để unblock hoặc bật real Auth trong shared environment.
- Không commit/push/merge/PR/deploy, không sửa approved plan hoặc reports lịch sử.

Recommended next stage: **`$review`** final FE diff sau R1 và coverage bổ sung, giữ AC13/AC16 BLOCKED cho đến khi có bằng chứng. Lượt Test dừng ở đây.
