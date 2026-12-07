# Cook fixes: Auth profile decoding và email recovery

- Task ID: `2026-12-05-fe-transport-auth-session-login`.
- Date: 2026-12-05.
- Authorization: user “`$cook sửa lỗi`” sau [Test FAIL](2026-12-05-fe-transport-auth-session-login-test.md), trong phạm vi [approved plan](../../plans/2026-12-05/fe-transport-auth-session-login.md).
- Branch/worktree: `feat/fe-auth-session@365ca45a34c609962f05836fb3ecd0b0118258b4`, `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-fe-auth-session`.
- Status: **F1/F2 fixed; Cook verification PASS.** Chưa thay thế independent Test/Review; live gate vẫn BLOCKED.

## Changes and task mapping

| File | Plan task / finding | Change and reason |
| --- | --- | --- |
| `apps/web/src/features/auth/api/authApi.ts` | T3 / F1 / AC3 | So sánh trực tiếp platformRole với hai string literals. Array và các kiểu sai không bị ép String để qua enum. Bỏ assertion AuthAccount vì TypeScript suy ra kiểu sau runtime checks |
| `apps/web/src/features/auth/pages/LoginPage.tsx` | T5–T6 / F2 / AC8 | Giữ email nháp trong page state qua trạng thái checking; không chuyển password/factor ra khỏi form |
| `apps/web/src/features/auth/components/LoginForm.tsx` | T5 / F2 / AC8 | Nhận defaultEmail và báo thay đổi email cho trang; remount sau reconcile nhận lại draft. Standalone form vẫn có mặc định rỗng như trước |
| `apps/web/e2e/auth.fixture.spec.ts` | T7 / F2 regression | Thêm một browser case cho lost login response: email retained, password cleared, một POST, storage rỗng, rời demo và trở lại login không giữ draft |
| Task report/handoff | T8 | Ghi authorization, changes, verification và giới hạn còn lại |

Chỉ ba production files và một browser spec đổi trong lượt này. Các regression modules `authApi.test.ts` và `AuthPages.test.tsx`, gồm hai ca từng đỏ, giữ nguyên byte-for-byte so với đầu lượt. Snapshot/hashes xác minh các file FE khác không đổi.

Email draft chỉ sống trong LoginPage, bị giải phóng khi rời real login subtree. Không localStorage/sessionStorage, không URL/log, không dùng email như danh tính đã xác minh. Password vẫn local trong LoginForm và bị clear khi bước checking unmount form. Session reconciliation, MFA, CSRF, no-replay, cache/identity guards và default-off live config không bị đổi.

## Verification

| Command | Exit / actual result |
| --- | --- |
| `npm test --prefix apps/web -- --run src/features/auth/api/authApi.test.ts src/features/auth/pages/AuthPages.test.tsx src/features/auth/components/AuthForms.test.tsx` | 0 — 32/32 tests PASS, gồm hai regression gốc |
| `npm run typecheck --prefix apps/web` | 0 — PASS |
| `npm run build --prefix apps/web` | 0 — PASS, 102 modules |
| `npm test --prefix apps/web -- --run` | 0 — **134/134 tests PASS, 11 files** |
| `npm run test:e2e --prefix apps/web -- --config=playwright.auth.config.ts --workers=1 --output=/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-fe-auth-session/.test-data/fe-auth-session-fixes/browser-auth` | 0 — **4 Chromium fixture tests PASS**, gồm recovery case mới |
| `npm run test:e2e --prefix apps/web -- --workers=1 --output=/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-fe-auth-session/.test-data/fe-auth-session-fixes/browser-demo` | 0 — **7 Chromium default/demo tests PASS** |
| `git diff --check` | 0 — PASS |
| Focused delta/hashes, original regression module hashes | PASS — đúng ba production files + một appended browser test; assertions gốc không đổi |
| Manifest/lockfile byte comparison and built fixture-marker scan | PASS — không đổi dependency; build không có synthetic Auth test data |

Không có command failure mới trong lượt sửa. Test FAIL trước đó được giữ làm lịch sử và bằng chứng red→green; không sửa report cũ thành PASS.

Evidence mới ở ignored `.test-data/fe-auth-session-fixes/`: exact command/exit JSONs và logs, `source-before.json`, `source-after.json`, `changed-files.json`, `fixes.diff`, browser output/screenshots. `fixes.diff` được dựng từ pre-edit contents đã khớp fingerprints, để phân biệt delta sửa lỗi với toàn bộ feature chưa commit.

## Preflight, preservation and deviations

- Kiểm `git status --short --branch`, worktree list, log5 và HEAD trước edit; tiếp tục đúng feature worktree/baseline đã được duyệt. Staged diff trống; không tạo hoặc chuyển branch, không rebase/merge baseline.
- Đọc lại approved plan, Test findings, current handoff và specialist Cook/Git/API/architecture/forms/security/testing/UI. Existing untracked feature files được đọc đầy đủ trước sửa.
- Không reset/stash/discard source hoặc đổi backend/contracts/gateway/packages, manifest/lockfile, secret/live activation. Không install hoặc upgrade package trong lượt này.
- Minor implementation choice: thêm hai props optional cho email draft để sửa đúng lifetime UI, không đổi session/auth policy hoặc thêm dependency. Không có significant scope deviation.
- User root work, old transport/staged demo worktree và baseline scratch không bị sửa source. Root handoff được append pointer tới kết quả trong feature worktree.
- Không stage/commit/push/merge/PR/deploy.

## Completed and outstanding

- F1/T3 và F2/T5–T6 hoàn tất; targeted regression, full FE checks và T7 browser verification pass.
- T9/AC16 vẫn BLOCKED bởi public gateway, versioned `/csrf` và test account/MFA handoff. Live Auth vẫn mặc định tắt; fixture pass không xác nhận cookie/CSRF/Origin/revocation server.
- AC13 native browser zoom/screen-reader signoff chưa được thực hiện thêm; coverage keyboard/responsive/CSSzoom của fixture vẫn pass.
- Recommended next stage: **`$test` lại các fixes**, cập nhật formal AC3/AC8/AC15 từ evidence mới; sau đó Review nếu trạng thái cho phép. Không tự mở stage Test/Review trong lượt Cook này.
