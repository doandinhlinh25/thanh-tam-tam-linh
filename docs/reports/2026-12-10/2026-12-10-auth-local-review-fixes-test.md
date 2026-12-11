# Test: PR A review fixes — 2026-12-10

Status: **PASS** for the approved PR A scope and the corrective R1/R2/S1 changes.

Tested commit: `0dd5d17` on `feat/local-auth-runtime` in
`/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-local-auth`.
Verified base and remote `main`: `f892dff7be904597916f3c392726dc56b7758ff1`.
The tracked worktree was clean at Test preflight; only the Test report, plan and
handoff were added during this stage. Implementation files stayed unchanged. The
root `main` worktree, untracked user files and other worktrees were preserved.

## Scope and inputs

The approved plan is `docs/plans/2026-12-10/auth-local-pr-a.md`; the corrective
Cook report is `docs/reports/2026-12-10/2026-12-10-auth-local-review-fixes-cook.md`.
The actual diff from the verified base was inspected, including staged/unstaged
status, all three corrective implementation commits, Compose, the mounted web
template, CLI, smoke and committed regressions. No source or test expectation was
changed during this Test stage. Ignored helpers under
`.test-data/local-auth-review-fixes-test-20261210/` record commands and sanitized
outputs only.

Environment: Node 24.14.0, npm 11.9.0, Docker Engine 29.8.1, Compose 5.5.1,
OpenSSL 3.0.2, Chromium/Playwright available, Linux x86_64 and approximately
22 GiB memory. No service image was rebuilt during Test; the existing FE image
was used for Docker regressions because the profile mounts the changed web
template and the corrective changes are CLI/configuration behavior. Earlier Cook
builds remain sequential Auth → Kong → web with no OOM.

## Commands and results

| Command/check | Result |
| --- | --- |
| `git status --short --branch`, actual diff/status and `git diff --check f892dff...HEAD` | PASS — clean tracked worktree and scoped diff |
| `git ls-remote origin refs/heads/main` | PASS — `f892dff7be904597916f3c392726dc56b7758ff1` |
| `node --check` for `local-auth.mjs`, `diagnostics.mjs`, `smoke.mjs`, `mongo-init.js` | PASS |
| `node --test --test-concurrency=1 infrastructure/local-auth/test/*.test.mjs` with `LOCAL_AUTH_TEST_WEB_IMAGE` | PASS — 16 tests, 16 passed, 0 failed, 0 skipped |
| `npm test` | PASS — build plus 94 tests: 24 static, 5 workspace, 15 platform, 41 Auth, 9 delegation; 0 failures/skips |
| `npm run typecheck` | PASS — all Node workspaces |
| `apps/web npm run typecheck` | PASS |
| `apps/web npm test -- --run --maxWorkers=1` | PASS — 221 tests in 14 files |
| `apps/web npm run build` | PASS — TypeScript and Vite production build |
| `FE_GATEWAY_IMAGE=... node --test --test-concurrency=1 test/gateway-deployment.test.mjs` | PASS — 8 deployment/proxy/TLS tests |
| `apps/web npm run test:e2e -- --config=playwright.auth.config.ts --workers=1` | PASS — 14 Auth fixture browser tests |
| `apps/web npm run test:e2e -- --workers=1` | PASS — 7 demo/disabled-Auth browser tests |
| `node --test --test-concurrency=1 test/live-auth-artifacts.test.mjs` | PASS — 2 artifact privacy/timeout tests |
| Fresh init, offline stopped-runtime, sequential build/fail-stop, invalid prerequisite and static profile probes | PASS |
| Actual `local-auth up → status → smoke → boundary/runtime/image checks` | PASS — healthy profile, 16 smoke checks, exact routes, TLS, Mongo role and no OOM |
| Actual runtime-failure probe with Auth stopped, invalid JWT/trust/Origin/port/data path, `status` and repeated `down` | PASS — Kong returned bounded 504, fixed counters remained, no request marker leaked, 5 containers/3 networks removed, volume retained |
| `docker ps`/network project filters and Mongo volume inspection after cleanup | PASS — no task containers/networks; `thanh-tam-auth-local-e7123c9e_mongo-data` retained; unrelated stopped container remained |
| Generated credential/private-key scan across source, reports and sanitized evidence | PASS — 47 files checked, no generated values found |

The committed regression suite covers exact fixed-counter allowlisting, unknown
secret markers in arbitrary errors, Nginx connection/CA/hostname failures,
project-label ownership, foreign-resource rejection before mutation, malformed
startup settings, repeated shutdown, volume retention, Kong no-route versus
backend 404 and Docker isolation. The actual profile checks additionally cover
HEAD, all six preflights, Origin failures, internal/admin paths, replica-set
name, least-privilege role and zero gate accounts.

## Acceptance mapping

| Criterion | Status | Evidence |
| --- | --- | --- |
| AC1 — verified clean baseline | pass | Remote SHA and implementation parent remain `f892dff`; dedicated worktree status clean |
| AC2 — isolated profile and bounded cleanup | pass | Actual up/status/down, label ownership checks, foreign-resource tests, repeated down, no task resources and retained Mongo volume |
| AC3 — exact HTTPS Auth operations, no retries and trust | pass | Kong parse, route/boundary tests, actual 16 smoke checks, no-route response and no upstream-latency header |
| AC4 — mandatory replica-set/Auth prerequisites | pass | Root standalone-Mongo rejection plus 9 invalid Auth startup cases |
| AC5 — registration closed | pass | Actual smoke returns `403 REGISTRATION_DISABLED` with no cookie; gate account count remains zero |
| AC6 — real Auth FE and same-origin gateway | pass | FE typecheck/build/browser/deployment checks, bundle scan and actual mounted proxy |
| AC7 — verified TLS and forwarding boundaries | pass | CA/name checks, wrong-CA/name rejection before forwarding, Origin/cookie/CSRF preservation |
| AC8 — credential-free diagnostics/evidence | pass | Nginx/Kong error logs discarded, fixed-counter exporter, raw/evidence marker scans and 16 regressions |
| AC9 — focused commits | pass | Corrective commits `779edd8`, `eb25d93`, `853a294` each followed by focused checks; docs checkpoint `0dd5d17` |
| AC10 — honest PR A boundary | pass | No successful live login/signup/MFA claimed; browser fixtures and synthetic probes labeled; PR B/C remain separate |

## Failure analysis

One new runtime probe initially assumed a stopped Auth upstream would return only
502/503. The actual Kong route returned 504 after its configured bounded timeout.
The probe was not counted as passing; the evidence recorded the status, the
assertion was corrected to accept the valid 502/503/504 upstream-failure range,
and the full `up → failure/privacy checks → invalid-config recovery → down`
sequence passed. No production safeguard or tracked test was weakened.

The first Cook status check also found that Docker's inspect template accessed a
missing `.State.Health` field for healthcheck-free `mongo-init`. Cook fixed that
with an optional map lookup, and this Test reran actual status and cleanup
successfully. Both events are retained in the Cook/Test evidence rather than
reported as initial passes.

## Coverage limits and blockers

- The OPA executable is not installed, so standalone `opa test` is BLOCKED. OPA
  source is unchanged; root gateway tests pass and this does not block the local
  Auth profile criteria.
- No lint script exists in the root or FE manifests; no lint result is claimed.
- Browser CA installation and successful profile password login, signup, session
  restore or MFA are outside PR A and were not claimed. FE browser tests use
  fixtures, while the actual profile tests use anonymous/gate boundaries.
- The separate full production gateway fixture was not started; PR A's Auth-only
  runtime and current route/config checks are the agreed scope.

All required PR A checks and corrective R1/R2/S1 checks passed. Recommended next
stage: `$review` for an independent decision on the actual diff and this report.
