# Test: PR A local Auth runtime after lifecycle condition fixes — 2026-12-11

Status: **PASS** for the approved PR A scope and the lifecycle-condition follow-up.

Tested HEAD: `a472326` on `feat/local-auth-runtime` in the dedicated local-auth
worktree. The worktree was clean before this report was written. The latest
remote `main` is `a5002d2`; its two new commits are chat-observability changes
with no file intersection with this PR A diff. No rebase, push, merge or PR
creation was performed.

## Commands and results

| Command/check | Result |
| --- | --- |
| Git status, actual diff and `git diff --check origin/main...HEAD` | PASS — clean branch and no whitespace errors |
| `git ls-remote origin refs/heads/main` / remote comparison | PASS — remote main is `a5002d2`; new remote files do not overlap PR A files |
| `LOCAL_AUTH_TEST_WEB_IMAGE=thanh-tam-auth-local-e7123c9e-web:latest node --test --test-concurrency=1 infrastructure/local-auth/test/*.test.mjs` | PASS — 24 tests, 24 passed, 0 failed, 0 skipped |
| `npm run build` | PASS — all Node workspaces |
| `npm run typecheck` | PASS — all Node workspaces |
| `npm test` | PASS — 94 tests across root, workspaces, platform, Auth and actor-delegation; 0 failures/skips |
| `npm run typecheck` in `apps/web` | PASS |
| `npm test -- --run --maxWorkers=1` in `apps/web` | PASS — 221 tests in 14 files |
| `npm run build` in `apps/web` | PASS — TypeScript and Vite production build |
| `FE_GATEWAY_IMAGE=thanh-tam-auth-local-e7123c9e-web:latest node --test --test-concurrency=1 test/gateway-deployment.test.mjs` | PASS — 8 proxy/deployment/TLS tests |
| `npm run test:e2e -- --config=playwright.auth.config.ts --workers=1` | PASS — 14 Auth fixture browser tests |
| `npm run test:e2e -- --workers=1` | PASS — 7 demo/disabled-Auth browser tests |
| `node --test --test-concurrency=1 test/live-auth-artifacts.test.mjs` | PASS — 2 artifact privacy/timeout tests |
| `node --check` for local-auth source and tests | PASS |
| `node infrastructure/local-auth/local-auth.mjs check` | PASS — exact routes and TLS checks |
| Containerized `opa test /policies` using `openpolicyagent/opa:1.0.0` | PASS — 1/1; host `opa` executable remains unavailable |
| `node infrastructure/local-auth/local-auth.mjs up` then `status` | PASS — web/Kong/Auth/Mongo healthy; mongo-init exited normally |
| `node infrastructure/local-auth/local-auth.mjs down` then `status` | PASS — 5 project containers and 3 project networks removed; volume retained; no project containers remain |

The runtime `up` command was interrupted at the tool-session boundary while the
server restarted, but the Docker process completed. A fresh status check observed
the healthy profile, and the explicit down/status cleanup then completed normally.

## Acceptance mapping

| Criterion | Status | Evidence |
| --- | --- | --- |
| AC1 verified baseline | pass | Dedicated clean worktree; original verified baseline remains an ancestor; remote update is disjoint |
| AC2 isolated profile and bounded cleanup | pass | Full lifecycle suite, real Docker fixture, actual up/status/down, project-only cleanup and retained volume |
| AC3 exact HTTPS Auth routes and boundaries | pass | Config check, local-auth smoke regressions, gateway deployment tests and root gateway tests |
| AC4 Auth prerequisites fail closed | pass | Root Auth tests, local-auth invalid-configuration regressions and committed prerequisite evidence |
| AC5 registration closed | pass | Local-auth smoke and existing Auth/browser fixture evidence |
| AC6 FE uses same-origin gateway | pass | FE typecheck/build, 221 unit tests, 14 Auth browser tests and 8 proxy/deployment tests |
| AC7 verified TLS and forwarding boundaries | pass | Gateway TLS tests, local-auth check, real Docker profile and existing runtime evidence |
| AC8 diagnostics contain no request secrets | pass | Local-auth privacy regressions, live artifact tests, root security tests and syntax/diff checks |
| AC9 focused commits | pass | Lifecycle source, tests and documentation are split across `5c8a494`, `00e2a13`, `a472326` after focused verification |
| AC10 PR A boundary is honest | pass | No successful live login/signup/MFA is claimed; PR B/C remain separate |

## Coverage limits

- The host does not have an `opa` binary; the policy suite was executed in the
  pinned OPA container instead.
- No lint script exists in the root or frontend manifests, so no lint result is
  claimed.
- Successful real-account login, signup, session restoration, MFA completion and
  browser CA installation remain outside PR A.
- Existing application images were reused for this Test run; the earlier Cook
  evidence covers sequential Auth → Kong → web image builds and no-OOM behavior.

Overall result: **PASS**. Recommended next stage: independent `$review` of HEAD
`a472326`; only after review should the branch be considered ready for push/PR.
