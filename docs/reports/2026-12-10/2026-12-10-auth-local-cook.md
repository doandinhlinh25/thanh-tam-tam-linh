# Cook — PR A: isolated local Auth runtime

- Date: 2026-12-10.
- Stage: Cook complete; formal Test and Review remain pending.
- Approved plan: `docs/plans/2026-12-10/auth-local-pr-a.md`.
- Implementation worktree: `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-local-auth`.
- Branch: `feat/local-auth-runtime`.
- Verified starting commit: `f892dff7be904597916f3c392726dc56b7758ff1`.
- `git ls-remote origin refs/heads/main` still returned that commit during Cook.
- The original dirty/stale main worktree and other worktrees were preserved.
- User authorized local focused commits in the original request and then approved Plan A/Cook. No push, merge, deployment or remote PR was performed.

## Implemented scope and task mapping

| Task | Files | Result and reason |
| --- | --- | --- |
| T0 | Git worktree/branch | DONE — separate initially clean checkout of verified remote main; no branch switch in dirty main |
| T1 | `infrastructure/local-auth/README.md`, `local-auth.mjs`, `compose.yaml` | DONE — task-owned profile, unique generated project name, ignored private runtime data and operator commands |
| T2 | `local-auth.mjs`, `mongo-init.js`, `compose.yaml` | DONE — generated credentials, distinct CA/leaf certificate, SANs for localhost/Kong, one-node replica set and readWrite-only Auth DB account |
| T3 | `compose.yaml`, `kong.yml`, `local-auth.mjs` | DONE — production Auth settings; default-closed registration; exact production Auth routes/methods/HTTPS/timeouts/no retries; route-drift check |
| T4 | `compose.yaml`, `web/default.conf.template`, `local-auth.mjs` | DONE — existing FE Dockerfile, real Auth enabled, same-origin API, HTTPS edge and verified Kong TLS; sequential builds |
| T5 | `smoke.mjs`, `local-auth.mjs`, `README.md`, `compose.yaml` | DONE — bounded anonymous/gate probes, sanitized timestamped evidence, project-scoped lifecycle and volume retention |

There are no changes to Auth/FE application source, contracts, shared packages,
production gateway files, dependencies or existing Dockerfiles. Runtime services
are only Mongo, Mongo init, Auth, Kong and web. Only web publishes a host port:
`127.0.0.1:3043`. Kong admin listens on its own loopback, without a host port.

Runtime data stays under `.test-data/local-auth/`. The generated env is `0600`;
the containing runtime directory is `0700`. The CA signing key is `0600` and is
never mounted. The leaf key is an individual read-only `0644` container mount
behind the private host directory so non-root Kong can read it. No trust store
was changed and no TLS verification bypass was added.

## Verification executed during Cook

Commands below use `node infrastructure/local-auth/local-auth.mjs` as `local-auth`.
Inline Node checks inspected resolved values only in memory and printed result
labels, never resolved environments, credentials or bodies.

| Check | Actual result |
| --- | --- |
| Git preflight/status/log/worktrees and remote main lookup | PASS — implementation starts at verified `f892dff`; root user files remain in place |
| `node --check` for local-auth.mjs, mongo-init.js and smoke.mjs | PASS |
| `local-auth init`; `local-auth check` | PASS — private generated state, Compose parses, exact route comparison passes, OpenSSL verifies localhost/Kong certificate chain and expiry |
| Repeat `init` with env-byte comparison and mode inspection | PASS — exits 1 without changing existing env; env `0600`, runtime directory `0700` |
| `local-auth build auth-service` | PASS — existing Node Dockerfile compiled its workspaces sequentially |
| `local-auth build kong` | PASS — started after Auth build completed |
| `local-auth build web` | PASS — started after Kong build completed; existing FE TypeScript/Vite build succeeds |
| Build-order evidence plus Docker image inspection | PASS — START/PASS Auth, START/PASS Kong, START/PASS web; images exist; no OOM occurred |
| Disposable CLI executable fixture | PASS — default order is Auth/Kong/web; forced Auth build failure prevents later builds; forced config failure prevents any build; every Compose call uses parallelism 1; a secret split across output chunks is redacted |
| `kong config parse /etc/kong/kong.yml` in the built image | PASS |
| `local-auth up` | PASS after the network correction below — Mongo/Auth/Kong/web healthy; Mongo init exits 0 |
| Final `local-auth up` after `down` with retained volume | PASS — existing database user/replica state can be reused without replacing credentials |
| `local-auth smoke` | PASS — 16 named assertions through the host HTTPS edge |
| Resolved profile and rendered `nginx -T` inspection | PASS — only intended services/ports, registration false, real Auth build argument true, empty public API base, verified Kong TLS and no retries |
| CA-verified request from web to `https://kong:8443/api/v1/auth/me` | PASS — 401, confirming the upstream chain/hostname work |
| Compiled FE bundle inspection | PASS — public Auth path prefix, no direct Auth origin and none of the generated credentials |
| Read-only Mongo count for the gate-probe email | PASS — zero accounts created |
| Disposable Auth startup checks with networking disabled | PASS — six missing values (tenant token, JWT secret, allowed origins, app URL, MFA key, Mongo URI) and a malformed MFA key each produce Auth's configuration rejection and exit 1 |
| `local-auth down`; project-filtered container/network/volume inspection | PASS — task containers/networks removed; Mongo volume retained |
| Diff/evidence scan against generated secret values/private-key marker | PASS — no generated credentials or private keys in the diff or recorded log/JSON evidence |
| `git diff --check` and scoped staging | PASS for implementation; the documentation checkpoint had trailing blank lines, corrected in a follow-up commit |

The 16 smoke assertions cover HTTPS edge health, served FE entry, anonymous me
and csrf without cookies, preserved allowed-Origin/CORS headers, closed signup
without a cookie, Auth preflight, and eight rejected path/method combinations.
No valid login, MFA completion or signup was attempted.

## Failures encountered and corrections

1. The unfinished initialization script had invalid quoting. It was replaced
   before initialization; syntax, initialization and certificate checks pass.
2. The first live host smoke failed at `/healthz`. Docker recorded the requested
   loopback binding but did not publish it when web joined only internal networks.
   A separate `browser` bridge, joined only by web, fixes host access. The internal
   edge/database networks and loopback-only published port remain enforced. Smoke
   then passed and the final retained-volume restart also passed.
3. The first invalid-env probe used `compose run` against the already-running
   fixed-IP Auth service and failed before reaching Auth. The probe was corrected
   to use disposable `docker run --network none` containers with config passed by
   environment names; all seven actual Auth rejections were then observed.
4. One bundle-inspection assertion assumed the compiled path contained a trailing
   slash. The existing client composes `/api/v1/auth` with an operation suffix.
   The inspection was corrected to that verified prefix; application code was not
   changed. The subsequent bundle, database and build-order checks passed.

5. The documentation checkpoint reported two extra blank lines at EOF. They were
   committed before that failure was acted on. A separate formatting correction
   preserves history; the final staged/diff/secret checks were rerun before it.

## Small deviations

- Added the web-only `browser` bridge because a host HTTPS binding needs a
  host-facing network on this Docker setup. It adds no service or extra host port.
- Mounted the local HTTPS template into the **existing** FE image rather than
  adding a duplicated local Dockerfile/entrypoint.
- Project name/subnet are generated per runtime to reduce cross-worktree collisions.
- Added timestamped redacted logs, an overall smoke result and an absolute request
  deadline so failures remain bounded and later attempts preserve prior evidence.
- Included the Scout/Brainstorm sources, approved plan, handoff and Cook report in
  the branch so the decision trail is available for review.

## Focused implementation commits

| Commit | Checkpoint |
| --- | --- |
| `d412d20` | Operator/runtime boundaries |
| `ecc9e8c` | Private credentials, TLS and replica bootstrap |
| `e4acea9` | Auth prerequisites and exact Kong routes |
| `625f45d` | Existing FE image, HTTPS edge and sequential build command |
| `6545f48` | Anonymous/gate smoke, bounded lifecycle, network correction and evidence |

The documentation handoff (`2e47c75`) and its formatting correction are separate commits. Generated state and unrelated
root files are excluded from every commit.

## Limitations and next stage

- This is Cook evidence, not an independent `$test`/`$review` decision.
- Full root npm tests, FE unit suites and browser Playwright journeys were not run
  in Cook. Existing Node/FE production compilation ran inside the image builds.
- A negative startup against an actual standalone Mongo server was not run; the
  valid replica-set startup and missing-Mongo-config failure were exercised. Test
  can assess the existing standalone-topology guard without expanding this profile.
- Browser trust installation and successful login/session restore/logout/MFA/signup
  are outside PR A. PR B/C remain separate follow-up work.
- The existing Node dependency install emitted npm audit findings (3 moderate,
  4 high, 4 critical). No dependency upgrade or audit fix was made in this PR.
- End state: the local runtime is stopped; its task-owned Mongo volume, private
  credentials, certificates, images and sanitized evidence are retained.
- Recommended next stage: `$test` against the approved PR A acceptance criteria.
