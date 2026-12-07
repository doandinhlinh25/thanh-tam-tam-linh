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
| Pending | Implementation plan mới phải được duyệt trước Cook | AGENTS.md và plan skill; plan hiện DRAFT |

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
