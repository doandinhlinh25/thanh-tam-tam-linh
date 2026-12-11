# Review — PR A: isolated local Auth runtime

- Date: 2026-12-10.
- Decision: **REQUEST CHANGES**.
- Reviewed HEAD: `446e3d55efa9588659e8e4f7becfdf12940a4d6c`, branch `feat/local-auth-runtime`.
- Base: `f892dff7be904597916f3c392726dc56b7758ff1`, from the approved plan; remote main still returned this SHA.
- Worktree: `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-local-auth`.
- Inputs: actual three-dot diff and clean staged/unstaged/untracked status, approved Plan A, Scout/Brainstorm requirements, Cook handoff, Test report, retained command records/logs and the assertions used in Test.
- This was a separate evidence-based review pass by the same Codex session that implemented/tested the change, not a second human or independent agent review. Critical claims were checked against code and targeted reproductions.
- Implementation files were not modified. Allowed writes are this report and the task handoff only.

The core topology and normal runtime behavior match the plan: an Auth-only stack,
production Auth settings, exact Kong routes, loopback HTTPS FE, verified upstream
TLS, closed registration, private generated state and sequential image builds.
The existing Test results are backed by command records and output. Two recovery/
diagnostic paths are nevertheless defective. One violates the explicit sanitized
evidence criterion, so the prior Test PASS is insufficient for acceptance.

## Findings

### R1 — Sensitive query values survive Nginx error logging and evidence sanitization

- Classification: **Confirmed defect**.
- Severity: **Medium** (local developer runtime; no actual credential exposure was attempted).
- Location: `infrastructure/local-auth/web/default.conf.template:9`, `infrastructure/local-auth/local-auth.mjs:17`, `infrastructure/local-auth/local-auth.mjs:175`.
- Finding: `access_log off` only disables access logging. The inherited Nginx error logger still includes the complete request line, including its query string, on upstream connection/TLS errors. `redact()` replaces generated env values, JWT-shaped strings and `tokenAdmin=...`, but leaves other token/query values intact. `down` copies these container logs into the advertised sanitized runtime evidence.
- Impact: a failing API request containing sensitive query data can persist that data in Docker logs and the exported runtime log. Private file permissions limit access but do not make the output sanitized. The template comment and AC8 currently promise more than the implementation guarantees.
- Evidence: the exact checked-in local template was mounted into a disposable instance of the built web image with `GATEWAY_UPSTREAM=https://127.0.0.1:9`. A CA-verified request to `/api/v1/auth/me?token=<synthetic-sentinel>` returned 502. `docker logs` contained the synthetic value and the full request line. Applying the **actual** `redact()` function extracted from the unchanged CLI to that captured output still retained the value. Only booleans were printed; no real token or credential was used.
- Reproduction: start the built web image with the local template and existing read-only TLS mounts, point its HTTPS upstream at an unreachable loopback port, send the above synthetic request, read its logs and pass them through `redact(output, runtimeEnv)`. Expected: the marker is absent from evidence. Actual: the marker remains. The disposable container was stopped in `finally`; no profile configuration was changed.
- Recommendation: prevent request-bearing error data from entering local evidence. Use a safe error-logging policy for this profile and/or an allowlist-based exporter that discards request/query/referrer contents, rather than relying only on replacements of known generated values. Add a synthetic upstream-failure regression that inspects both captured container logs and exported evidence; preserve TLS verification and useful non-sensitive failure status.
- Acceptance affected: **AC8 fails** for failure-path evidence privacy.

### R2 — Shutdown depends on valid startup configuration

- Classification: **Confirmed defect**.
- Severity: **Medium**.
- Location: `infrastructure/local-auth/local-auth.mjs:67`, `infrastructure/local-auth/local-auth.mjs:171`, `infrastructure/local-auth/compose.yaml:53`.
- Finding: `status`/`down` call `loadRuntime()`, which rejects an invalid Origin/port/trusted-proxy setting before any cleanup command. Even when that reader succeeds, `compose down` parses all the startup-required `${VAR:?...}` expressions. A missing/empty JWT or another required startup value aborts shutdown. The code comment says down remains available with incomplete config, and the README recommends it after failures, but only the expired/bad-certificate case was tested.
- Impact: after editing or partially losing configuration for a running project, the documented recovery command can leave its containers running. The operator must repair unrelated startup values or use an undocumented manual Docker fallback to stop the known task project. Normal cleanup works; this finding concerns cleanup under invalid configuration.
- Evidence: with the generated project identity intact, the actual `loadRuntime()` body was evaluated against an in-memory copy of the env with a broad proxy CIDR; it rejected with `Auth must trust only the exact Kong peer /32`. Separately, the same Docker Compose down arguments used by the CLI were run with `JWT_SECRET` empty in its effective environment: exit 1, required-variable interpolation error, before resource operations. The real env file and existing resources were not modified. Code inspection confirms both paths precede shutdown.
- Reproduction: initialize/start the profile, then leave its project identity intact while making `JWT_SECRET` empty or its proxy setting invalid, and invoke `node infrastructure/local-auth/local-auth.mjs down`. Expected: safely stop/remove only the known project while retaining its volume. Actual: startup validation/interpolation prevents shutdown.
- Recommendation: separate validated cleanup identity from startup configuration. Provide a shutdown path or bounded fallback that requires only the task-owned project identity, targets exact project labels, and retains volumes. Keep full config validation for build/up/smoke. Add regressions for invalid trust and missing mandatory values, verifying unrelated containers and volumes remain intact.
- Acceptance affected: **AC2 fails for the recovery path**; normal project scoping/volume retention is verified.

### S1 — Retain narrowly scoped regression assertions in the repository

- Classification: **Suggestion**.
- Severity: **Low**.
- Location: `infrastructure/local-auth/smoke.mjs:73` and the ignored Test helpers.
- Finding: valuable CLI fail-stop, invalid-config cleanup and exact-template checks currently live in ignored temporary scripts. The committed smoke accepts a generic JSON 404 with a message for forbidden routes; it does not distinguish Kong rejection from an Auth fallback 404.
- Impact: another checkout or CI cannot rerun the richer assertions directly, and future route or error-path regressions can pass the smaller smoke.
- Evidence: the Test report labels its helpers temporary; the smoke predicate checks only status/message/cookie. The separate Test boundary helper additionally checks Kong's no-route message and absence of upstream latency.
- Recommendation: while fixing R1/R2, retain small behavior-focused regressions for those defects and strengthen forbidden-route smoke to identify Kong rejection. This is a maintenance suggestion, not a separate acceptance blocker.

## Scope, architecture and conventions

- The diff contains only `infrastructure/local-auth/` and task-specific plan/handoff/reports. Application source, contracts, production Kong/OPA, existing Dockerfiles and dependency locks are unchanged.
- The existing FE image is reused; the mounted HTTPS template is justified by the local browser edge. The web-only host-facing bridge is a documented necessary correction; Auth/Mongo/Kong publish no host ports.
- Local Auth service/routes deeply match the production declaration: exact methods/paths, HTTPS, port 8080, retries 0 and current timeouts. The CLI rejects declaration drift.
- Auth owns sessions/CSRF and uses a least-privilege database account. Registration remains false; no tenant/course capabilities or live credentials were invented.
- Generated secrets/TLS stay ignored; the CA signing key is not mounted; host directory and env protections are appropriate for this local profile. The leaf-key read-only mode is documented for non-root Kong.
- No unrelated refactor, new library, data migration, production deployment or remote Git mutation was introduced. The confirmed privacy and cleanup issues are confined to the new local runtime tooling.

## Acceptance coverage

Statuses use the plan's final section 10 numbering. A fail on a recovery/diagnostic
path does not discard the verified normal-path evidence.

| Criterion | Review status | Evidence/qualification |
| --- | --- | --- |
| AC1 — clean verified baseline | pass | First implementation parent is `f892dff`; clean worktree at review start; remote SHA rechecked |
| AC2 — isolated runtime and bounded cleanup | **fail** | Intended services/project/volume retention verified; R2 prevents documented recovery cleanup with invalid startup config |
| AC3 — exact HTTPS Auth routes, no retries and trust | pass | Actual route/config diff, passing route tests, retained live boundary probes and fresh `check` |
| AC4 — mandatory replica set/Auth configuration | pass | Actual startup guards, Test standalone-Mongo case and invalid-config container evidence |
| AC5 — registration gate without cookie/account | pass | Smoke assertion and Test DB-count evidence; false registration setting in Compose |
| AC6 — real Auth FE, same-origin gateway, no bundled secrets | pass | Existing Dockerfile/build args, bundle scan, source boundaries and proxy evidence |
| AC7 — verified TLS and cookie/Origin/CSRF preservation | pass | Explicit CA/name checks, rendered template and synthetic exact-template forwarding/rejection evidence |
| AC8 — checks and credential-free evidence | **fail** | Normal suites/log scans pass; fresh R1 reproduction shows an unhandled error-log channel |
| AC9 — focused checked commits | pass | Scoped commit history and command records; earlier documentation-whitespace failure was corrected explicitly |
| AC10 — honest PR A versus PR B/C claims | pass | Test/report labels distinguish fixtures from real runtime; no successful profile login/signup/MFA claimed |

## Assessment of Test evidence

The recorded 346 existing tests are substantiated: 94 root tests, 221 FE unit/
component tests, 8 deployment/proxy tests, 14 Auth browser fixtures, 7 demo/
disabled checks and 2 artifact tests. Logs have matching pass totals, while the
command record includes exit status and timestamps. Sequential image builds,
16 runtime smoke checks, richer route/role boundaries and TLS checks also have
actual outputs. Test's initial proxy-helper error and subsequent successful
rerun are both retained; no evidence of weakened production tests was found.

Coverage gaps explain the findings: the secret scan compared known generated
values and expected token forms, without a synthetic query marker in an upstream
error log. Cleanup covered invalid certificates, not invalid required startup
values or trust. Passing the listed checks therefore did not prove these two
failure-path guarantees.

Cheap checks rerun in Review:

| Check | Result |
| --- | --- |
| Remote main lookup and clean Git/diff scope inspection | PASS — main still `f892dff`; no implementation edits |
| `git diff --check f892dff7be904597916f3c392726dc56b7758ff1...HEAD` | PASS |
| `node infrastructure/local-auth/local-auth.mjs check` | PASS |
| `node --test test/gateway-auth-config.test.js` | PASS — 9 tests, no skips |
| Exact-template upstream-failure/sanitizer reproduction | CONFIRMED R1 — synthetic query value persists |
| In-memory actual-reader check plus effective-env Compose down | CONFIRMED R2 — invalid trust and blank JWT block recovery |
| Final project-filtered container/network and Git checks | PASS — no task runtime remains and implementation unchanged |

## Remaining risks and decision

No Critical or High defect was established. Both findings are Medium and have
small local fixes, but **AC8 is explicitly unmet** and recovery cleanup is also
incomplete. Under this repository's Review rule, the decision is **REQUEST
CHANGES**, not acceptance based on the earlier Test PASS.

Return to `$cook` for R1/R2, then rerun focused regressions and `$test`/`$review`.
Successful browser login/signup/MFA, certificate trust installation and PR B/C
remain separate. No implementation fix, push, remote PR, merge or deployment was
performed in Review. The review reproduction's disposable web container was
removed; task volumes/data and unrelated user work remain intact.
