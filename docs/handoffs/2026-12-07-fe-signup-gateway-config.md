# Handoff: 2026-12-07-fe-signup-gateway-config

## Task

- User direction: chỉ làm FE; chuẩn bị signup/config/tests để khi gateway hoàn chỉnh có thể cấu hình và smoke test.
- User action request: “push và tạo PR, không merge, rồi làm tiếp tục”. Steering: hỏi về review/check đỏ trên main/GitHub.
- Scope continuation: signup thật, gateway config dev/build/container, contract fixtures/live smoke preparation. Backend/gateway/ruleset không thuộc scope.
- Working branch/worktree: `feat/frontend-auth-foundation`, `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-fe-auth-pr`.
- Baseline: `204d99ccadda7ef061f702b5d732fe1b6af145fe`, parent main `7792d1eea5e583e4ff5d31eb41b9f1e72d8fca03`.

## Approved decisions

| Date | Decision | Source |
| --- | --- | --- |
| 2026-12-07 | Commit/push FE foundation, tạo PR vào main; không merge | User request ở trên |
| 2026-12-07 | Tiếp tục direction FE signup/config/tests đã đề xuất; giữ current account destination | User “rồi làm tiếp tục” sau recommendation FE-only; không tự mở rộng sang Tenant/BE |
| 2026-12-07 | Duyệt implementation plan signup/config/tests và bắt đầu Cook, giữ FE-only/no-merge | User `$cook` sau plan cụ thể và supplied Cook skill |

## Stage log

### Authorized Git publication — 2026-12-07 — Codex

- **DONE:** source FE và tài liệu liên quan được đưa sang clean branch từ verified remote main. Original `feat/fe-auth-session` worktree và các thay đổi local S3/backend stack không bị chỉnh sửa hoặc commit kèm.
- Commit `204d99c`: `feat(frontend): prepare login, MFA and server sessions`; 56 files, chỉ apps/web và docs. `.env` thật, dependency/build/test artifacts không được stage. Scan credential + staged whitespace/scope PASS.
- 65 src/e2e/config files khớp exact snapshot đã typecheck/build và chạy 148 Vitest PASS trong Scout 07/12. Không chạy lại completed Test/Review chỉ để publish.
- Git push xác nhận branch `origin/feat/frontend-auth-foundation`. [PR #33](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/33) đã tạo và read-back: OPEN, Draft, base main, head đúng `204d99c`, autoMergeRequest null.
- GitHub CLI profile mặc định không có collaborator permission cho createPullRequest; đã dùng profile đã đăng nhập có WRITE theo từng command, không đổi global profile/credentials. Không chứa token trong output hoặc file.

### Review/check steering — 2026-12-07 — Codex

- Verified main vẫn `7792d1e`, PR #33 MERGEABLE (không conflict), Draft/open, `REVIEW_REQUIRED`, reviews/reviewRequests trống.
- Main active ruleset cần 1 approving review; review-required không phải reviewer đã báo lỗi code. Không sửa hoặc bypass rule.
- Auth check run [47853765700](https://github.com/doandinhlinh25/thanh-tam-tam-linh/actions/runs/47853765700), job 146749096130, fail ở `Enforce Auth and Actor dependency scope`: `Outside dependency scope: apps/web/.dockerignore`. Npm ci/build/typecheck/Document regression đều skipped. Không gọi failure này là FE compile/test failure, cũng không coi PR CI xanh.
- Maintainer sở hữu điều chỉnh workflow scope/FE CI nếu cần; task FE không đổi Auth whitelist. User đã được giải thích hai trạng thái riêng trong commentary.

### Plan — 2026-12-07 — Codex

- Status: **DONE for planning; plan DRAFT, pending implementation approval**.
- [Plan signup/gateway-config](../plans/2026-12-07/fe-signup-gateway-config.md): 12 sections, T1–T9, AC1–AC10, exact scope/files/checks, selected specialist skills, recovery và live/CI dependencies.
- Existing Scout/FE follow-up và approved Auth foundation design được dùng lại. Không chạy lại Brainstorm hoặc Test/Review đã hoàn tất; không sửa source/config mới trong stage Plan.
- Design: registration giữ anonymous, success→login; empty public URL fallback và safe origin config; build-time config được document; dev/container proxy hỗ trợ correct topology/TLS; fixture/live tests phân biệt; account vẫn là đích, workspace demo chưa nối Tenant.
- Remaining: user approve plan mới, sau đó Cook theo scope; live environment và manual accessibility có thể còn BLOCKED. Không merge/auto-merge.

### Cook approval/preflight — 2026-12-07 — Codex

- User gọi `$cook` và cung cấp Cook skill; plan chuyển APPROVED trước source edits. Dùng lại các stages và baseline đã hoàn tất.
- HEAD `e399afd`, remote feature cùng SHA; remote main vẫn `7792d1e`. Chênh lệch với source baseline `204d99c` chỉ hai tài liệu plan/handoff; tracked/staged/untracked worktree ban đầu sạch.
- Tiếp tục worktree PR #33 theo plan; giữ nguyên old Auth/root worktrees. Specialist API integration/forms/security/UI/testing/Git flow đã mở. Live/public-gateway và manual AT/zoom evidence vẫn ghi riêng.

### Cook implementation — 2026-12-07 — Codex

- **DONE FE preparation:** T1–T9 implemented/prepared theo approved plan; [Cook report](../reports/2026-12-07/2026-12-07-fe-signup-gateway-config-cook.md) map files/tasks, exact commands/snapshot, corrected failures và deviations.
- Signup thật `/signup`: strict registration201 ordinary/unverified account, validation/pending/error/Retry-After/uncertain outcome; success→separate login, không session/role picker/membership. Demo routes giữ riêng.
- Gateway config: origin helper sửa empty fallback, dev proxy/HTTPS inputs, Docker public build args và Nginx runtime origin/TLS name/CA validation; upstream TLS verify bật. `.envsh` được dùng thay `.sh` theo official entrypoint source semantics; tests trang signup tách file để gọn.
- Final standard FE typecheck/build PASS; 217 unit/component + 7 demo Chromium + 13 Auth Chromium + 8 actual dev/container proxy tests PASS; FE image build PASS. Supplemental Vite/live static check PASS với existing cached Node declarations sau sửa harness mount; FE-only deps không có `@types/node`, không thêm dependency. Chi tiết failure/correction trong report.
- Live suite đã có explicit environment/opt-in và safe diagnostics, nhưng live gateway/accounts/factors chưa được bàn giao: **BLOCKED**, không có live request/account write. Actual screen reader/native zoom cũng **BLOCKED**; keyboard/viewport/layout fixture evidence đã có. Không dùng fixture/local synthetic proxy PASS làm chứng nhận gateway thật.
- Pre-publication recheck: remote main vẫn `7792d1e`, feature/head `e399afd`; PR33 OPEN/Draft/MERGEABLE, REVIEW_REQUIRED, autoMergeRequest null; CI old head vẫn fail Auth scope gate. Source/config fingerprint trong report; backend/contracts/deps/workflows/root scripts không đổi.
- Tiếp tục publication theo user authorization trước đó, chỉ commit/push vào existing PR33, không merge/auto-merge. Formal Test/Review cho diff mới chưa chạy; next `$test`.

### Cook publication read-back — 2026-12-07 — Codex

- Source/config/docs commit `e9eaae5cba9760ccaa5bf0cce928d53b0dff9b3d` (`feat(frontend): add signup and configurable gateway proxies`) đã push thành công vào `origin/feat/frontend-auth-foundation`.
- PR33 title/body đã cập nhật theo implementation mới, current checks và limits. GitHub read-back xác nhận source head đúng `e9eaae5`, OPEN/Draft, base main, MERGEABLE, REVIEW_REQUIRED và autoMergeRequest null. Không merge, không yêu cầu hay bỏ qua reviewer approval.
- Source-head CI run [47867791133](https://github.com/doandinhlinh25/thanh-tam-tam-linh/actions/runs/47867791133), job146798720458: FAILURE tại `Enforce Auth and Actor dependency scope`; npm ci, build/regression, typecheck và Document regression đều SKIPPED. Không gọi đây là FE test failure hoặc CI PASS. Maintainer vẫn cần xử lý FE workflow scope theo quy trình riêng.
- Sau commit/push, FE source/config fingerprint vẫn khớp final checks và worktree sạch. Follow-up chỉ cập nhật record publication này và plan/report; không đổi tested source, không chạy lại completed stages để publish metadata. Final remote/document-head được kiểm tra ngoài commit để tránh tự tham chiếu SHA.

### Test — 2026-12-08 — Codex

- User gọi `$test`; thực hiện Test và frontend-testing, không lặp Scout/Plan/Cook hoặc tự chạy formal Review. [Test report](../reports/2026-12-08/2026-12-07-fe-signup-gateway-config-test.md) ghi exact commands, snapshot, AC1–AC10, failures/baseline và coverage gaps.
- Overall **PARTIAL**: tested head `d72c08a135791ebe853a10514791a76d8b26ab09`, implementation diff `e399afd..d72c08a`, source/config fingerprint vẫn `39c1aca6649129b542b31a0770ba97a436729fc25fd3458471befe129b89879d`. Initial status/staged/unstaged/untracked sạch; remote feature và main khớp lúc kiểm tra.
- Standard FE typecheck/build PASS; 217 unit/component + 7 default/demo Chromium + 13 Auth Chromium PASS; fresh FE image build và 8 actual Vite/Nginx HTTP/HTTPS/config tests PASS, zero skipped. Supplemental production-image browser probe PASS: pending Enter/repeated submit chỉ1 register POST, separate login, reload/logout, no persistent storage/runtime errors/unexpected request failures. Test run dùng evidence directory mới, giữ captures Cook.
- AC1–AC7/AC10 pass trong FE scope; AC8 live **BLOCKED** vì thiếu explicit target/isolated accounts/factors. AC9 automated/visual pass nhưng actual screen reader/native zoom **BLOCKED**. Không có live network/account write và không suy enforcement/cross-tenant authorization từ fixtures. Supplemental config static check dùng cached Node declarations PASS; không thêm dependency.
- GitHub tested-head run47868203234/job146800176964 vẫn fail Auth/Actor scope gate, npm ci/build/typecheck/regression skipped. Đã chạy exact gate trên head và scratch baseline `e399afd`: cùng exit1 `Outside dependency scope: apps/web/.dockerignore`, xác nhận pre-existing. Scratch worktree/owned probes đã cleanup; WIP/worktrees/services/volumes người dùng giữ nguyên.
- Chỉ report/handoff/plan thay đổi trong Test. Tiếp tục update existing Draft PR33 theo authorization push/PR/no-merge đã có; source tested không đổi, final doc-head/read-back kiểm bên ngoài commit. Next recommendation **`$review`**; formal Review chưa được thực hiện. CI scope/reviewer/live/manual gaps vẫn mở.

### Review — 2026-12-08 — Codex

- User gọi `$review`; code/config/tests giữ read-only. [Review report](../reports/2026-12-08/2026-12-07-fe-signup-gateway-config-review.md) đối chiếu actual diff `e399afd...63648e0`, AC1–AC10, Test outputs và targeted reproductions. Decision **REQUEST CHANGES**, không phải approving review trên GitHub.
- **R1 High / Confirmed defect:** live config tắt trace/video/screenshot và spec lọc error nhưng Playwright tự ghi `error-context.md`; đã tái hiện một synthetic recovery-code sentinel nằm trong page snapshot khi MFA POST chờ và expectation fail. Chạy unchanged live spec với owned synthetic upstream, nested test exit1,1 factor POST; không dùng real target/account/secrets, raw artifact không in ra và temp directory/container/server đã cleanup. Cần chặn automatic failure snapshots và regression quét sentinels trước khi dùng credentials thật.
- **R2 Medium / Confirmed defect:** visible-tab revalidation chuyển signup sang checking, unmount form và làm mất fullName/email/password/confirmation dù chưa gửi signup. Production-image Chromium repro từ fields có dữ liệu→trống, reads1→2, registerPOSTs0. Cần giữ draft/mounted form qua background verification, vẫn chặn submit khi chưa xác minh và không persist password.
- **C1 Medium / Concern:** Nginx luôn gửi FE Host còn Vite changeOrigin; synthetic upstream yêu cầu target authority trả421. Gateway thật chưa handoff nên chưa gọi đây là live defect. Cần owner xác nhận Host-routing/topology và assertion phù hợp, giữ Origin/TLS enforcement.
- Review xác nhận existing Test logs/source fingerprint; rerun59 API/config tests PASS. Các suite pass không bao phủ R1/R2. Review cùng conversation với Cook/Test, findings được fresh code/probe evidence hỗ trợ; không giả danh reviewer độc lập/human approval.
- Chỉ review report và handoff thay đổi; implementation fingerprint vẫn `39c1aca6649129b542b31a0770ba97a436729fc25fd3458471befe129b89879d`. Publish docs vào existing Draft PR33 theo authorization trước; không sửa source/plan/workflow/rules, không merge/auto-merge. Initial PR head63648e0 vẫn review-required và CI Auth scope gate đỏ (run47964110999/job147133592175).
- Next **`$cook`** cho R1/R2 và regression, rồi Test/Review lại. Live/manual/CI gates vẫn mở; formal review không chứng nhận production readiness.

### Cook follow-up R1/R2 — 2026-12-08 — Codex

- User explicitly authorized fixing both confirmed defects, regression tests, then automatic Test and Review in this request. This fully specified repair request counts as the bounded approved plan; original FE-only/no-merge constraints persist. Baseline `a07f336`, clean worktree, remote feature/main verified before edits.
- [Repair Cook report](../reports/2026-12-08/2026-12-08-fe-auth-review-fixes-cook.md): R1 suppresses automatic Playwright failure page snapshots before workers start;2 actual runner artifact regressions scan random synthetic credentials across all files/output for pending-MFA assertion failure and test timeout. R2 preserves mounted form through checking/error, disables submission until anonymous verification, keeps password form-local, redirects/unmounts on authenticated return and avoids repeated heading focus.
- Focused form/page33 tests, artifact2 tests, Chromium1 new regression and app typecheck PASS after correcting two test-authoring issues recorded in Cook. New regressions failed on isolated pre-fix baseline as intended; no expectations or security controls weakened. Only owned temporary resources removed.
- No backend/dependency/workflow/Host-routing change. C1 topology/live/manual/CI gates remain open. Proceeding automatically to Test then read-only Review as user explicitly requested; only publish after final evidence is recorded, keep PR33 Draft/no-merge.

### Automatic Test R1/R2 repairs — 2026-12-08 — Codex

- [Repair Test report](../reports/2026-12-08/2026-12-08-fe-auth-review-fixes-test.md): bounded R1/R2 **PASS**; parent readiness **PARTIAL** because real gateway/manual/CI gates remain. Source/config80-file fingerprint `2ed41471ac83b5bed08c2aceee9c27ffb5c3ffa2c6e0ceb4e40c2a8d46993bb8`, base `a07f336` + recorded repair diff, no staged changes during checks.
- Actual full typecheck/build,221 unit/component,7 demo +14 Auth Chromium,2 actual live-runner artifact regressions, fresh image and8 dev/container proxy tests PASS, zero skipped. Config/spec static check PASS with cached Node declarations under readonly/network-none. Actual live preflight BLOCKED as expected, no real target/account mutation.
- Tests fail on pre-fix baseline as intended. No runtime/dependency/backend/gateway/workflow changes beyond bounded repairs. Moving to read-only Review automatically per explicit user request; code must stay unchanged during Review. Final commit/remote status recorded at publication.

### Automatic Review R1/R2 repairs — 2026-12-08 — Codex

- [Repair Review](../reports/2026-12-08/2026-12-08-fe-auth-review-fixes-review.md): **APPROVE WITH CONDITIONS** for bounded FE repairs/preparation; R1 High and R2 Medium resolved, no new confirmed Critical/High defect found. Review actual diff/tests independently within same conversation, not human/GitHub approving review.
- Source/config fingerprint unchanged from Test. Fresh production-image Chromium390 probe rechecked R2: same input DOM, draft/password retained, submit blocked until401 confirms anonymous,0registerPOSTs, no page error/overflow; only owned container/browser cleanup. R1 has actual runtime sentinel artifact checks and baseline-fail evidence, not config-only tests.
- Conditions remain: real gateway/`/csrf`/TLS/CORS/cookie/CSRF/MFA/revocation smoke, C1 HTTP Host topology owner confirmation, actual screen reader/native zoom, artifact checks on Playwright upgrades, pre-existing CI Auth scope and approving-review gates. Do not call this production/security certification.
- No implementation edits during Review; only new review report/handoff. User-authorized Cook→Test→Review sequence now complete. Publish tested repairs and all three reports to same Draft PR33 under prior authorization, no merge/auto-merge/deploy; final commit/status read back outside commit.
