# Cook: PR A review fixes — 2026-12-10

Status: **DONE for corrective implementation** at code commits `5c8a494` and
`00e2a13`.
Focused Test and re-review remain pending. This does not replace the previous
Review decision of REQUEST CHANGES.

## Authorization and preflight

- User requested `$cook sửa lại code` and continued with `khắc phục tiếp` /
  `tiếp tục đi`. Plan A is approved; the original instruction authorizes multiple
  small local commits per PR. No new PR or later PR B/C scope was started.
- Continued `feat/local-auth-runtime` in the dedicated worktree
  `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-local-auth`.
- Previous Review and handoff were preserved in `93df81e` before fixes. Existing
  R1 working changes were inspected and completed, not discarded. The root main
  worktree and its unrelated untracked files were preserved.
- Remote main rechecked: `f892dff7be904597916f3c392726dc56b7758ff1`.
- Applied `cook`, `frontend-git-flow`, `frontend-security` and `frontend-testing`.
  No subagents, new dependencies or product/auth-policy changes were needed.

## Changes and task mapping

| Files | Change and purpose | Plan mapping |
| --- | --- | --- |
| `infrastructure/local-auth/web/default.conf.template`, `compose.yaml` | Disable request-bearing web/Kong error logs; emit only method, status and duration as HTTP access counters | T4/T5, R1, AC8 |
| `infrastructure/local-auth/diagnostics.mjs`, `local-auth.mjs` | Allowlist fixed counter lines when exporting runtime evidence; omit arbitrary container messages, request paths/queries, headers and bodies | T5, R1, AC8 |
| `infrastructure/local-auth/local-auth.mjs` | Read only stable project identity for recovery; list and inspect project-owned resources through Docker without Compose interpolation; verify worktree/profile ownership before stopping/removing; retain volumes | T5, R2, AC2 |
| `infrastructure/local-auth/smoke.mjs` | Require Kong's exact no-route message, absent upstream latency and no cookie for forbidden paths/methods | T5, S1, AC3 |
| `infrastructure/local-auth/test/{helpers,diagnostics.test,lifecycle.test,smoke.test}.mjs` | Retain reproducible CLI, privacy, TLS, cleanup isolation and route-boundary regressions | T5, R1/R2/S1 |
| `infrastructure/local-auth/README.md`, task plan/handoff/report | Document diagnostic tradeoff, recovery ownership boundary, Docker test opt-in, results and next stage | T1/T5, stage close |

Local commits, each after its focused verification:

1. `779edd8` — exclude request data from proxy diagnostics.
2. `eb25d93` — recover independently of startup configuration.
3. `853a294` — distinguish gateway route rejection from backend fallback 404.
4. `5c8a494` — handle Docker container recovery states explicitly.
5. `00e2a13` — cover every accepted recovery state and protect Docker fixture cleanup.

T0-T5 remain implemented. R1/R2 and S1 have no outstanding implementation work.
Small necessary additions are a diagnostics helper and tracked regression files;
they stay within the approved privacy/recovery/smoke behavior. No app source,
contract, production gateway, Dockerfile or dependency lock changed.

## Executed verification

| Command / check | Actual result |
| --- | --- |
| `node --check` for `local-auth.mjs`, `diagnostics.mjs`, `smoke.mjs` and lifecycle test | PASS |
| `node infrastructure/local-auth/local-auth.mjs check` | PASS — Compose, exact production-route comparison and CA/name/expiry validation |
| `LOCAL_AUTH_TEST_WEB_IMAGE=thanh-tam-auth-local-e7123c9e-web:latest node --test --test-concurrency=1 infrastructure/local-auth/test/*.test.mjs` | PASS — 16 tests, zero failures/skips, final run at `853a294` |
| `node infrastructure/local-auth/local-auth.mjs up` | PASS — existing images, no build; Mongo/init/Auth/Kong/web ready |
| `node infrastructure/local-auth/local-auth.mjs status` | PASS — four healthy running services and exited mongo-init shown correctly |
| `node infrastructure/local-auth/local-auth.mjs smoke` after the stronger route assertion | PASS — 16 anonymous/gate assertions on the actual profile |
| `node infrastructure/local-auth/local-auth.mjs down`, then `status` | PASS — five containers and three networks removed; no task containers remain |
| Exact project-filtered Docker container/network listing and Mongo volume inspect | PASS — no task containers/networks; `thanh-tam-auth-local-e7123c9e_mongo-data` retained |
| `npm test` | PASS — root build, 24 static tests (including 9 gateway tests), 5 workspace tests, 15 platform, 41 Auth and 9 delegation tests: 94 total, zero failures/skips |
| `npm run typecheck` | PASS — all defined Node workspace typechecks |
| `git diff --check` and baseline diff check | PASS |
| `git ls-remote origin refs/heads/main` | PASS — baseline remains `f892dff` |

The privacy regression uses the actual mounted HTTPS template in disposable web
containers. Connection refusal, untrusted upstream CA and wrong hostname each
return 502 while raw Docker logs and exported evidence omit synthetic query,
referrer, cookie, CSRF and body markers. Fixed method/status/duration counters
remain observable, and the HTTPS upstream receives no request when TLS fails.
The CLI export test also injects arbitrary unknown-secret error lines to prove
they are dropped rather than relying only on generated-secret replacement.

Recovery tests exercise invalid trust, blank JWT, bad Origin/port, an invalid
startup data path, absent startup fields and missing Compose/certificates in
isolated fixtures. Startup commands retain full validation; recovery reads the
project identity only. Ambiguous project identities and mismatched project,
worktree, service or network ownership fail before mutation. An actual Docker
fixture proves down removes only its containers/networks, leaves an unrelated
container/network running, retains its named-volume marker and tolerates repeated
down. Cleanup removes only disposable test-created resources after the assertions;
the profile's existing Mongo volume is never a test cleanup target.

The route regression uses a CA-verified synthetic HTTPS server: Kong-shaped
no-route responses pass, while generic backend 404s and even no-route text with
an upstream-latency header fail immediately. This test validates the smoke's
assertions; the separate actual-profile smoke validates Kong routing.

## Follow-up for review conditions

The lifecycle conditions from the corrective Review were implemented and verified:

- `running`/`restarting` containers are stopped then removed; `paused` containers
  are unpaused, stopped and removed; `created`/`exited` containers are removed
  directly; `dead` containers use `docker rm --force`; `removing` containers stop
  recovery before logs or mutation and request a retry after Docker finishes.
- The focused lifecycle test covers all seven accepted states and the real Docker
  fixture now pauses its owned container before recovery. Setup cleanup tracks each
  successfully created network and volume, so partial setup failures do not leak
  resources.
- `LOCAL_AUTH_TEST_WEB_IMAGE=thanh-tam-auth-local-e7123c9e-web:latest node --test
  --test-concurrency=1 infrastructure/local-auth/test/lifecycle.test.mjs` passed
  **20/20**, with Docker enabled and zero skips.

The implementation and focused verification are complete. Formal `$test` and the
independent `$review` re-run remain separate next stages.

## Failure found and corrected during Cook

The first full-profile status run failed: Docker's inspect template accessed
`.State.Health`, which is absent on healthcheck-free `mongo-init`. No recovery
mutation occurred. The template now uses a safe optional map lookup, and the real
Docker recovery fixture explicitly disables its image healthcheck. The corrected
profile status, cleanup, 16 helper regressions and live smoke all passed. The
failure is not counted as a passing check.

## Evidence and limitations

- Root test/build output: ignored private
  `.test-data/local-auth-review-fixes-20261210/root-tests.log`; typecheck output:
  `typecheck.log` in the same directory.
- Profile up/down/status and smoke evidence remains in its generated ignored
  runtime directory. Synthetic fixtures are removed after tests. No real
  credential values are copied into this report or test source.
- No image rebuild was necessary: template mounts, runtime environment and host
  helper scripts changed. Root builds ran sequentially as part of `npm test`.
- FE application source is unchanged; FE unit/browser/deployment suites were not
  repeated in this corrective Cook. Earlier Test evidence remains historical.
- Request-bearing proxy error detail is deliberately unavailable in this local
  profile; safe HTTP counters and lifecycle/configuration checks remain available.
- No successful profile password login, signup or MFA, no CA installation in the
  browser, and no PR B/C implementation is claimed. Formal Test/Review was not run.
- No push, remote PR, merge, deployment or cleanup of user-owned data occurred.

Recommended next stage: `$test` focused on R1/R2/S1 and AC2/AC8, followed by
`$review`. Preserve the earlier reports and assess the new commits independently.
