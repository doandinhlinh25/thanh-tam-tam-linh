# Test — PR A: isolated local Auth runtime

- Date: 2026-12-10.
- Overall status: **PASS for the approved PR A scope**.
- Tested commit: `a6752580f3c31758bd3799f77d49e9eca1c48347` on `feat/local-auth-runtime`.
- Base: `f892dff7be904597916f3c392726dc56b7758ff1`; remote main returned the same SHA during Test.
- Worktree: `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-local-auth`.
- Approved plan: `docs/plans/2026-12-10/auth-local-pr-a.md`, sections 8 and 10.
- Skills: repository `test` and `frontend-testing`.
- Start state: clean tracked/staged/untracked status in the implementation worktree. Actual final diff, manifests, Compose, scripts, template, routes, commit file lists and Cook handoff were inspected.
- Test changes: report/plan/handoff documentation only. No product source, contract, safeguard, dependency version or tracked test expectation was changed.

## Environment and evidence

Node 24.14.0, npm 11.9.0, Docker Engine 29.8.1, Compose 5.5.1, OpenSSL 3.0.2,
Linux x86_64 and cached Chromium were available. Root and FE dependencies were
installed from their existing lockfiles. Available memory at preflight was about
16 GiB; all service image builds ran one at a time. FE tests and browser suites
used one worker. No OOM occurred; running application containers also reported
`OOMKilled=false` and healthy states.

Private command records, sanitized logs and temporary assertion scripts are in
`.test-data/local-auth-test-20261210/`. Each command record includes its arguments,
working directory, start/end times and exit status. Runtime-specific evidence is
under `.test-data/local-auth/<generated-project>/`. These directories are ignored
and excluded from commits. Temporary scripts exercise actual commands and HTTP
boundaries; they are not a new permanent repository test suite.

The final built image IDs were:

| Image | ID |
| --- | --- |
| Auth | `sha256:9d2f347172d9cce78d14c0161a2019a73b8ea7022cda9ab8402faa8ac4435ab3` |
| Kong | `sha256:f8e79c11df60f752dcf0495c421b4af4e4a607cddded81e56e427595bb5e3bb5` |
| Web | `sha256:ea2605cde12f6e24ec7d91b00088a8ba03be939b5d2f84a04beeb0a6db1fd815` |

## Repository checks executed

The root commands below ran at the implementation worktree root. FE commands ran
in `apps/web`. A private command recorder wrapped the listed commands, saved their
output and propagated their exit status. Dependencies and lockfiles were not upgraded.

| Command | Exit | Result |
| --- | --- | --- |
| `MONGOMS_DISABLE_POSTINSTALL=1 npm ci --no-audit --no-fund` (root) | 0 | PASS — existing Node dependency tree installed |
| `npm run build` (root) | 0 | PASS — Node workspaces compile |
| `npm run typecheck` (root) | 0 | PASS — Node workspaces typecheck |
| `npm test` (root) | 0 | PASS — 94 tests, zero failures/skips across static, workspace, platform, Auth and actor-delegation groups |
| `npm ci --no-audit --no-fund` (FE) | 0 | PASS — existing FE dependency tree installed |
| `npm run typecheck` (FE) | 0 | PASS |
| `npm test -- --run --maxWorkers=1` (FE) | 0 | PASS — 221 tests in 14 files |
| `npm run build` (FE) | 0 | PASS — TypeScript and Vite production build |
| `FE_GATEWAY_IMAGE=thanh-tam-auth-local-e7123c9e-web:latest node --test --test-concurrency=1 test/gateway-deployment.test.mjs` (FE) | 0 | PASS — all 8 Vite/Nginx deployment, proxy, configuration and TLS tests; Docker cases were enabled |
| `npm run test:e2e -- --config=playwright.auth.config.ts --workers=1` (FE) | 0 | PASS — 14 browser Auth fixtures |
| `npm run test:e2e -- --workers=1` (FE) | 0 | PASS — 7 demo/disabled-Auth browser checks |
| `node --test --test-concurrency=1 test/live-auth-artifacts.test.mjs` (FE) | 0 | PASS — 2 synthetic failure/timeout artifact checks; their intentional inner failures were observed without leaking credential sentinels |
| `node --check infrastructure/local-auth/local-auth.mjs` | 0 | PASS |
| `node --check infrastructure/local-auth/mongo-init.js` | 0 | PASS |
| `node --check infrastructure/local-auth/smoke.mjs` | 0 | PASS |
| `git diff --check f892dff7be904597916f3c392726dc56b7758ff1` | 0 | PASS — final implementation diff |

The root total is 24 static tests, 5 workspace tests, 15 platform integration
tests, 41 Auth tests and 9 actor-delegation tests. The existing Auth integration
case `startup prerequisites: missing MFA key and MongoDB standalone both refuse
to start` passed against actual temporary Mongo processes. This closes the
standalone-topology verification gap recorded during Cook.

The browser fixtures check synthetic signup/login/MFA, session transitions,
reload/logout, error/retry behavior, keyboard recovery and responsive widths.
They prove FE behavior with fixtures. They do not establish successful login,
signup or MFA against the PR A runtime.

## Profile checks executed

All following commands ran at the implementation worktree root. In this table,
`E` denotes the literal path `.test-data/local-auth-test-20261210`; it is only a
documentation abbreviation. `node E/run.mjs <label> <command>` recorded each
command and its exit status. Assertions use generated local data or synthetic
sentinels; no valid live account or MFA factor was supplied.

| Command | Exit | Result |
| --- | --- | --- |
| `node E/profile-checks.mjs static` | 0 | PASS — only intended services/networks; loopback-only HTTPS port; no Auth/Mongo/Kong host port; exact production route object; correct trust peer, production Auth and closed registration; TLS CA/name positive and negative checks; private modes |
| `node E/profile-checks.mjs fresh-init` | 0 | PASS — executes actual `init` in a disposable copied profile; unique project/credentials, valid separate 32-byte MFA key, verified SAN certificates, no secret output; second init exits 1 with identical env bytes |
| `node E/profile-checks.mjs cli` | 0 | PASS — actual CLI with a disposable Docker executable: Auth/Kong/web order, parallelism 1, stop on build/config failure, split-output secret redaction, invalid service/arguments/trust/route/cert rejection; down still works with bad TLS |
| `node infrastructure/local-auth/local-auth.mjs build` | 0 | PASS — real Auth → Kong → web builds finish in order; warm-cache builds, no OOM |
| `node E/offline-check.mjs` | 0 | PASS — actual smoke against the stopped runtime exits 1 within the bound and records FAIL with zero passing checks; no false readiness claim |
| `node infrastructure/local-auth/local-auth.mjs up` | 0 | PASS — retained-volume Mongo replica set and Auth/Kong/web healthy; Mongo init exits 0; no application build during up |
| `node infrastructure/local-auth/local-auth.mjs smoke` | 0 | PASS — all 16 named anonymous/gate assertions through CA-verified host HTTPS |
| `node E/profile-checks.mjs runtime` | 0 | PASS — rendered Nginx HTTPS/Host/Origin/no-retry directives, actual loopback binding, direct CA-verified Kong 401, rejection of HTTP Auth access and bundle secret/internal-origin scan |
| `node E/boundary-checks.mjs` | 0 | PASS — HEAD on me/csrf; all six preflights; missing/wrong Origin rejects registration; forbidden methods, suffixes, prefixes and admin/internal paths fail at Kong; replica-set name and least-privilege DB role; admin commands denied; gate-probe account count zero |
| `node E/profile-checks.mjs prerequisites` | 0 | PASS — 9 disposable Auth containers with networking disabled reject missing tenant token/JWT/Origin/App URL/MFA/Mongo URI, malformed MFA, short JWT and broad trusted-proxy configuration |
| `node E/proxy-checks.mjs` (first attempt, label `profile-proxy`) | 1 | TEST HARNESS ERROR — negative host-CA input accidentally reused the valid default CA; details below |
| `node E/proxy-checks.mjs` (corrected input, label `profile-proxy-confirm`) | 0 | PASS — exact local HTTPS template preserves GET/POST path/query, Host, Origin, request/response cookies, CSRF, body and forwarded HTTPS; wrong host CA/name and wrong upstream CA/name are rejected |
| `node E/image-checks.mjs` | 0 | PASS — Kong config parses inside the running container; image IDs recorded; exact sequential build evidence; all app containers healthy and not OOM-killed |
| `node infrastructure/local-auth/local-auth.mjs down` | 0 | PASS — removes only this project's containers/networks, retains Mongo volume |
| `node E/profile-checks.mjs cleanup` | 0 | PASS — no task containers/networks remain; Mongo volume retained; original unrelated containers preserved; generated credential/private-key scan of diff and log/JSON evidence passes |

The 16 built-in smoke assertions cover edge health, served FE entry, anonymous
me/csrf without cookies, allowed-Origin/CORS preservation, disabled registration
without a cookie, Auth preflight and eight forbidden method/path combinations.
The additional Kong probes verify its actual “no route matched” response rather
than accepting a backend 404 as proof of a gateway rejection.

The exact-template proxy test used disposable web containers with synthetic
request/response data and a temporary HTTPS echo server. It did not replace the
running profile's upstream or alter Auth. Both wrong-CA and wrong-hostname
upstream cases returned 502 **before an HTTP request reached the echo server**.
Every test-owned proxy container was stopped by its finally block.

## Acceptance mapping

This table uses the final numbered criteria in plan section 10. Section 8 has a
different shorthand numbering for some checks; the concrete requirements govern.

| Criterion | Status | Evidence |
| --- | --- | --- |
| AC1 — clean verified GitHub baseline | pass | First implementation commit `d412d20` has parent `f892dff`; clean preflight/Cook record; clean Test start; remote SHA rechecked |
| AC2 — isolated profile, unique runtime, bounded cleanup | pass | static/fresh-init/up/down/cleanup checks; only Mongo/init/Auth/Kong/web; unique generated project; original containers preserved and Mongo volume retained |
| AC3 — exact HTTPS Auth operations, no retries, current timeouts/trust | pass | parsed local service deeply equals production Auth service; Kong config parse; live method/path/prefix/internal probes; HTTP rejected; exact Kong `/32` |
| AC4 — mandatory replica set and Auth prerequisites | pass | root integration test rejects standalone Mongo; valid replica-set runtime; 9 additional invalid-config startup rejections |
| AC5 — registration closed with no cookie | pass | built-in smoke returns 403 REGISTRATION_DISABLED without Set-Cookie; read-only database count confirms zero probe accounts |
| AC6 — real Auth FE, same-origin gateway, no internal origin/secrets | pass | Compose build args, existing FE Dockerfile, successful FE/image builds, bundle scan and runtime request/proxy checks |
| AC7 — verified TLS chains and cookie/Origin/CSRF preservation | pass | host and Kong CA/hostname verification; exact-template synthetic GET/POST request/response checks; untrusted/wrong-name rejection before forwarding |
| AC8 — checks pass and evidence excludes credentials/keys | pass | repository suites, syntax/config/runtime smoke; split-output redaction; artifact suite; diff/evidence/bundle secret scans |
| AC9 — focused checkpoint commits with checks | pass | 5 scoped implementation checkpoints `d412d20`…`6545f48` and their Cook check record; separate documentation commits; final diff check passes. Cook's documentation-whitespace failure was preserved and corrected in `a675258` |
| AC10 — PR A distinguished from later live journeys | pass | No successful profile login/signup/MFA attempted; fixtures and synthetic proxies labeled; PR B/C remain follow-up work |

## Failure analysis and regression assessment

There is no unresolved failure in the tracked implementation or existing required
test suites. The only unexpected failure during this Test stage was in the new,
ignored proxy assertion script, not in product code:

1. Its negative host-CA call passed `caValue: undefined` to a helper whose default
   argument was the valid local CA. TLS correctly succeeded, so `assert.rejects`
   failed with `Missing expected rejection` at helper line 47.
2. The input was corrected to the actual system CA bundle, which does not trust
   this generated local CA. No assertion or TLS verification safeguard was removed.
3. `profile-proxy-confirm` reran the complete exact-template test and passed the
   valid case, wrong-host-CA/name cases and wrong-upstream-CA/name cases. The
   first failed log and command record are retained separately.

This is a verified test-setup error; replaying it against base application source
would not test a product change. No required existing check failed, so a base
worktree rerun for product-regression classification was not necessary. Actual
tracked differences remain the planned local profile and task documentation.

## Coverage limits and stage boundary

- Successful browser login, session restoration/logout, signup and live MFA on
  this runtime remain PR B/C work. Fixtures and the root disposable integration
  suites are not represented as that live evidence.
- The generated CA was not installed into the user's OS/browser trust store.
  Profile HTTP probes verified the explicit CA; browser regressions used their
  existing fixture configurations. No certificate bypass was introduced.
- No lint script exists in the root or FE manifests; no lint result is claimed.
  The OPA executable is absent and OPA source is unchanged; standalone `opa test`
  was not run. Existing gateway static checks ran within root npm test.
- The separate full production gateway fixture was not started. PR A's actual
  Auth-only profile, current Kong config parse and boundary probes provide this
  scope's runtime evidence. Its unrelated OPA/business-service/fault scenarios
  are not claimed.
- npm printed an existing package deprecation warning during FE installation.
  No audit fix, dependency upgrade or new package was added. Cook's audit
  warnings remain outside this profile change.
- End state: task runtime and temporary proxy containers stopped; only the
  task-owned Mongo volume, images and ignored private evidence/data are retained.
  Other worktrees and unrelated user files are preserved.

All required PR A checks succeeded. Next stage: `$review` of the actual diff and
this evidence; no review decision, push, remote PR, merge or deployment was made
during Test.
