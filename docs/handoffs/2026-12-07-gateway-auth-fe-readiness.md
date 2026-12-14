# Handoff: 2026-12-07-gateway-auth-fe-readiness

## Task

- Task ID: `2026-12-07-gateway-auth-fe-readiness`.
- Original request: “check main trên github, và các nhánh mới, xem phần gateway và luồng đăng nhập đăng ký đã đầy đủ chưa, đã có thể build local để test fe đươc chưa”.
- Branch/worktree: local `main@365ca45`, `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh`.
- Remote inspected: `main@7792d1e`, gateway `176cd0e`, latest chained feedback `11cf7ea`; date 07/12/2026.
- Owner: Codex, Scout only.

## Approved decisions

- User authorized inspection/readiness assessment. AGENTS requires one stage per request; no implementation, merge or activation approved by this task.
- Existing tracked/untracked user work and the separate `feat/fe-auth-session` worktree must be preserved.

## Stage log

### Scout — 2026-12-07 — Codex

- Status: **DONE**.
- Report: [Gateway/Auth/FE readiness Scout](../reports/2026-12-07/2026-12-07-gateway-auth-fe-readiness-scout.md).
- GitHub `main` advanced to `7792d1e` by merging registration PR #25 at 15:34 UTC+7 on 07/12. Local/cached origin main remained `365ca45`; no fetch/checkout/source edits were performed.
- Main backend has registration/login/MFA/session/logout. Registration defaults closed, creates ordinary active/unverified user, no session/tenant/course grants; CI artifact on `406cc4a` contains 78 passing Node tests and successful build/typecheck.
- Gateway PR #26 is open. **Runtime blocker:** `traditional_compat` is invalid; both production and fixture need the valid corresponding value `traditional_compatible`. CI artifact at `176cd0e` says FAIL with zero phases despite a green job; test-to-tee pipeline under bash -e hides failure. Latest #30 `11cf7ea` artifact repeats the same FAIL. Source/workflows were not repaired in Scout.
- PR #27–#30 remain Draft/open and form a dependency chain on #26. #31/#32 are newer Chat-only PRs, not gateway/Auth FE completion.
- Main FE is demo-only. Fresh snapshot baseline: typecheck/build PASS, **58/58 Vitest**. Separate WIP FE Auth snapshot: typecheck/build PASS, **148/148 Vitest**, but no real registration adapter/form; signup still demo. WIP is uncommitted/unpublished and based on old backend.
- Existing FE dependencies reused; no installs. Logs/artifacts and source snapshots are under `/tmp/thanh-gateway-auth-scout-20261207-bT6oXg`. No fresh browser/Docker E2E or backend-local build was claimed. No containers were running at inspection; none started.
- Files added: this handoff and Scout report only. Existing source/config/WIP preserved.
- Risks: false-green CI; main missing Auth public routes; absent `/csrf` OpenAPI operation; registration gate/index/MFA/env requirements; onboarding/roles are separate from signup. Main Chat actor-contract hash pin also differs; not a full-stack green baseline.
- Next recommended skill: `$brainstorm` briefly to settle local Auth/onboarding scope, then `$plan`; do not auto-start next stage. Known technical priorities are gateway+CI fixes, safe FE Auth integration, real signup, complete browser session smoke.

### Follow-up cùng Scout — phạm vi FE-only

- User chỉ làm FE, muốn biết còn gì để khi gateway hoàn chỉnh có thể cấu hình kết nối. Đã mở rộng mục 9 của report; không chạy lại stage/build/tests hoặc sửa source/config.
- Nền login/session của WIP `feat/fe-auth-session` đủ tốt để tiếp tục; giữ kết quả baseline 148 tests trước đó với giới hạn fixture/preparation.
- Ưu tiên FE: signup thật (hiện vẫn demo); normalize empty public API URL (comment nói fallback, code new URL rỗng bị reject); config dev/build/container nhất quán (Nginx đang hardcode HTTP Kong:8000, Docker ARG chỉ có enable flag); thêm signup/real-target smoke coverage và đóng manual accessibility gaps.
- `/account` là đích hiện tại; real workspace membership/course còn là slice riêng. Không được suy student/teacher/admin từ platformRole hoặc persona demo.
- FE-only không bao gồm sửa Kong/backend. Khi gateway bàn giao đúng contract, vẫn cần smoke browser thật; cấu hình không thay thế chứng cứ cookie/Origin/CSRF.
