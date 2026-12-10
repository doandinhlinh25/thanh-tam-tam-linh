# Review: PR A review fixes — 2026-12-10

Decision: **APPROVE WITH CONDITIONS**.

The corrective implementation resolves the two confirmed defects from the first
review. The actual diff, committed regressions and fresh runtime evidence support
the approved PR A acceptance criteria. One recovery-state concern remains
unverified for rare Docker states, and one test-fixture cleanup improvement is
recommended before integration.

## Scope and evidence

- Reviewed branch: `feat/local-auth-runtime`, HEAD `e76512f`.
- Base: `f892dff7be904597916f3c392726dc56b7758ff1`; `git ls-remote` returned the
  same remote `main` SHA.
- Worktree: `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-local-auth`.
- Approved plan: `docs/plans/2026-12-10/auth-local-pr-a.md`.
- Test report: `docs/reports/2026-12-10/2026-12-10-auth-local-review-fixes-test.md`.
- Review inputs included the three-dot implementation diff, staged/unstaged and
  untracked status, prior REQUEST CHANGES report, Cook report, Test report,
  committed local-auth regressions and the actual Docker command records.
- No implementation files were modified during this review. Only this report and
  the task handoff are written by the review stage.

## Findings

### 1. Recovery state handling needs an explicit contract and regression

- Classification: **Concern**, not a confirmed failure on the available engine.
- Severity: **Medium**.
- Location: `infrastructure/local-auth/local-auth.mjs:112-140`.
- Finding: `projectResources()` accepts `created`, `restarting`, `running`,
  `removing`, `paused`, `exited` and `dead`, then `recover()` sends every accepted
  container ID through one `docker stop` call before `docker rm`. The implementation
  does not state or test how `dead` and the transient `removing` states are handled.
- Impact: if an engine rejects `docker stop` for one of those states, recovery
  stops before `docker rm` and network removal, leaving the documented `down`
  operation incomplete. The concern is limited to an unusual Docker lifecycle
  state; ordinary running, exited and paused containers were verified.
- Evidence: source inspection shows one unconditional stop path. A disposable
  check on Docker Engine 29.8.1 showed `docker stop` succeeds for a paused
  container and an exited container, so this review did not reproduce a failure.
  The committed lifecycle suite covers running containers and ownership failures,
  but does not create or simulate `dead`/`removing` states.
- Recommendation: define the supported state contract explicitly. Either handle
  paused/dead/removing states separately (`unpause`, remove directly when safe,
  or retry/re-read state) or reject unsupported transient states without claiming
  cleanup success. Add deterministic fake-Docker regressions for each accepted
  state and one real-engine probe where Docker can create it.

### 2. Disposable recovery fixture can leak setup resources on partial setup failure

- Classification: **Suggestion**.
- Severity: **Low**.
- Location: `infrastructure/local-auth/test/lifecycle.test.mjs:89-97`.
- Finding: the real Docker regression creates the owned network, unrelated network
  and named volume before entering its `try/finally` block. A failure during the
  second network or volume creation can leave resources from earlier setup steps.
- Impact: a failed test run may leave disposable Docker resources behind. This does
  not affect production cleanup or the profile's retained Mongo volume.
- Evidence: setup calls precede `try`; cleanup only runs after line 97. The normal
  16-test run cleaned its fixtures successfully.
- Recommendation: initialize resource variables to `undefined`, enter cleanup
  protection first, and remove only resources whose creation returned successfully.

## Confirmed fixes from the prior review

### R1 — diagnostic privacy

The prior request-bearing Nginx error-log defect is fixed. The web template and
Kong environment emit only fixed method/status/duration counters; request-bearing
error logs target `/dev/null`. `requestLogLine()` allowlists the counter format and
drops arbitrary output before runtime evidence is written. The actual Docker
regression exercised connection refusal, wrong CA and wrong hostname cases, and a
runtime failure probe checked raw logs and exported evidence for a synthetic query,
referrer, cookie, CSRF and body marker.

### R2 — recovery with invalid startup configuration

The prior Compose/config validation defect is fixed. `status` and `down` read only
the generated project identity, inspect project/worktree/config/service labels,
and operate on exact container/network IDs without Compose interpolation. Build,
up and smoke still call strict `loadRuntime()` validation. Actual tests covered
empty JWT, invalid trusted proxy, bad Origin/port, invalid data path, malformed
startup content, repeated shutdown, unrelated resources and retained volume data.

### S1 — gateway route boundary

Smoke now requires Kong's exact `no Route matched with those values` response,
absence of `x-kong-upstream-latency`, and no cookie. The committed synthetic
regression rejects generic backend 404s and no-route text with an upstream-latency
header. The actual profile route probes passed.

## Acceptance coverage

| Criterion | Status | Evidence |
| --- | --- | --- |
| AC1 — verified clean baseline | Pass | Dedicated worktree, parent/remote `f892dff`, clean tracked status |
| AC2 — isolated profile and bounded cleanup | Pass with condition 1 | Actual up/status/down, label checks, foreign-resource rejection, repeated down and retained Mongo volume; rare Docker state contract remains to be hardened |
| AC3 — exact HTTPS Auth operations, no retries and trust | Pass | Kong parse, 9 gateway tests, actual route/boundary probes and 16 smoke assertions |
| AC4 — replica set and mandatory Auth prerequisites | Pass | Root standalone-Mongo rejection plus 9 invalid startup cases |
| AC5 — registration closed | Pass | Actual `403 REGISTRATION_DISABLED`, no cookie, zero gate account |
| AC6 — real Auth FE and same-origin gateway | Pass | FE build/typecheck/unit/browser/deployment checks, bundle scan and live proxy |
| AC7 — TLS and cookie/Origin/CSRF boundaries | Pass | CA/name checks, wrong-CA/name rejection before forwarding and actual header/body preservation |
| AC8 — credential-free diagnostics/evidence | Pass | Fixed-counter exporter, `/dev/null` error channels, marker scans and 16 regressions |
| AC9 — focused commits | Pass | `779edd8`, `eb25d93`, `853a294`, documentation checkpoint `0dd5d17` and Test checkpoint `e76512f` |
| AC10 — honest PR A boundary | Pass | No successful live login/signup/MFA claimed; PR B/C remain separate |

## Test evidence assessment

The Test report is substantiated by command records and fresh output:

- Local-auth committed regressions: 16 passed, 0 failed, 0 skipped with Docker
  enabled.
- Root `npm test`: build plus 94 tests passed with no failures or skips; root
  typecheck passed.
- FE: typecheck, 221 unit tests, production build, 8 deployment tests, 14 Auth
  fixture browser tests, 7 demo/disabled browser tests and 2 artifact tests passed.
- Actual profile: `up`, `status`, 16 smoke assertions, route/Origin/CSRF and
  least-privilege boundary probes, image/health/OOM checks and invalid-config
  recovery passed. The stopped-Auth path returned a bounded 504, retained safe
  counters and did not leak the synthetic request marker.
- Cleanup left no task containers/networks and retained the Mongo volume. An
  unrelated stopped container remained intact. Generated-credential scanning
  covered 48 source/report/evidence files without printing values.
- Standalone `opa test` is unavailable because `opa` is not installed. OPA source
  and production policy were not changed; root gateway tests passed. No lint
  script exists in the root or FE manifests.

The first runtime-failure probe expected only 502/503, while the configured Kong
timeout correctly produced 504. The probe was recorded as a harness failure,
updated to accept the bounded 502/503/504 gateway-failure range, and rerun
successfully. This does not weaken product behavior or tracked expectations.

## Conditions and remaining risks

1. Before integration, add deterministic recovery coverage for the `dead` and
   `removing` states or narrow the accepted state list and document the behavior.
   The current Docker version passed paused/exited stop checks, so this is a
   recovery hardening condition rather than a reproduced defect.
2. Move disposable Docker resource creation inside cleanup protection in the real
   lifecycle test. This is test hygiene and is not a production data-safety issue.
3. PR A still does not claim successful live password login, session restoration,
   signup or MFA. Those remain PR B/C. Browser CA installation and standalone OPA
   execution are also outside this verification.

## Final decision

**APPROVE WITH CONDITIONS.** The two confirmed review defects are fixed and all
planned acceptance criteria pass on the tested environment. Address the two
small recovery/test-hygiene conditions above, then rerun the focused lifecycle
tests and review the resulting diff. No push, merge, PR publication or deployment
was performed.
