# Plan: Step 1 PR A — isolated local Auth/Kong runtime

- Task ID: 2026-12-10-auth-local-scout
- Status: APPROVED (by user, 2026-12-10)
- Inputs: docs/reports/2026-12-10/2026-12-10-auth-local-scout.md, docs/reports/2026-12-10/2026-12-10-auth-local-brainstorm.md, docs/handoffs/2026-12-10-auth-local-scout.md, contracts/openapi/auth-account.v1.yaml, GitHub main f892dff7be904597916f3c392726dc56b7758ff1.
- Baseline: remote main f892dff7be904597916f3c392726dc56b7758ff1. Local checkout is stale and dirty; Cook must use a separate clean worktree.

## 1. Objective and background

Create PR A's isolated local runtime for the current Auth FE integration. Run only MongoDB replica set, Auth, Kong and the existing FE image from verified GitHub main. Kong exposes the exact Auth paths and methods over HTTPS. Registration stays closed by default. Runtime secrets and TLS material stay under an ignored, task-owned directory.

PR A establishes the runtime boundary. Password login, session restore, signup and MFA browser journeys remain PR B/C work.

## 2. Scope and non-goals

In scope:

- New task-owned profile under infrastructure/local-auth.
- Mongo replica-set bootstrap and least-privilege Auth database user.
- Auth container with current JWT, MFA, Origin, App URL and trusted-proxy configuration.
- Kong Auth-only routes with exact HTTPS paths, no retries and bounded timeouts.
- Existing FE image with real Auth enabled, served behind a local HTTPS edge and proxying only to Kong.
- Generated local CA/certificates, credentials, redacted evidence and project-scoped cleanup.
- Anonymous, route-boundary and registration-gate smoke.
- Operator README and static/preflight checks.

Out of scope:

- Auth source, OpenAPI contract, production Kong config, OPA policy, FE application source or backend business rules.
- Production registration, real-data migration, deploy, push, merge or PR creation.
- Tenant/course, Chat/Retrieval, Document, S3, Redis, worker or RAG runtime.
- Successful password login, MFA completion or live signup account creation in PR A.
- Global Docker prune, down-v, network deletion or cleanup of another Compose project.

## 3. Current-state findings

- GitHub main contains the FE Auth foundation and current exact Kong Auth routes.
- apps/web/Dockerfile supports real Auth build configuration and the Nginx template supports a configurable verified upstream.
- Current production Kong uses auth-service at port 8080, exact regex routes, HTTPS only, retries 0, 3000 ms connect and 10000 ms read/write timeouts.
- Auth startup requires a Mongo replica set, JWT/service values, allowed Origin/App URL and valid MFA encryption configuration.
- The old local overlay is in a dirty worktree and uses a broad Auth route plus the service name auth; it must not be copied unchanged.
- Existing user files and worktrees must remain untouched.
- Current Docker has stopped local containers but no active Auth/Kong runtime.

## 4. Proposed design

Create an Auth-only Compose profile with mongo, mongo-init, auth-service, kong and web. Use separate internal database and edge networks. Use a unique project name and runtime directory under ignored test-data.

The local Auth container runs production mode to exercise Secure cookie behavior. ALLOWED_ORIGINS and APP_URL point to the local HTTPS FE origin. Auth trusts only the configured Kong peer IP as a /32. AUTH_REGISTRATION_ENABLED is false in generated defaults.

The Kong config contains only:

- POST and OPTIONS for register, login, login/2fa and logout.
- GET, HEAD and OPTIONS for me and csrf.

The web image is built from the existing main Dockerfile with real Auth enabled and an empty public API origin. Nginx sends /api to Kong over verified HTTPS, preserves Host, Origin, cookies and CSRF, and disables upstream retries.

Build policy: build each image one at a time. The orchestration command must use Compose parallelism 1 or invoke one service build per command in dependency order: auth-service, kong, web. Mongo and init use pinned images and do not build. Never use an all-service parallel build or up with build. If a service build fails, stop before building the next service and preserve sanitized logs.

Commit checkpoints for PR A:

1. local profile skeleton, boundaries and README.
2. credentials/TLS initialization and Mongo bootstrap.
3. Auth container and exact Kong routes.
4. FE image and verified HTTPS proxy.
5. anonymous/gate smoke and lifecycle cleanup.

Each checkpoint must have a scoped file list, a check, no secrets and no generated artifacts.

## 5. Files and components affected

| Path | Change | Task |
| --- | --- | --- |
| infrastructure/local-auth/compose.yaml | Add isolated Mongo/Auth/Kong/FE profile | T1-T4 |
| infrastructure/local-auth/kong.yml | Add exact Auth-only HTTPS routes | T3 |
| infrastructure/local-auth/mongo-init.js | Bootstrap replica set and Auth DB user | T2 |
| infrastructure/local-auth/web/default.conf.template | Add local HTTPS FE proxy template | T4 |
| infrastructure/local-auth/local-auth.mjs | Add init, check, sequential build, up, status, smoke and down | T1-T5 |
| infrastructure/local-auth/smoke.mjs | Add CA-verified anonymous/gate/route smoke | T5 |
| infrastructure/local-auth/diagnostics.mjs | Keep only fixed HTTP counters in runtime evidence (R1) | T5 / AC8 |
| infrastructure/local-auth/test/*.test.mjs, test/helpers.mjs | Retain R1/R2 and gateway rejection regressions | T5 / AC2, AC8 |
| infrastructure/local-auth/README.md | Document commands, security and evidence boundary | T1-T5 |
| docs/handoffs/2026-12-10-auth-local-scout.md | Append Plan status and later stage log | Plan close |

Existing apps/web, infrastructure/gateway, infrastructure/node and services/auth-service files are read-only inputs for PR A unless a later Plan revision explicitly approves a change.

No parallel agent ownership is planned. Tasks share the profile files and are sequential.

## 6. Ordered implementation tasks

| ID | Task | Files | Verify with | Expected | Depends on |
| --- | --- | --- | --- | --- | --- |
| T0 | Create a separate clean worktree from verified remote main and record the SHA | Git metadata only | git ls-remote origin refs/heads/main; git status --porcelain=v1 -uall; git rev-parse HEAD | Clean worktree at f892dff7be904597916f3c392726dc56b7758ff1; existing worktrees unchanged | None |
| T1 | Add profile skeleton, project naming, runtime path policy, Compose networks and README | infrastructure/local-auth/compose.yaml, local-auth.mjs, README.md | node --check infrastructure/local-auth/local-auth.mjs; docker compose config --quiet after generated env; git diff --check | Profile documented; no secret/generated file tracked | T0 |
| T2 | Implement generated credentials/TLS and Mongo replica bootstrap | local-auth.mjs, mongo-init.js, compose.yaml | node --check; local-auth init; local-auth check; docker compose config --quiet | Unique ignored env/runtime directory; SAN certs; valid replica-set config; least-privilege Auth role; no values printed | T1 |
| T3 | Add production Auth container and exact Kong routes | compose.yaml, kong.yml | docker compose config --quiet; Kong config parse; route/method static assertions | Auth waits for Mongo init/health; routes are exact, HTTPS-only, retries 0, bounded; admin/internal routes absent | T2 |
| T4 | Build FE and Kong images sequentially, then configure verified HTTPS proxy | compose.yaml, web/default.conf.template | local-auth build auth-service; local-auth build kong; local-auth build web; docker image inspect; template inspection | Each build completes before next begins; failure stops sequence; FE has real Auth enabled; no direct Auth URL | T3 |
| T5 | Add anonymous/gate smoke and bounded lifecycle | smoke.mjs, local-auth.mjs, README.md | local-auth up; local-auth smoke; CA-verified health request; local-auth down; project-scoped docker ps | FE/Kong/Auth health works; anonymous me is 401; registration is 403 REGISTRATION_DISABLED with no cookie; forbidden routes/methods are not public; cleanup is bounded | T4 |

## 7. Dependencies and prerequisites

- Docker Engine, Docker Compose and OpenSSL with SAN support.
- Network access or locally available pinned Mongo/Kong/Nginx images.
- Verified main checkout containing current FE, Auth, Node Dockerfile and Kong Dockerfile.
- Browser/Node trust of the generated local CA; no TLS verification bypass.
- No live account or MFA factor is required for PR A. PR B needs an isolated issued account. PR C needs a fresh factor and explicit registration approval.
- No real-data migration.

## 8. Testing and verification strategy

| Acceptance criterion | Check | Level |
| --- | --- | --- |
| AC1 clean verified baseline | T0 records clean worktree at f892dff7be904597916f3c392726dc56b7758ff1 | Git/preflight |
| AC2 isolated boundaries and cleanup | Compose config, unique project, local-auth down and project-scoped inspection | Integration |
| AC3 exact Kong paths/methods/TLS/no retry | Kong config parse, static route assertions and smoke probes | Static/integration |
| AC4 Auth prerequisites fail closed | Disposable invalid-env startup checks | Integration |
| AC5 registration closed | Smoke POST returns 403 REGISTRATION_DISABLED and no Set-Cookie | Integration |
| AC6 FE uses public gateway only | Bundle/template/request-path inspection | Static/proxy |
| AC7 sequential build policy | Captured build order and stop-on-failure behavior | Integration |
| AC8 no secret leakage | Diff, README, sanitized logs and runtime path scan | Security/static |
| AC9 no unrelated runtime | Compose service/network inspection | Integration |
| AC10 focused commits | Per-commit scoped file list, diff check and later Test/Review evidence | Git/review |

PR A deliberately does not claim successful login, signup or MFA. Those checks map to PR B/C plans.

## 9. Risks and mitigations

- Stale baseline: create a separate clean worktree from verified remote main before Cook.
- Route drift: copy current route semantics and add static checks; do not mount production config accidentally.
- TLS friction: generate SAN certs and use CA-verified clients; never disable verification.
- Secure cookie mismatch: use Auth production mode, HTTPS FE origin and preserved forwarded scheme.
- Secret leakage: generate under ignored test-data, redact output and scan diffs/artifacts.
- Mongo contamination: unique project/volume names and role validation; no global cleanup.
- OOM: build one image at a time and do not start unrelated services.
- False readiness: require Auth health plus explicit anonymous/gate smoke.
- Unrelated files: use a clean worktree and stage only infrastructure/local-auth plus approved docs.
- Future coupling: PR B/C remain separate; no FE session/signup code in PR A.

## 10. Acceptance criteria

- [x] AC1 Cook starts from clean GitHub main f892dff7be904597916f3c392726dc56b7758ff1.
- [ ] AC2 Profile contains only Mongo/Auth/Kong/FE with unique runtime data and bounded cleanup. R2 fixed in Cook; focused Test/Review pending.
- [x] AC3 Kong exposes only approved Auth operations over HTTPS, retries disabled and current timeouts/trusted-proxy semantics.
- [x] AC4 Auth requires replica set, JWT/service values, Origin/App URL and valid MFA encryption; missing prerequisites fail.
- [x] AC5 Registration defaults closed and smoke proves REGISTRATION_DISABLED without cookie.
- [x] AC6 FE is built with real Auth enabled and uses same-origin /api to Kong; no direct Auth URL or secret bundled.
- [x] AC7 Local HTTPS edge and Kong upstream are CA-verified and preserve cookie/Origin/CSRF.
- [ ] AC8 Static/config/anonymous smoke passes and evidence has no secrets, cookies, JWTs or keys. R1 fixed in Cook; focused Test/Review pending.
- [x] AC9 Each PR A checkpoint is a focused commit with its named check before the next checkpoint.
- [x] AC10 Reports distinguish PR A PASS from PR B/C blocked live journeys; no login/MFA/signup success is claimed here.

## 11. Rollback or recovery

- Stop only the task project with local-auth down; retain volumes by default.
- Destroy only the exact task-owned project/volumes after explicit approval; never prune globally.
- Revert PR A commits in reverse order and rerun static checks.
- If main/Auth routes change, stop Cook and rerun Scout.
- If TLS trust fails, report the CA step; never bypass verification.
- Do not touch old FE Auth worktree, its env, stopped containers or unrelated untracked files.

## 12. Completion checklist

- [x] Plan approved with date and approver.
- [x] Clean worktree created from verified remote main.
- [x] T1-T5 implemented or explicitly deferred.
- [x] PR A checks recorded by test.
- [x] No secrets/generated/unrelated files staged.
- [x] Review decision recorded — REQUEST CHANGES; fixes await focused Test and re-review.
- [x] Handoff updated with Cook/Test/Review and corrective Cook.
- [x] PR B/C remain separate follow-up plans.

## 13. Cook handoff — 2026-12-10

Cook completed T0-T5 on `feat/local-auth-runtime` in the separate local-auth
worktree, starting at verified `f892dff`. Five focused implementation commits
precede a documentation checkpoint. The existing frontend image is reused with
a mounted HTTPS template. A web-only host-facing bridge was necessary for Docker
to publish the loopback port; edge/database remain internal. All three image
builds ran sequentially and passed, as did the 16 anonymous/gate smoke assertions.
Task containers/networks were removed and the Mongo volume was retained.

See `docs/reports/2026-12-10/2026-12-10-auth-local-cook.md` and the Cook section in
the handoff for actual checks, failures/corrections and limitations. Formal Test
and Review, remote PR publication and PR B/C work have not started.

## 14. Test handoff — 2026-12-10

Test at `a6752580f3c31758bd3799f77d49e9eca1c48347` is **PASS for PR A**.
All criteria in section 10 map to evidence in
`docs/reports/2026-12-10/2026-12-10-auth-local-test.md`. Root and FE checks,
sequential image builds, actual anonymous/gate runtime smoke, invalid configuration,
TLS/header boundaries and project-scoped cleanup passed. Test changed task
documentation only. Review and PR B/C live journeys remain pending.

## 15. Review and corrective Cook — 2026-12-10

Review at `446e3d5` requested changes for R1 (request data in proxy error logs)
and R2 (recovery depends on valid startup settings). The user authorized corrective
Cook. Commits `779edd8`, `eb25d93` and `853a294` implement R1/R2 and the narrow S1
gateway rejection regression within T4/T5. No application, contract, dependency
or production gateway file changed.

Cook verification at `853a294`: 16 retained helper/Docker regressions and 94 root
tests pass, including the root build; typecheck and the 16 live anonymous/gate
smoke checks pass. Task containers/networks were removed and Mongo data retained.
One newly implemented inspect-template failure on healthcheck-free `mongo-init`
was fixed and included in Docker regression coverage. No image rebuild was needed.

See `docs/reports/2026-12-10/2026-12-10-auth-local-review-fixes-cook.md` for the
actual commands, limitations and next checks. AC2/AC8 remain unchecked until the
focused Test/Review stages verify these fixes; earlier PASS and REQUEST CHANGES
reports are preserved as historical results. PR B/C remain separate.
