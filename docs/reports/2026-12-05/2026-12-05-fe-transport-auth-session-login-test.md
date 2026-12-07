# Test: FE transport, Auth adapter, session và đăng nhập

- Task ID: `2026-12-05-fe-transport-auth-session-login`.
- Date: 2026-12-05.
- **Overall status: FAIL.** Hai lỗi có ca hồi quy tái hiện được; chưa đủ điều kiện chuyển Review để chấp nhận implementation.
- Plan: [approved plan](../../plans/2026-12-05/fe-transport-auth-session-login.md), hướng A FE-only, Auth live mặc định chưa bật.
- Cook input: [Cook report](2026-12-05-fe-transport-auth-session-login-cook.md), [handoff](../../handoffs/2026-12-05-fe-transport-auth-session-login.md).

## Scope, environment and tested diff

- Worktree `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-fe-auth-session`, branch `feat/fe-auth-session`, HEAD/base `365ca45a34c609962f05836fb3ecd0b0118258b4`; feature code chưa commit. Staged diff trống.
- Đã đọc actual tracked diff, `git status`, danh sách file mới chưa track và nội dung các module/test mới; không chỉ dựa vào Cook report. Demo component được so với source base: chỉ đổi tên export và relative import khi move.
- Node `v24.14.0`, npm `11.9.0`; commands lấy từ `apps/web/package.json`; Playwright Chromium đúng revision đã có trong cache. Không đổi dependency/lockfile.
- Đọc skill Test, frontend-testing và frontend-security tại checkout gốc. Những mô tả discovery cũ về frontend trống không được dùng thay cho code hiện tại.
- Test chạy lại typecheck/build/Vitest, hai browser configs, kiểm scope/build markers và baseline. Auth browser dùng intercepted contract fixtures; không dùng account thật/gateway thật.
- Test thêm **12 ca** trong đúng ba module kiểm thử đã có trong scope: `api/authApi.test.ts`, `model/authSession.test.ts`, `pages/AuthPages.test.tsx`. Gồm DTO role sai kiểu, email recovery, Retry-After thiếu/sai, logout403/500, MFA401, pageshow và hostile profile text. Không sửa production source/config, không xóa/nới ca cũ.

## Commands and results

Các lệnh trừ baseline chạy tại feature worktree. Output browser dùng đường dẫn riêng để giữ evidence Cook và user test-results nguyên trạng.

| Command / check | Exit | Result |
| --- | --- | --- |
| `npm run typecheck --prefix apps/web` trước và sau bổ sung tests | 0 | PASS |
| `npm run build --prefix apps/web` | 0 | PASS, 102 modules; production source không thay đổi sau build |
| `npm test --prefix apps/web -- --run` lúc bắt đầu Test | 0 | PASS, 122/122 ca hiện hữu, 11 files |
| `npm test --prefix apps/web -- --run src/features/auth/api/authApi.test.ts src/features/auth/pages/AuthPages.test.tsx` sau thêm hai repro đầu tiên | 1 | FAIL, 19 passed / 2 failed; F1/F2 |
| `npm test --prefix apps/web -- --run` trên trạng thái cuối | 1 | **FAIL, 132 passed / 2 failed / 134 total; 9 files passed, 2 files failed** |
| `npm run test:e2e --prefix apps/web -- --workers=1 --output=/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-fe-auth-session/.test-data/fe-auth-session-test/browser-demo` | 0 | PASS, 7 Chromium cases; default-disabled + demo 390/768/1440px |
| `npm run test:e2e --prefix apps/web -- --config=playwright.auth.config.ts --workers=1 --output=/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-fe-auth-session/.test-data/fe-auth-session-test/browser-auth` | 0 | PASS, 3 Chromium fixture cases; account/MFA/reload/logout 390/1440px, keyboard error recovery và CSS zoom200% |
| Base `365ca45`: cùng `npm test --prefix apps/web -- --run` ở detached scratch worktree | 0 | PASS, 58/58 baseline tests, 5 files |
| `git diff --check` | 0 | PASS |
| Source hashes before/after Test | 0 | Chỉ ba `.test.*` modules đổi; production files không đổi |
| Scope + manifest/lockfile byte checks | 0 | Không services/contracts/infrastructure/packages hoặc manifest/lockfile thay đổi |
| Build scan synthetic Auth markers | 0 | Không có synthetic-csrf/account-test-1/private detail trong build assets |
| FE lint/formatter | — | SKIP: manifest không có script tương ứng |
| Root Node/backend/OPA suites | — | SKIP: không sửa các module này; root suite không kiểm FE |
| Live gateway smoke | — | BLOCKED: chưa có public environment, versioned `/csrf` và active account/MFA handoff |

Evidence mới ở ignored `.test-data/fe-auth-session-test/`: `checks.json`, `final-checks.json`, logs typecheck/build/unit, `regressions.log`, browser logs/results/screenshots, `baseline-unit.log`, `source-before.json`, `source-after.json`, `test-stage-changes.json`, `source-preservation.json`, `tracked.diff`. JSON chứa actual exit codes của từng subprocess, không lấy exit của wrapper Python thay cho exit test.

## Failures and reproduction

### F1 — Medium — profile decoder chấp nhận platformRole sai kiểu

- Location: [authApi.ts](../../../apps/web/src/features/auth/api/authApi.ts), dòng 56–58; test [authApi.test.ts](../../../apps/web/src/features/auth/api/authApi.test.ts), dòng 39.
- Repro: `GET /me` trả HTTP200 `{code:"success", account:{...validAccount, platformRole:["user"]}}`; gọi `api.getMe()`.
- Expected: reject bằng `invalid-response`, theo Auth schema yêu cầu `platformRole` là string enum và AC3.
- Actual: Promise resolve account có `platformRole: ["user"]`.
- Cause: `String(a.platformRole)` biến array một phần tử thành `"user"` để qua enum check; sau đó decoder trả lại array gốc dưới assertion `AuthAccount`.
- Impact: runtime DTO boundary không thực hiện đúng contract. Đây là lỗi xác minh dữ liệu FE; bằng chứng này **không** chứng minh bypass authorization backend.
- Suggested Cook fix: kiểm type/string enum trực tiếp trước khi tạo AuthAccount; giữ test array này, cân nhắc thêm các kiểu JSON sai tương tự.
- Repro command: `npm test --prefix apps/web -- --run src/features/auth/api/authApi.test.ts`.

### F2 — Low — mất email sau lỗi mạng login và reconcile về anonymous

- Location: [LoginPage.tsx](../../../apps/web/src/features/auth/pages/LoginPage.tsx), dòng 13–16; [LoginForm.tsx](../../../apps/web/src/features/auth/components/LoginForm.tsx), dòng 5; [authSession.ts](../../../apps/web/src/features/auth/model/authSession.ts), nhánh login uncertain → verify → anonymous.
- Test: [AuthPages.test.tsx](../../../apps/web/src/features/auth/pages/AuthPages.test.tsx), dòng 73.
- Repro: bootstrap `/me` trả Auth401; nhập email/password; POST login bị lỗi mạng; safe read `/me` tiếp tục trả Auth401.
- Expected: về login và giữ email không nhạy cảm để người dùng thử lại, theo BA đã duyệt “Giữ email khi lỗi” và recoverable form/session flow.
- Actual: có thông báo đăng nhập lại nhưng email input rỗng.
- Cause: phase `checking` unmount LoginForm; khi anonymous quay lại, `useState("")` tạo form mới, không có owner giữ email qua reconciliation.
- Password/factor không được persist để sửa lỗi này. Suggested Cook fix: giữ riêng email ở lifetime phù hợp hoặc giữ form state qua uncertain read, đồng thời vẫn clear password/factor khi rời bước theo plan.
- Repro command: `npm test --prefix apps/web -- --run src/features/auth/pages/AuthPages.test.tsx`.
- Không có bằng chứng tự gửi lại POST trong repro; phần no-replay được kiểm riêng. Lỗi nằm ở việc phục hồi input của uncertain-login journey.

Hai repro đều deterministic với injected responses, không cần live environment, sleep hoặc sửa assertion để tái hiện.

## Baseline and regression analysis

Tạo detached scratch worktree `/tmp/fe-auth-session-test-base-20261205` ở đúng base `365ca45`; dùng dependency đã cài, chạy baseline Vitest với exit0/58 tests. Scratch được giữ cho reproducibility; không reset/stash hoặc chuyển branch user.

Các file Auth adapter/session/LoginForm mới **không tồn tại ở base**; base chỉ có demo auth. Vì vậy không thể chạy hai new-feature repro nguyên xi trên base mà vẫn có modules tương ứng. Đây là defect trong implementation Auth mới, không phải ca Auth thật đã thất bại từ main trước đó. Baseline không chứng minh backend/gateway pass; chỉ xác nhận suite demo FE gốc pass.

Trong feature, 122 ca hiện hữu chạy lại pass trước khi thêm coverage; khi bổ sung 12 ca cần thiết, 10 ca mới pass và 2 ca mới lộ F1/F2. Final suite đỏ vì hai defects còn nguyên, không phải do thay đổi production trong stage Test.

## Acceptance criteria mapping

Statuses là `PASS`, `FAIL`, hoặc `BLOCKED`; pass ở đây chỉ đúng mức FE/fixture đã ghi, không tự nâng thành live guarantee.

| AC | Status | Evidence / limit |
| --- | --- | --- |
| AC1 — real/demo routes | PASS | App/page route cases và default-disabled Chromium chứng minh `/login`, `/demo/login`, account redirects, legacy signup và demo entry/guards |
| AC2 — shared transport | PASS | 28 apiClient + 4 HTTP tests: status matrix, cancellation fetch/body, guard/signal/credentials, malformed fallback và shared reject Auth |
| AC3 — Auth DTO decoding | **FAIL** | F1: array-shaped platformRole lọt decoder. Những ca 200/202/failure/malformed khác hiện pass không bù được lỗi schema này |
| AC4 — validation/DTO/duplicate submit | PASS | AuthForms validates email/password, unchanged password/remember; lock double-submit, adapter exact login DTO và browser requests. Email recovery defect được tính tại AC8 journey |
| AC5 — MFA | PASS | Form OTP leading-zero/recovery, 202 không account, expiry không gửi factor, MFA401 không expose account hoặc bootstrap loop; fixture browser factor success. Server MFA enforcement chưa được chứng minh |
| AC6 — bootstrap/reload | PASS | Session tests account + CSRF required, mixed success/error, decoded401 phân biệt malformed401; restored account page dùng safe reads và browser reload |
| AC7 — error semantics/Retry-After | PASS | Session read403/429/500/503 mask account; login401 là form error. Valid delay và 5 ca missing/invalid Retry-After pass; không tự dựng countdown |
| AC8 — uncertain POST/recovery | **FAIL** | Safe-read reconciliation/no replay và wrong-identity tests pass; F2 làm mất email khi uncertain login về anonymous, trái yêu cầu giữ input recoverable đã duyệt |
| AC9 — logout | PASS | CSRF header, success clear, network failure reconciliation và logout403/500 không fake success/replay; browser fixture logout. Live revocation nằm AC16 |
| AC10 — stale reads/lifecycle | PASS | Controlled read resolve sau dispose/new lifecycle không hồi sinh state; visibility và persisted pageshow trigger safe revalidation; query-family cache disposal test |
| AC11 — demo isolation | PASS | Default/demo zero Auth requests, real profile không courseIds/DemoUser, return account rebootstrap; 7 demo/default browser cases và demo component move comparison |
| AC12 — data/secret boundary | PASS | Hostile profile render inert/no img, source sink inspection, build marker scan, browser storage empty. Không dùng real secrets để chứng minh production logging policy |
| AC13 — accessibility/responsive/zoom | **BLOCKED** cho nghiệm thu đầy đủ | Keyboard/error/focus và screenshots390/1440, text dài/CSSzoom200% pass. Chưa kiểm bằng screen reader hoặc native browser zoom. `orca` binary có trên máy nhưng không được vận hành/xác minh trong lượt này; không gọi đó là screen-reader pass |
| AC14 — default-disabled | PASS | Config tests + page test + default Chromium: zero Auth network, generic unavailable và demo link; không runtime mock fallback |
| AC15 — checks/preservation | **FAIL** | Typecheck/build/10 Chromium/diff/preservation pass, nhưng required Vitest final còn 2 failures |
| AC16 — actual gateway | **BLOCKED** | Thiếu bàn giao Auth/Platform/QA; không interception-free browser/live cookie/CSRF/Origin/revocation evidence. Flag mặc định false |

Summary: 11 AC PASS, 3 FAIL (AC3/AC8/AC15), 2 BLOCKED (AC13/AC16).

## Coverage and environment limitations

- Screen-reader/native zoom signoff chưa có. CSS zoom probe không thay thế native zoom; ảnh fresh của mobile account và desktop MFA đã xem bằng image viewer, nội dung/control/focus hiện rõ trong các kích thước kiểm.
- Không chạy true cross-tab cookie race, real cookie revocation hoặc Origin/CSRF server denial: browser Auth spec dùng route interception. Server authorization nằm ngoài FE-only scope và chưa đạt mốc live.
- Các state/error/race test không exhaust mọi tổ hợp concurrency. Đã kiểm request cũ sau dispose, duplicate POST, identity mismatch, failed logout reconciliation và restored-page revalidation; không claim race-free trên mọi browser/upstream.
- Không mới cài/sửa backend, gateway, contract hoặc environment secret; `/csrf` vẫn source-derived và live chưa bật.
- User root work/untracked test-results, staged demo import và transport old worktree được giữ nguyên. Trong Test chỉ sửa ba test modules và thêm report/handoff; source hash evidence xác nhận không sửa production để làm tests xanh.

## Recommended next action

Quay lại **`$cook` sửa F1 và F2 trong approved scope**, giữ nguyên hai ca đang đỏ. Sau sửa, chạy lại targeted regressions, full FE suite/typecheck/build và phần browser bị ảnh hưởng; cập nhật evidence trước Review. Không mở live gate chỉ vì fixes FE pass.

Không tự bắt đầu Cook/Review trong lượt Test này; không commit/push/merge/deploy.
