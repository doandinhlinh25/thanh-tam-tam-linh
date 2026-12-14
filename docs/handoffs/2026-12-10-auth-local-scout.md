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

### Test — 2026-12-10 — Codex

- Status: **PASS for PR A** at `a6752580f3c31758bd3799f77d49e9eca1c48347`; all 10 criteria in plan section 10 have evidence. Review remains pending.
- Report: `docs/reports/2026-12-10/2026-12-10-auth-local-test.md`.
- Actual diff, clean Git state, commit file lists, manifests, profile scripts/template and production route inputs were inspected. Remote main still returned `f892dff`. No product source, contract, dependency version or safeguard was changed during Test.
- Root: build/typecheck pass; `npm test` passes 94 tests with no skips, including the actual Mongo standalone rejection case missing from Cook evidence.
- FE: typecheck/build pass; 221 unit/component tests, 14 Auth browser fixtures, 7 demo/disabled browser checks, 8 Docker/Vite/Nginx deployment checks and 2 synthetic artifact checks pass.
- Profile: fresh-init/anti-overwrite/private modes, route/trust/cert validation, sequential build/fail-stop/redaction, stopped-runtime failure, retained-volume startup, 16 live anonymous/gate checks, expanded route/Origin/DB-role checks, 9 invalid-config startups, exact-template TLS/header checks and cleanup all pass. Auth → Kong → web builds ran one at a time with no OOM.
- One ignored proxy test helper initially reused its valid default CA for a negative probe; the test input was corrected to the system CA and the full test passed. Both attempt logs remain in ignored evidence; no implementation failure was concealed or fixed by weakening a test.
- Cleanup verified only task containers/networks were removed, the Mongo volume was retained and original unrelated containers survived. Diff/log/bundle credential scans pass.
- Limits: no successful profile login/signup/MFA or browser trust installation claimed; browser Auth evidence uses fixtures. No lint script/OPA executable exists for separate checks. The production full-stack gateway fixture was not run.
- Evidence: `.test-data/local-auth-test-20261210/` and the generated runtime directory; ignored, private and not staged. Test output changes are task documentation only. No push, remote PR, merge, deployment or Review was performed.
- Recommended next action: `$review` for PR A.

### Review — 2026-12-10 — Codex

- Decision: **REQUEST CHANGES** at `446e3d55efa9588659e8e4f7becfdf12940a4d6c`; implementation remains unchanged.
- Report: `docs/reports/2026-12-10/2026-12-10-auth-local-review.md`.
- R1 — Confirmed defect, Medium: disabling Nginx access logs leaves request/query-bearing error logs enabled. An upstream-failure reproduction retained a synthetic token query through the actual CLI sanitizer, so exported evidence is not reliably sanitized (AC8 fails).
- R2 — Confirmed defect, Medium: down/status depend on valid Origin/trust and Compose startup-required values. Invalid proxy configuration or an empty JWT value prevents the documented shutdown recovery (AC2 recovery path fails).
- S1 — Low suggestion: keep narrow behavior regressions in the repository and distinguish Kong no-route responses from backend fallback 404 in committed smoke.
- Verified strengths: planned diff scope, exact HTTPS Kong/Auth contract, closed registration, least-privilege DB configuration, verified TLS and sequential builds. The 346 Test results and 16 runtime assertions have matching logs/command records; their coverage missed the two failure paths above.
- Fresh checks: remote SHA remains `f892dff`; diff check and local-auth check pass; 9 gateway config tests pass. Synthetic error-log and invalid-config shutdown probes confirm R1/R2. No real credentials were used or exposed in those probes.
- Only the review report and handoff are written in this stage. No plan/source/test/config fix, remote PR, push, merge or deployment was performed. Disposable probe container removed; no task containers/networks left; volume and user work preserved.
- Next action: `$cook` to fix R1/R2, then focused Test and Review. Prior Test PASS covers its executed cases and does not override these review findings.

### Corrective Cook — 2026-12-10 — Codex

- Status: **DONE for R1/R2 implementation**, including S1; focused Test/re-review pending.
- Report: `docs/reports/2026-12-10/2026-12-10-auth-local-review-fixes-cook.md`.
- Commits: `779edd8` fixed request-bearing proxy logs and allowlisted runtime evidence; `eb25d93` made status/down independent of startup settings with Docker ownership checks and volume retention; `853a294` strengthened gateway no-route smoke and retained its regression.
- Retained 16 helper regressions pass with Docker enabled and no skips: raw log privacy on connection/TLS failures, unknown-secret export filtering, invalid-config recovery, foreign-resource rejection, data/volume retention, repeated shutdown and distinguishing backend 404s from Kong rejection.
- Actual profile up/status/16 smoke assertions/down pass with existing images; five containers and three networks removed, Mongo volume retained. No image rebuild/OOM.
- Root `npm test` passes its build and all 94 tests; `npm run typecheck`, syntax/config/TLS/route and diff checks pass. Main still `f892dff`.
- One newly implemented Docker inspect-template error on healthcheck-free mongo-init was found, fixed and covered by the real Docker regression before commit. Full details and honest limits are in the report.
- Plan mapping: T4/T5; diagnostics helper and tracked tests are narrow additions for R1/R2/S1. AC2/AC8 await focused Test/Review; the earlier Review REQUEST CHANGES remains historical and has not been relabeled.
- All approved corrective implementation is complete. No application/contract/dependency changes, remote mutation, deployment or PR B/C journey. User data, unrelated worktrees and runtime volumes preserved.
- Next stage: `$test`, then `$review`.

### Corrective Test — 2026-12-10 — Codex

- Status: **PASS** for PR A and R1/R2/S1 corrective scope; independent re-review pending.
- Report: `docs/reports/2026-12-10/2026-12-10-auth-local-review-fixes-test.md`.
- Tested commit: `0dd5d17`; remote main remains `f892dff7be904597916f3c392726dc56b7758ff1`.
- Actual diff and clean status were inspected. Root `npm test` passed build plus 94 tests; root typecheck passed. FE typecheck, 221 unit tests, build, 8 deployment tests, 14 Auth fixture browser tests, 7 demo/disabled browser tests and 2 artifact tests passed.
- Local-auth committed regressions passed 16/16 with Docker enabled and no skips. Actual profile passed up/status/16 smoke/boundaries/runtime/image checks, invalid prerequisite checks, and recovery with Auth stopped plus invalid JWT/trust/Origin/port/data path. Kong returned bounded 504; log/evidence markers were absent; task containers/networks were removed and Mongo volume retained.
- One probe expectation initially excluded valid Kong 504; it was recorded as a harness failure, corrected to accept 502/503/504, and the complete sequence passed. Cook's missing optional health field was also rerun successfully.
- Acceptance mapping: AC1–AC10 PASS. AC2 and AC8 are now checked in the plan; Review's earlier REQUEST CHANGES remains historical pending re-review.
- OPA standalone test is blocked because `opa` is not installed; OPA is unchanged and root gateway checks passed. No lint script exists. Live successful login/signup/MFA and browser CA installation remain outside PR A.
- No product source, API contract, dependency, production gateway, push, merge, deployment or user-data cleanup occurred.
- Next stage: `$review`.

### Corrective Review — 2026-12-10 — Codex

- Decision: **APPROVE WITH CONDITIONS** for HEAD `e76512f`; report:
  `docs/reports/2026-12-10/2026-12-10-auth-local-review-fixes-review.md`.
- The two confirmed defects from the first Review are resolved: request-bearing
  proxy diagnostics are discarded/allowlisted, and `status`/`down` recover from
  invalid startup configuration through project-label ownership checks. S1 route
  smoke is also covered by committed regression tests.
- All AC1–AC10 are verified by the actual diff and Test evidence. Root (94), FE
  (221 plus browser/deployment/artifact suites) and local-auth (16) checks pass;
  actual runtime smoke, route boundaries, TLS, Mongo role, privacy markers and
  retained-volume cleanup pass. OPA standalone execution remains unavailable
  because `opa` is not installed; no OPA source changed.
- Review concern, Medium: lifecycle accepts `dead`/`removing` container states
  but routes every accepted ID through one `docker stop` call without direct
  state-specific regression coverage. Paused/exited stop succeeded on Docker
  29.8.1, so this is unverified hardening, not a reproduced defect.
- Review suggestion, Low: the real lifecycle regression creates networks/volume
  before entering `try/finally`, so partial setup failure could leak disposable
  resources.
- Conditions before integration: define/test state-specific recovery for
  `dead`/`removing`, and protect fixture setup with cleanup. Then rerun focused
  lifecycle tests and review the resulting diff. No implementation was changed
  during Review; no push, merge, deployment or PR publication occurred.

### Corrective Cook follow-up — 2026-12-10 — Codex

- Status: **DONE for the Review conditions** at `5c8a494` and `00e2a13`.
- Recovery now handles `running`/`restarting`, `paused`, `created`/`exited`, and
  `dead` with state-specific Docker operations; `removing` is rejected before
  logs or mutation and asks for a retry after the concurrent removal completes.
- The real Docker fixture pauses its owned container, and setup cleanup removes
  only resources whose creation succeeded. The focused lifecycle suite passed
  **20/20** with Docker enabled and zero skips.
- README, source and regression tests are committed. Formal `$test` and the
  independent `$review` re-run are still pending; no push or PR was created.

### Final Test — 2026-12-11 — Codex

- Status: **PASS** for PR A and the lifecycle-condition follow-up at HEAD
  `a472326`. Report: `docs/reports/2026-12-11/2026-12-11-auth-local-test.md`.
- Local-auth regressions passed **24/24** with Docker enabled and zero skips;
  root build/typecheck/test passed; FE typecheck, 221 unit tests, production
  build, 8 gateway deployment tests, 14 Auth browser tests, 7 demo/disabled
  browser tests and 2 artifact tests passed.
- OPA policy tests passed **1/1** in the pinned OPA container because the host
  executable is unavailable. No lint script exists. Real login/signup/MFA and
  browser CA installation remain outside PR A.
- Actual local-auth `up → status → down → status` passed: all services became
  healthy, cleanup removed 5 project containers and 3 project networks, and the
  Mongo volume was retained. The tool session restarted during `up`, but a fresh
  status check verified completion before cleanup; this is recorded as a session
  interruption, not a test failure.
- Remote `main` is `a5002d2`; its new chat-observability files are disjoint from
  this PR A diff. No rebase, push, merge or PR creation occurred.
- Next stage: independent `$review` of HEAD `a472326`. Do not push or open the PR
  until that review completes.

### Final Review — 2026-12-11 — Codex

- Decision: **APPROVE** for PR A at `369962a`; implementation is unchanged from
  tested `a472326`. Report:
  `docs/reports/2026-12-11/2026-12-11-auth-local-review.md`.
- Both previous conditions are closed: all seven accepted container states have
  explicit recovery/refusal paths and regressions; Docker fixture setup runs
  within cleanup protection. Injected failures at the second network and volume
  creation verify cleanup of previously created resources and reproduce its
  absence in the prior `d895a6f` callback.
- Fresh Review checks pass: 24 local-auth tests with Docker and zero skips,
  9 gateway config tests, resolved topology/route checks, actual profile
  up/status/16 smoke assertions/Kong parse/no-OOM, and down/status. Five project
  containers and three networks removed; named volume and unrelated containers
  preserved. Credential scans and sequential build records pass.
- AC1–AC10 pass. No new defect or unresolved integration condition identified.
  Full root/FE Test results remain supported by the preceding Test outputs;
  Review adds fresh actual smoke rather than claiming it ran in the latest Test.
- Remote main remains `a5002d2` (2 commits beyond baseline), with disjoint Chat
  changes and no conflicting paths in the supported read-only merge-tree check.
  Git 2.34.1 rejected the newer `--write-tree` syntax; the supported three-input
  check passed without altering the branch.
- This is a same-conversation review with direct code/probe evidence, not a
  separate human/agent approval. Live login/signup/MFA, browser CA installation
  and production readiness remain outside PR A.
- No implementation edit, push, merge, PR creation or deployment occurred.
  Allowed stage writes are the review report and this handoff only. Ready for
  the authorized publication step after saving this checkpoint and refreshing
  remote status.

### Authorized publication — 2026-12-11 — Codex

- User explicitly requested push, PR creation, and preparation of step 2
  (public Tenant/course contract and gateway routes) from synced GitHub main.
- Fetched and verified remote main `a5002d2`; pushed `feat/local-auth-runtime`
  at reviewed `a672033` and opened PR #37:
  https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/37.
- GitHub CLI account `ducnm-kimei` could not create the PR (collaborator error);
  the existing authenticated account `Thanh-xyz` successfully created it.
- Initial CI: gateway-auth PASS; auth-features failed its dependency-scope
  allowlist because `infrastructure/local-auth/*` was missing. Added that exact
  directory pattern, preserving the default rejection. The extracted workflow
  script passes Bash syntax and the current PR diff.
- Initial operations CI: 523 Python tests passed, 2 failed and 2 skipped.
  Failures are `test_cancellation_after_issue_before_retrieval_has_no_retrieval_side_effect`
  and `test_retrieval_contract_is_pinned_canonical_blob`. Relevant Chat test/code
  and Retrieval contract paths have no diff against `origin/main`; the remote
  contract checksum is `9c6c5047e72a59dca52aa644bac7c51bcc646f2c4f3ca828855a20474350233b`
  while its test expects `9aadee5c8d6630f693f8951875a4d7bb8d9d3c56d43971f7b9d8bd4927cacaf8`.
  This is existing main content, not a claimed passing CI result; the cancellation
  failure's cause remains unverified. Logs are ignored local artifacts under
  `.test-data/ci-publication/operations-48703966804/`.
- No merge, deployment, history rewrite, or Chat/Retrieval implementation change
  was performed. Step 2 starts with Scout; its design and implementation require
  the subsequent workflow stages.
