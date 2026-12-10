# Handoff: 2026-12-10-auth-local-scout

## Task

- Task ID: 2026-12-10-auth-local-scout
- Original request: “hãy làm lần lượt các bước, chia làm nhiều PR, mỗi PR thì phải commit nhiều lần sau mỗi cái nhỏ, hãy bắt đầu bước 1 trước, dùng $scout”
- Local branch/worktree: main at 365ca45a34c609962f05836fb3ecd0b0118258b4, /home/thanh/Documents/1.Projects/thanh-tam-tam-linh.
- Verified GitHub baseline: main at f892dff7be904597916f3c392726dc56b7758ff1.
- Owner: Codex Scout.

## Approved decisions

| Date | Decision | Approved by | Source |
|---|---|---|---|
| 2026-12-10 | Scout only; preserve worktrees and untracked files; no implementation, commit, push, merge or PR | User request and $scout skill | Current turn |

## Stage log

### Scout — 2026-12-10 — Codex

- Status: DONE.
- Report: docs/reports/2026-12-10/2026-12-10-auth-local-scout.md
- Scope: FE Auth through local Kong: login, signup, MFA, session restore, logout/revocation, Origin/CSRF and local topology.
- Findings: current GitHub main contains FE Auth from PR #33; local main is stale; the old local overlay and successful container smoke exist only in a dirty/stale worktree; old routes need reconciliation with current exact Kong Auth routes; no current containers or isolated live account/factor are available.
- No source/config/dependency/branch/commit/PR changes were made.
- Open decisions: local HTTP versus HTTPS, port overlay versus gateway fixture/sandbox, PR boundaries, isolated account/factor handoff, CSRF contract confirmation.
- Recommended next skill: $brainstorm to choose topology and ordered PR boundaries before $plan and Cook.


### Brainstorm — 2026-12-10 — Codex

- Status: NEEDS DECISION.
- Inputs: Scout report docs/reports/2026-12-10/2026-12-10-auth-local-scout.md, Auth contract contracts/openapi/auth-account.v1.yaml, Kong config infrastructure/gateway/kong/kong.yml, gateway fixture scripts and prior local-container handoff.
- Report: docs/reports/2026-12-10/2026-12-10-auth-local-brainstorm.md
- Recommendation: Option A, an auth-only local profile with exact current routes, HTTPS browser edge, generated ignored secrets and task-owned cleanup.
- Proposed delivery: PR A local Auth/Kong/Mongo runtime; PR B FE wiring and live smoke; PR C explicit opt-in signup/MFA evidence after isolated account/factor handoff.
- No source/config/dependency/branch/commit/PR changes were made.
- Decisions needed: topology, HTTP versus HTTPS, PR sequence, isolated account/MFA handoff, registration gate policy.
- Recommended next stage after approval: $plan.



### Plan approval — 2026-12-10 — User

- Approved Plan A and authorized Cook.

### Plan — 2026-12-10 — Codex

- Status: APPROVED (by user, 2026-12-10); Cook authorized for PR A only.
- Plan: docs/plans/2026-12-10/auth-local-pr-a.md
- Scope: PR A only — isolated Mongo/Auth/Kong/FE runtime, exact Auth routes, HTTPS edge, generated ignored credentials/TLS and anonymous/registration-gate smoke.
- Build policy: build auth-service, Kong and web one at a time; stop on the first failure; no parallel all-service build.
- PR B and PR C remain separate follow-up plans for FE login/session smoke and opt-in signup/MFA evidence.
- No source/config/branch/commit/PR changes were made.
- Recommended next action: approve or revise this Plan, then continue to $cook.

### Cook — 2026-12-10 — Codex

- Status: DONE for PR A implementation; formal Test/Review pending.
- Authorization: user approved Plan A and `$cook`; the original request explicitly required multiple small commits per PR. Local commits were made at the planned checkpoints. No push, remote PR, merge or deployment was performed.
- Branch/worktree: `feat/local-auth-runtime`, `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-local-auth`, clean starting baseline `f892dff7be904597916f3c392726dc56b7758ff1` (remote verified again).
- Implemented T0-T5: isolated Mongo replica set/Auth/Kong/existing FE profile; generated ignored credentials and CA/leaf TLS; exact production routes; registration closed; verified HTTPS proxy; sequential build and bounded lifecycle/smoke commands.
- Files and task mapping: `infrastructure/local-auth/{compose.yaml,local-auth.mjs,mongo-init.js,kong.yml,smoke.mjs,README.md}`, `infrastructure/local-auth/web/default.conf.template`; full mapping and command outcomes are in `docs/reports/2026-12-10/2026-12-10-auth-local-cook.md`.
- Commits: `d412d20`, `ecc9e8c`, `e4acea9`, `625f45d`, `6545f48`, plus the final documentation checkpoint.
- Results: syntax/config/TLS/route checks pass; Auth, then Kong, then FE image builds pass with no OOM; Kong config parses; actual runtime health and 16 anonymous/gate smoke assertions pass; seven invalid-config Auth startup checks pass; CLI fail-stop/redaction and bundle-secret checks pass.
- Small deviations: web-only host-facing bridge is required for loopback port publication while edge/database stay internal; existing FE image/template mounting replaces a duplicated local image; project/subnet generated per runtime; timestamped evidence retained. Initial failed host smoke and corrected verification-probe assumptions are documented in the Cook report.
- Cleanup: only task containers/networks removed; Mongo volume, credentials, certificates and ignored sanitized evidence retained. Other worktrees/untracked files preserved.
- Limits: no successful login/signup/MFA, browser trust or formal Test/Review claim; root/FE unit suites not run in Cook. Existing dependency audit warnings are recorded without upgrading dependencies.
- Outstanding approved implementation tasks: none. Recommended next stage: `$test` for PR A; PR B/C remain separate.

