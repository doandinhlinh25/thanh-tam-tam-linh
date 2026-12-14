# Cook: sửa R1 — Retry-After khi kiểm phiên và logout

- Task: `2026-12-05-fe-transport-auth-session-login`.
- Date: 2026-12-05.
- Authorization: user “`$cook sửa R1`”, tiếp tục [approved FE-only plan](../../plans/2026-12-05/fe-transport-auth-session-login.md), theo [Review R1](2026-12-05-fe-transport-auth-session-login-review.md).
- **Status: DONE — R1 implemented, Cook verification PASS.** Chưa chạy stage Test hoặc Review mới; report Review REQUEST CHANGES giữ nguyên làm lịch sử.
- Worktree/branch: `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-fe-auth-session`, `feat/fe-auth-session@365ca45a34c609962f05836fb3ecd0b0118258b4`.

## Summary

Session retry và logout giờ tôn trọng Retry-After hợp lệ tại action boundary và UI. Logout giữ deadline riêng trong memory, vì các lần đọc reconcile/revalidate phải hoạt động mà không mở khóa POST sớm. Nếu lần đọc reconcile cũng429, error page dùng deadline của lần đọc; khi đọc lại thành công, logout vẫn giữ deadline cũ còn hiệu lực.

Hai trang dùng RetryAction để hiện countdown và khóa nút tương ứng. Timer chỉ cập nhật UI, dừng khi hết hạn hoặc unmount, không gửi request và không di chuyển focus. Retry phải do người dùng thực hiện sau hạn. Header thiếu/sai không tạo thời gian chờ giả; parser và login/MFA giữ hành vi đã có. Deadline logout được xóa khi logout thành công, session-read xác nhận anonymous hoặc session owner dispose.

## Preflight and preservation

- Đã đọc Cook và các specialist skills trong plan: Git flow, API integration, architecture, forms, UI, security, testing; kiểm tra actual source và contract Failure429 (`Retry-After` dạng số giây).
- Chạy `git status --short --branch`, `git worktree list`, `git log -5 --oneline`; HEAD khớp plan/review baseline. Tiếp tục nhánh/worktree đã có và đã được user chỉ định sửa, không tạo/chuyển nhánh hoặc rebase theo remote mới.
- Before snapshot66 FE files khớp exact cuối Review. Đã đọc tracked diff và các file feature untracked định sửa; feature/staged state và các lỗi đã sửa trước được giữ nguyên. Không import staged demo worktree cũ.
- Evidence riêng trong ignored `.test-data/fe-auth-session-r1/`: before source copies/hashes, tracked diff/status, red/green logs và command exit JSONs, final hashes/focused diff và browser screenshots. Không overwrite Test/Review evidence cũ.

## File and plan task mapping

| File | Task | Change/reason |
| --- | --- | --- |
| `apps/web/src/features/auth/model/authSession.ts` | T4 | Guard refresh trong read-error cooldown; giữ logout deadline riêng qua reconcile/read failures/revalidation, guard POST và clear ở session boundaries |
| `apps/web/src/features/auth/components/RetryAction.tsx` (new) | T5 | Countdown + disabled native button dùng ở hai pages, không auto-request/focus và có timer cleanup |
| `apps/web/src/features/auth/pages/LoginPage.tsx` | T5 | Retry kiểm phiên dùng thời gian chờ từ state |
| `apps/web/src/features/auth/pages/AccountPage.tsx` | T5 | Retry kiểm phiên và logout dùng countdown/guarded action |
| `apps/web/src/features/auth/model/authSession.test.ts` | T4 | Thêm6 cases: me/csrf trước/sau deadline; logout qua safe refresh; read/logout đồng thời429; thiếu delay cho read/logout |
| `apps/web/src/features/auth/pages/AuthPages.test.tsx` | T5 | Thêm3 cases: countdown/disabled/expiry/manual retry tại login/account và logout; controlled clocks |
| `apps/web/e2e/auth.fixture.spec.ts` | T7 | Thêm3 browser regressions trên real UI với HTTP fixtures: login/account read cooldown, logout qua reconcile/visibility; keyboard retry/no automatic requests |
| `apps/web/README.md` | T8 | Ghi semantics cooldown/manual retry và không bịa thời gian khi header không hợp lệ |
| Task report/handoff | T8 | Ghi changes, failures, commands/evidence và remaining gates |

**Minor deviation:** thêm component feature-local `RetryAction.tsx`, chưa nêu đích danh trong file allowlist ban đầu. Ba call sites trên hai pages cần cùng countdown/native-button behavior; helper21 dòng không thêm dependency hoặc thay kiến trúc. Không refactor LoginForm/MfaForm hay transport/parser ngoài R1.

## Commands and actual results

Các commands chạy tại feature worktree, không dùng root Node suites để chứng minh FE. Logs và JSON ghi actual subprocess exit code; wrapper chỉ thu output không che kết quả.

| Command / check | Actual exit | Result |
| --- | --- | --- |
| `npm test --prefix apps/web -- --run src/features/auth/model src/features/auth/pages` trước sửa production, sau thêm regression | **1** | **FAIL như dự kiến: 7 failed /29 passed /36 total**; lỗi là immediate read retries, mất logout deadline, và enabled UI trước hạn. `red.log` giữ đầy đủ |
| Cùng targeted command sau sửa | 0 | **PASS36/36**,2 files;7 assertions từng đỏ đã xanh, không bỏ/nới test |
| `npm run typecheck --prefix apps/web` | 0 | PASS |
| `npm run build --prefix apps/web` | 0 | PASS,103 modules |
| `npm test --prefix apps/web -- --run` | 0 | **PASS143/143**,11 files; gồm9 cases mới và các regression F1/F2 cũ |
| `npm run test:e2e --prefix apps/web -- --config=playwright.auth.config.ts --workers=1 --output=/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-fe-auth-session/.test-data/fe-auth-session-r1/browser-auth` | 0 | **PASS7/7 Auth fixture Chromium**;4 ca cũ +3 ca R1 mới |
| `npm run test:e2e --prefix apps/web -- --workers=1 --output=/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-fe-auth-session/.test-data/fe-auth-session-r1/browser-demo` | 0 | **PASS7/7 default/demo Chromium**,390/768/1440px |
| `git diff --check`, focused scope/preservation/build-marker checks | 0 | PASS; source delta giới hạn8 FE files trong bảng, dependency/config/parser/source cũ ngoài delta giữ nguyên |
| Lint/formatter | — | SKIP: FE manifest không có scripts |
| Screen reader/native browser zoom | — | Chưa chạy; AC13 full signoff vẫn BLOCKED |
| Browser public gateway thật | — | BLOCKED theo dependencies AC16; không sửa BE/gateway/contracts để né gate |

Không có failure ngoài red run cố ý xác nhận regression; các lượt verification sau sửa đều pass ngay, không thêm retries/sleep hoặc tăng timeout để làm xanh.

## Evidence and behavior checked

- Unit/model kiểm trước hạn59999ms vẫn không call adapter; tới60000ms cũng không tự request, chỉ call khi action được gọi lại. Kiểm cả read `/me` và `/csrf`, safe refresh vẫn chạy khi chỉ logout bị giới hạn, và read10s/logout60s không ghi đè deadline nhau.
- Missing-delay model cases PASS; adapter tests hiện có kiểm missing/zero/garbage/negative/unsafe Retry-After vẫn PASS. Không thay parser để nhận header sai hoặc tự gán delay.
- Browser clocks được kiểm soát bằng Playwright clock, không chờ60 giây thật. `/login` và `/account` hiện60→1 giây, nút disabled trước hạn; visibility không gọi read trong read cooldown; hết hạn không tự gọi; Enter trên nút sau hạn mới gọi `/me`+`/csrf`.
- Logout browser chứng minh POST1 trả429, safe reads vẫn xác minh lại account, visibility refresh không xóa cooldown, hết hạn vẫn chỉ1 POST; thao tác Enter mới tạo POST2 và đưa về login. Không có real cookie/revocation guarantee từ intercept fixtures.
- Đã xem trực tiếp screenshot countdown trên mobile390px và account/logout desktop. Text và controls nằm trong card, countdown không kéo focus khỏi demo link. Screen-reader/native zoom không được thay bằng kết quả này.
- No runtime fixture fallback, không thêm sensitive storage/log/URL sink. Test identities/tokens đều synthetic; build fixture-marker scan không tìm các marker Auth đã chọn. Không thêm dependency, env activation hoặc server policy.

## Completed and outstanding

- R1/T4–T5/T7/T8: implementation và Cook checks hoàn tất. T1 preflight tiếp tục existing branch, các task T2/T3/T6 của feature được bảo toàn.
- `$test` tiếp theo cần xác nhận R1/AC7 trên actual final diff: action guards, read/logout429 độc lập, valid/missing/invalid header, countdown/cleanup, no mutation replay và lifecycle; giữ các regression cũ.
- AC13 full accessibility và T9/AC16 live vẫn chưa đạt. Real Auth flag mặc định false; chưa đủ evidence để bật live hoặc gọi production-ready.
- Không sửa approved plan hoặc đổi các Test/Review reports cũ thành PASS. Không BE/contracts/gateway/migrations/dependencies, không commit/push/merge/PR/deploy.

Recommended next stage: **`$test`** R1, sau đó Review mới theo kết quả; lượt Cook này dừng tại đây.
