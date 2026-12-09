# Re-Test: FE Auth sau sửa F1/F2

- Task ID: `2026-12-05-fe-transport-auth-session-login`.
- Date: 2026-12-05.
- **Overall status: PARTIAL.** Automated FE verification PASS, F1/F2 được xác nhận đã sửa; còn AC13 và AC16 chưa đủ bằng chứng. Không còn failed check ở trạng thái cuối.
- Inputs: [approved plan](../../plans/2026-12-05/fe-transport-auth-session-login.md), [Test FAIL trước sửa](2026-12-05-fe-transport-auth-session-login-test.md), [Cook fixes](2026-12-05-fe-transport-auth-session-login-cook-fixes.md), [handoff](../../handoffs/2026-12-05-fe-transport-auth-session-login.md).
- Report này cập nhật trạng thái hiện tại sau fixes; giữ nguyên report Test FAIL cũ làm lịch sử red→green. Chưa thực hiện Review hoặc bật live.

## Scope and tested state

- Worktree: `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-fe-auth-session`.
- Branch/HEAD/base: `feat/fe-auth-session@365ca45a34c609962f05836fb3ecd0b0118258b4`. Feature diff chưa commit; staged diff trống.
- Đã đọc actual tracked diff, Git status và toàn bộ danh sách untracked feature files, source sửa F1/F2, Auth/session/forms/routes/providers, test modules và hai browser configs; không dựa riêng Cook report.
- Fresh snapshot đầu lượt khớp exact Cook-fixes fingerprints. Production source không đổi trong re-Test. Một browser spec được bổ sung hai assertion để đồng bộ navigation; không xóa/nới assertion và không sửa production/config.
- Node `v24.14.0`, npm `11.9.0`; FE scripts lấy từ `apps/web/package.json`, Chromium của Playwright đã sẵn. Không cài dependency hoặc sửa lockfile trong lượt này.
- Đọc skill Test, frontend-testing và frontend-security. Root Node suites không bao phủ FE; không coi chúng là FE verification.

## Commands and results

Output của re-Test đặt riêng tại ignored `.test-data/fe-auth-session-retest/`, giữ logs và screenshots Cook/Test trước đó nguyên trạng. JSON ghi actual subprocess exit codes.

| Exact command / check | Exit | Result |
| --- | --- | --- |
| `npm run typecheck --prefix apps/web` | 0 | PASS |
| `npm run build --prefix apps/web` | 0 | PASS, 102 modules |
| `npm test --prefix apps/web -- --run` | 0 | **PASS, 134/134 tests, 11 files**, gồm hai regression gốc |
| `npm run test:e2e --prefix apps/web -- --workers=1 --output=/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-fe-auth-session/.test-data/fe-auth-session-retest/browser-demo` | 0 | PASS, 7 default/demo Chromium cases |
| `npm run test:e2e --prefix apps/web -- --config=playwright.auth.config.ts --workers=1 --output=/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-fe-auth-session/.test-data/fe-auth-session-retest/browser-auth` — lần đầu | 1 | 3 passed, 1 failed tại Back-navigation synchronization, phân tích bên dưới |
| `npm run test:e2e --prefix apps/web -- --config=playwright.auth.config.ts --workers=1 --grep=lost login response --repeat-each=5 --output=/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-fe-auth-session/.test-data/fe-auth-session-retest/browser-recovery-repeat` | 1 | Reproduce flaky sequence: 3 passed / 2 failed |
| Cùng grep/repeat, sau thêm UI synchronization, `--output=/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-fe-auth-session/.test-data/fe-auth-session-retest/browser-recovery-synchronized` | 0 | PASS, 5/5 consecutive runs |
| `npm run test:e2e --prefix apps/web -- --config=playwright.auth.config.ts --workers=1 --output=/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-fe-auth-session/.test-data/fe-auth-session-retest/browser-auth-final` | 0 | **PASS, 4/4 Auth fixture Chromium cases** |
| `git diff --check` | 0 | PASS |
| Production fingerprints / original regression modules / scope and dependency checks | 0 | PASS; production không đổi trong Test, tests F1/F2 nguyên vẹn, no BE/contracts/gateway/manifest/lockfile changes |
| Build fixture-marker scan, Auth source sink inspection | 0 | PASS; không synthetic Auth fixture data trong bundle, không thêm storage/log/rawHTML/internal credential sinks |
| FE lint/formatter | — | SKIP: manifest không có scripts |
| Root backend/OPA suites | — | SKIP: ngoài diff FE, không kiểm chứng FE bằng root Node suite |
| Native browser zoom / screen-reader exercise | — | Chưa chạy; coverage keyboard, responsive và CSS zoom200% ghi riêng |
| Live public gateway smoke | — | BLOCKED; thiếu public environment, versioned `/csrf` và account/MFA handoff |

Typecheck/build/unit chạy trên exact production source hiện tại. Sau đó chỉ browser test synchronization đổi, nên không cần lặp build/unit không liên quan. Browser Auth cuối chạy lại toàn bộ suite sau đổi test.

## F1 and F2 verification

| Finding trước đó | Status hiện tại | Evidence |
| --- | --- | --- |
| F1 — array-shaped platformRole lọt decoder | **FIX VERIFIED** | `authApi.test.ts`: “rejects array-shaped platformRole instead of coercing it into a valid profile” PASS. Source so sánh trực tiếp với string literals và không dùng `as AuthAccount` để che dữ liệu sai |
| F2 — email mất sau uncertain login reconcile401 | **FIX VERIFIED** | `AuthPages.test.tsx`: “retains the entered email when a lost login response reconciles to no session” PASS. Browser fixture mới xác nhận email retained, password rỗng, một POST, storage rỗng và draft không tồn tại sau hoàn tất đi/Back giữa hai family |

Hai module có regression F1/F2 được so hash với trước fixes và giữ nguyên. Không nới expected values hoặc bỏ test để công nhận fixes.

## Browser failure investigated and test correction

Lần đầu Auth suite thất bại ở assertion email phải rỗng **sau mở demo rồi Back**; các assertion chính về email retained sau lỗi mạng, password clear, no POST replay và storage rỗng đã qua. Đây không phải hai regression F1/F2 còn đỏ.

- Repro nguyên bản: recovery fixture → click “Xem bản demo” → chỉ chờ URL `/demo/login` → lập tức `page.goBack()` → đôi lúc real form cũ vẫn có email.
- Repeat sequence nguyên bản 5 lần: 2 fail / 3 pass. Giữ cả logs và trace, không bỏ lần failed rồi chỉ báo lần xanh.
- Trace cho thấy URL cập nhật trước khi React hoàn tất render route đích; test chưa xác nhận demo UI xuất hiện trước khi phát navigation ngược. URL match đơn lẻ không chứng minh route family cũ đã unmount.
- Chỉnh **chỉ test** `apps/web/e2e/auth.fixture.spec.ts`: thêm `await expect(page.getByRole("button", { name: /Sinh viên/ })).toBeVisible()` trước Back, và assert `/login` sau Back. Giữ assertion email rỗng, password/storage/no-replay checks nguyên trạng. Không thêm sleep, retries tự động hoặc tăng timeout.
- Với destination UI được quan sát rõ, 5 repeat liên tiếp và full4 Auth suite đều PASS. Kết luận kiểm thử là completed-route lifecycle được chứng minh; không quảng cáo mọi tổ hợp interrupted navigation là đã exhaustively verified.
- Đây là timing flaw trong browser case mới thêm ở Cook fixes, không phải regression demo/FE cũ được xác nhận. Baseline `365ca45` không có case này hoặc Auth modules tương ứng.

Evidence: `browser-auth.log`, `browser-recovery-repeat.log` và failed traces; `browser-recovery-synchronized.log`, `browser-auth-final.log`; exact change ở `test-only-change.diff`.

## Acceptance criteria

`PASS` dưới đây chỉ áp dụng mức FE/contract fixture, không phải backend security chứng nhận.

| AC | Status | Evidence / remaining limit |
| --- | --- | --- |
| AC1 — route split | PASS | App/page tests, default browser `/`→`/login`, link demo, `/signup` alias và guards; quick-entry chỉ demo |
| AC2 — shared transport | PASS | 28 shared API tests + 4 HTTP guard tests: business/status/cancellation, credentials/signal/redirect/origin/path, malformed response và shared reject Auth |
| AC3 — Auth DTO decoding | **PASS** | F1 regression qua; adapter200/202/failure/unexpected status cases qua, profile chỉ nhận đúng string enum |
| AC4 — login validation/DTO/submit | PASS | Form/adapter tests exact DTO/remember, normalized email/password bounds, no duplicate mutation; browser request payload assertions |
| AC5 — MFA | PASS | 202 chưa account, OTP string giữ 0 đầu, recovery XOR, expiry/MFA401/no replay và browser completion; không kiểm server MFA thật |
| AC6 — bootstrap/reload | PASS | `/me`+`/csrf` required, partial failure không ready, decoded401 khác malformed401, account restoration và browser reload |
| AC7 — errors / Retry-After | PASS | Session403/429/500/503, login401; valid/missing/invalid Retry-After, no invented countdown; no generic auto-logout |
| AC8 — uncertain POST/recovery | **PASS** | F2 regression qua; deferred POST/reconcile same/different identity, no factor replay, browser email retained/password clear/one POST, Back sau completed demo render |
| AC9 — logout | PASS | CSRF header, success clear/cache, network403/500 không fake success hoặc replay; browser fixture logout |
| AC10 — stale lifecycle | PASS | Controlled read sau dispose/new lifecycle, visibility/pageshow safe reads, family cache disposal. Không claim kiểm hết concurrency browsers/upstreams |
| AC11 — demo isolation | PASS | Zero Auth requests ở demo/default tests, no AuthAccount→DemoUser/course fixtures, returning real rebootstrap; 7 demo/default browser cases |
| AC12 — sensitive data boundary | PASS | Source sinks/build marker/storage assertions, hostile metadata inert/no avatar fetch; không real secret trong tests |
| AC13 — responsive/accessibility | **BLOCKED** cho full signoff | Keyboard/errors/focus, 390/1440px, long text và CSS zoom200% pass; screen reader và native zoom chưa exercise, không coi CSS zoom thay thế |
| AC14 — default-disabled | PASS | Config/page/browser default-off, zero Auth network, generic unavailable + demo link; no runtime fixture fallback |
| AC15 — FE checks/preservation | **PASS** | Fresh typecheck/build/134 tests và final11 browser PASS, scope/hashes/diff checks pass; initial browser failures + test correction được ghi đầy đủ |
| AC16 — live gateway | **BLOCKED** | Chưa có public Kong/browser cookie/Origin/CSRF/revocation/MFA evidence với account thật; live flag false |

**14 AC PASS, 0 FAIL, 2 BLOCKED → PARTIAL**. Có thể tiếp Review cho FE preparation; chưa đủ bằng chứng bật live hoặc chấp nhận full accessibility signoff.

## Regression and coverage analysis

- Test trước sửa đã chạy base `365ca45` trong `/tmp/fe-auth-session-test-base-20261205`: 58/58 original tests PASS, artifacts ở `.test-data/fe-auth-session-test/baseline-unit.*`. Re-Test không chạy baseline lại vì production checks hiện không fail và không có thay đổi baseline để giải quyết; dùng bằng chứng đã ghi rõ là historical.
- F1/F2 thuộc feature Auth mới; original failed test evidence được giữ nguyên. Fresh134 suite chứng minh fixes qua cùng assertions từng đỏ.
- Auth browser vẫn intercept HTTP fixture, `/csrf` source-derived. Không chứng minh cookie HttpOnly thật, SameSite/CORS/CSRF/Origin enforcement, revocation hoặc tenant authorization. Không đổi BE/gateway để che các dependency này.
- Screen reader/native browser zoom chưa vận hành. Screenshots fresh mobile account và desktop MFA được xem trực tiếp; labels/controls/focus quan sát rõ trong viewport thử. Automated CSS zoom200% chỉ là layout probe.
- Các test không bao phủ mọi race giữa hai tab/cookie đổi trong nhiều request; không polling/realtime cross-tab trong scope.
- Không thêm test credentials vào runtime bundle; không log password/token/factor thật hoặc bật real Auth.

## Preservation and artifacts

- Không sửa production source/config hoặc BE/dependency trong re-Test. Một file browser test thay đổi như giải thích; không stage/commit/push/merge/PR/deploy.
- Root user work, old transport/staged demo worktree và previous evidence được giữ nguyên. Handoff task ở root được append pointer tới re-Test report; feature handoff có relative link.
- `.test-data/fe-auth-session-retest/` có `source-before.json`, `source-after.json` (trước chỉnh test), `source-final.json`, `git-before.txt`, `tracked.diff`, `checks.json`, browser command/exit JSONs/logs/traces/screenshots, `preservation.json`, `test-only-change.diff` và `summary.json`.
- Recommended next stage: **`$review` cho FE preparation**, dựa trên diff hiện tại và report PARTIAL; ghi rõ AC13/AC16 còn mở. Không tự chuyển Review hoặc triển khai live trong lượt này.
