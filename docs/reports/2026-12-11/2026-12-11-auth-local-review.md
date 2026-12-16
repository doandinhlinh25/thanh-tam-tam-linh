# Review: PR A local Auth runtime — 2026-12-11

Decision: **APPROVE** for the approved PR A local-runtime scope.

The two conditions in the previous Review are resolved. Code inspection, fresh
Docker regressions, injected fixture failures and a fresh actual-profile smoke
verify the intended behavior. No new confirmed defect or unresolved integration
condition was identified. This is acceptance of a local developer runtime, not a
production or successful live-login certification.

## Scope and method

- Reviewed HEAD: `369962a6d3ca3c61a0b79dc8789c3e40dcf64135` on
  `feat/local-auth-runtime`. The implementation is identical to the tested
  `a472326`; the intervening commit adds only the Test report and handoff.
- Approved baseline: `f892dff7be904597916f3c392726dc56b7758ff1`. The first
  implementation commit's parent is exactly this commit.
- Current verified remote main: `a5002d234f6655d39a2832fe1c40eac4e713825f`.
  The branch is 19 commits ahead and 2 behind. Those two remote commits change
  Chat observability and share no changed paths with PR A. Auth route semantics
  still match both the checked-out declaration and current remote main.
- Inputs: original PR A/B/C split, approved `auth-local-pr-a.md`, brainstorm,
  Cook/handoff history, previous conditional Review and the 2026-12-11 Test report.
- Read the actual full implementation diff from the plan baseline, the condition
  fixes since `d895a6f`, all local-auth source/config/tests and the relevant
  unchanged Dockerfiles, gateway entrypoint and Auth boundaries. Staged,
  unstaged and untracked status was clean at preflight.
- This is a fresh review pass in the same conversation as Cook/Test, supported by
  direct source inspection and new probes; it is not a separate human or
  separate-agent approval. No implementation files were edited.

The 23-file branch diff contains only `infrastructure/local-auth/` and task
documentation. Auth/FE application source, production gateway/OPA, API contracts,
dependency locks and existing Dockerfiles are unchanged.

## Findings and condition closure

No new findings requiring changes. Previous conditions are closed as follows:

| Previous item | Resolution and evidence |
| --- | --- |
| Medium concern: accepted Docker states all went through `stop` | `local-auth.mjs:130` rejects `removing` before logs or mutation. Lines 139–150 stop `running`/`restarting`, unpause then stop `paused`, directly remove `created`/`exited`, and force-remove only verified `dead` IDs. Summary success occurs only after container/network commands succeed. The committed suite covers all seven accepted states; the real fixture starts paused, retains a volume marker and leaves unrelated resources running. Fresh run: 24/24 tests, zero failures/skips. |
| Low suggestion: fixture setup occurred before cleanup protection | `lifecycle.test.mjs:133` initializes ownership variables; all Docker setup is inside the `try` at line 140, and the `finally` at line 171 targets only resources whose creation succeeded. A read-only probe evaluated the actual callback with creation failures at the second network and at volume creation. Both cases clean all previously created resources in the new code; the prior `d895a6f` callback performs no cleanup in those cases. No production/test source was modified for the probe. |

The earlier confirmed R1/R2 fixes remain intact: proxy errors discard request
contents; runtime export allowlists fixed method/status/duration fields; recovery
loads stable project identity independently of startup configuration, validates
worktree/config/service/project ownership and never removes retained volumes.
The gateway smoke regression also rejects backend fallback 404s and responses
with upstream-latency headers.

## Acceptance criteria

Identifiers below follow section 10 of the approved plan; section 8 uses a
different label order for some test topics. Sequential-build behavior and
unrelated-runtime isolation were also reviewed explicitly.

| Criterion | Status | Code and verification |
| --- | --- | --- |
| AC1 — clean verified baseline | Pass | First implementation parent is `f892dff`; dedicated worktree; clean Review preflight. Current remote changes are disjoint. |
| AC2 — isolated profile, unique data and bounded cleanup | Pass | Five configured services, internal edge/database networks, only web loopback publication; exact-ID ownership checks; state-specific recovery; fresh real Docker fixture and full-profile cleanup retain volumes and preserve unrelated containers. |
| AC3 — exact HTTPS Auth routes, no retries and trust | Pass | Parsed local Auth service equals the production Auth section at both baseline and remote main. Routes use HTTPS, approved methods, retries 0 and bounded timeouts. Nine gateway static tests and sixteen actual-profile smoke assertions pass. |
| AC4 — mandatory Auth and Mongo prerequisites | Pass | Compose requires generated JWT/service/MFA/Origin values and replica-set URI, bootstrap creates/verifies only `readWrite` on `auth_local`, and startup waits for bootstrap/health. Prior actual prerequisite probes and fresh Test's 41 Auth tests cover fail-closed startup, including standalone Mongo rejection. |
| AC5 — registration closed with no session | Pass | Compose hardcodes `AUTH_REGISTRATION_ENABLED=false`; fresh actual smoke gets `403 REGISTRATION_DISABLED` and no cookie. Earlier least-privilege/account-count probe confirms zero gate-probe accounts; registration guard is unchanged. |
| AC6 — real-Auth FE uses only same-origin gateway | Pass | Real-Auth build argument is true and public API origin empty; mounted template proxies to Kong. Test's FE build/typecheck, unit/browser/proxy checks pass. Earlier bundle scan verifies no direct Auth URL or generated secrets; those inputs remain unchanged. |
| AC7 — verified HTTPS and forwarding | Pass | Generated SAN certificate, CA/name checks, `proxy_ssl_verify on`, fixed HTTPS scheme, Origin/Host/cookie/CSRF forwarding and no upstream retry. Test's eight deployment checks and fresh actual HTTPS smoke pass. |
| AC8 — static/config/smoke and private evidence | Pass | Fresh 24 local-auth regressions include unknown-secret export filtering and real TLS/connection-error privacy; fresh smoke passes. Scans of all 23 changed tracked files and fresh runtime records contain no generated credentials/private-key material. Runtime/env modes remain 0700/0600. |
| AC9 — focused commits | Pass | Five original checkpoints plus small privacy, recovery, smoke and condition-fix commits; source, tests and docs are separated. The sequential build loop awaits each service and exits on first failure; recorded build order is Auth → Kong → web. No image rebuild was needed during this Review. |
| AC10 — honest PR A boundary | Pass | README, plan and reports separate anonymous/gate runtime evidence from PR B/C account, session and MFA journeys. No successful live login/signup/MFA claim. |

## Fresh Review checks

| Check | Result |
| --- | --- |
| `git status --porcelain=v1 -uall`, diff inspection and `git diff --check f892dff...HEAD` | PASS — clean preflight and scoped diff |
| `git fetch origin main`, `git ls-remote origin refs/heads/main`, remote path intersection | PASS — remote `a5002d2`; no shared changed paths |
| `git merge-tree f892dff HEAD origin/main` | PASS — no conflicting file changes, no branch/worktree merge performed |
| `LOCAL_AUTH_TEST_WEB_IMAGE=thanh-tam-auth-local-e7123c9e-web:latest node --test --test-concurrency=1 infrastructure/local-auth/test/*.test.mjs` | PASS — 24 tests, zero failures/skips |
| `node --test test/gateway-auth-config.test.js` | PASS — 9 tests, zero failures/skips |
| Resolved Compose/YAML assertions without printing generated settings | PASS — only five expected services, loopback-only port, internal networks, closed gate, exact trusted peer, real-Auth FE and no CA private-key mount; routes match baseline and remote main |
| Injected partial-setup failures in actual lifecycle callback, compared with `d895a6f` | PASS — both new-code cases clean every successfully created resource; old-code cases reproduce missing cleanup |
| CLI `up → status → smoke`, Kong config parse and OOM inspection using existing images | PASS — four healthy services, normal exited init, sixteen smoke assertions, Kong parse succeeds, no OOM |
| CLI `down → status`, project-filtered Docker inspection | PASS — five containers and three networks removed, no project containers/networks remain, named-volume identity/creation timestamp unchanged, unrelated container identity/state unchanged during probe |
| Generated-credential/private-key scan of tracked diff and fresh runtime evidence; prior build-order inspection | PASS — no generated values or key blocks; recorded Auth/Kong/web sequence correct |

Git 2.34.1 does not support `merge-tree --write-tree`; that attempted command
failed before any merge. The supported three-input read-only form above completed
successfully. This was a tooling compatibility issue, not an implementation or
test failure.

The new smoke evidence is
`smoke-1796955395968.json` in the generated ignored runtime directory. CLI up,
status, runtime and down records are likewise retained there. No credentials,
cookies, private keys or response bodies are copied into this report.

## Test evidence assessment

The 2026-12-11 Test outputs in this conversation support root build/typecheck and
94 tests; FE typecheck/build, 221 unit tests, eight deployment tests, fourteen
Auth fixture browser tests, seven demo/disabled browser tests and two artifact
tests. OPA passes 1/1 through the locally available pinned OPA container. The
interrupted first root test was rerun to a completed exit 0; the interrupted
runtime startup was verified by status and cleanup. Neither interruption is used
as an unobserved passing exit code.

The latest Test did not rerun the actual-profile smoke; it relied on earlier
runtime evidence for some unchanged acceptance points. This Review closes that
gap with the fresh 16-assertion smoke and verifies the previous prerequisite,
privacy, invalid-config recovery, build-order and boundary command records. The
condition fixes change only lifecycle operations and fixture cleanup, which the
fresh suite and injected failure probes exercise directly.

The fake-Docker tests verify selected operations and refusal before mutation;
they do not recreate real daemon `dead`/`removing` states. Real paused-container
recovery, retained data, ownership isolation and actual profile shutdown provide
the complementary engine evidence. Test expectations were not weakened.

## Remaining limits and final decision

- Review uses the same conversation as implementation/testing. No separate human
  security or GitHub review is claimed.
- PR A is a local developer profile. Successful real-account password login,
  session restoration, signup, MFA, browser trust installation and the full
  production gateway remain separate work.
- The host OPA binary and lint scripts are absent. OPA was tested in its pinned
  container; no standalone host result or lint pass is claimed.
- A new future main commit requires a fresh publication preflight. The current
  disjoint Chat changes have no merge conflict, but their combined tree was not
  used for a full integrated test run. No rebase is required by this Review.
- Historical plan/report entries retain earlier REQUEST CHANGES and conditional
  decisions; this report and the appended handoff record the current decision.

**APPROVE.** All PR A criteria and both prior conditions are verified. The branch
is ready for authorized push and PR creation after saving this Review checkpoint
and checking remote freshness. No implementation changes, push, merge, remote PR
or deployment were performed in Review. Final Git inspection confirmed only this
review report and the handoff as new stage writes, with no implementation diff.
