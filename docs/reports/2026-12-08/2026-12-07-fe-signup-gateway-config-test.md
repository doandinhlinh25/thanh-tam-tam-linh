# Test: FE signup and gateway configuration

- Date: 2026-12-08, `Asia/Ho_Chi_Minh`.
- Overall result: **PARTIAL**. All executed FE build/type/unit/browser/proxy checks pass. Live gateway integration and actual screen-reader/native-zoom coverage are blocked. The existing repository CI scope gate still fails; this report does not approve merging or production activation.
- Tested commit: `d72c08a135791ebe853a10514791a76d8b26ab09`, branch `feat/frontend-auth-foundation`, worktree `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-fe-auth-pr`.
- Implementation diff: `e399afd5830ea7f6268a082f4c3fb903afa07ffd..d72c08a135791ebe853a10514791a76d8b26ab09` (35 files, FE and docs only). The parent source foundation is `204d99c`; main is `7792d1eea5e583e4ff5d31eb41b9f1e72d8fca03`, verified against GitHub on this date.
- Inputs: [approved plan](../../plans/2026-12-07/fe-signup-gateway-config.md), [Cook handoff](../../handoffs/2026-12-07-fe-signup-gateway-config.md), actual committed diff/source/tests, registration OpenAPI/request/response and working `/csrf` handler. Historical frontend-discovery/skill claims that `apps/web` is empty were checked against the present tree and not treated as current facts.
- Stage scope: Test only. No app/config/dependency/backend/workflow changes, deployment or formal Review performed. A temporary ignored production-browser probe supplemented the existing tests; no tracked test expectations or safeguards were changed.

## Snapshot and environment

Initial `git status --short`, `git diff`, `git diff --cached` and untracked-file inventory were empty. Actual committed API/routes/forms/config/test changes were inspected, not inferred from the Cook report. FE source/config fingerprint matched Cook: `39c1aca6649129b542b31a0770ba97a436729fc25fd3458471befe129b89879d` (79 files under `apps/web`, excluding README; sorted path + NUL + bytes + NUL). The report/handoff/plan edits in this stage do not change that tested snapshot.

Linux; Node `v24.14.0`; npm `11.9.0`; TypeScript `5.9.3`; Vite `8.3.0`; Vitest `5.0.5`; Playwright `1.64.1`; headless Chromium `156.0.8078.4`; Docker client/server `29.8.1`; OpenSSL `3.0.2`. Existing local FE dependencies were reused; every direct dependency's installed version matched `apps/web/package-lock.json`. No npm install/dependency change occurred. The FE Docker image was rebuilt through its Dockerfile with the existing locked dependency layer/cache, not with a new dependency resolution.

Ignored evidence root: `.test-data/fe-signup-gateway-config-test-20261208/`. Browser outputs use this new directory so earlier Cook captures/logs are preserved. Owned disposable containers/processes/certificates and the scratch baseline worktree were cleaned up; user worktrees, services and volumes were preserved. No real credentials, factors, tokens or live target were supplied or read from local secret files.

## Commands and results

All commands below ran from the tested worktree root unless stated otherwise. Root npm scripts cover Node workspaces; they were not substituted for FE verification.

| Exact command | Exit / result | Evidence under the ignored root |
| --- | --- | --- |
| `npm run typecheck --prefix apps/web` | 0 / **PASS** | `typecheck.log`, 2.59s |
| `npm run build --prefix apps/web` | 0 / **PASS**, 106 modules, production assets generated | `build.log`, 2.91s |
| `npm test --prefix apps/web -- --run` | 0 / **PASS**, 14 files, **217 tests** | `vitest.log`, 8.76s |
| `npm run test:e2e --prefix apps/web -- --workers=1 --output=../../.test-data/fe-signup-gateway-config-test-20261208/browser-demo` | 0 / **PASS**, **7 Chromium tests**, no retries | `browser-demo.log`, 17.12s |
| `npm run test:e2e --prefix apps/web -- --config=playwright.auth.config.ts --workers=1 --output=../../.test-data/fe-signup-gateway-config-test-20261208/browser-auth` | 0 / **PASS**, **13 Chromium fixture tests**, no retries | `browser-auth.log`, 13.84s |
| `docker build --build-arg VITE_REAL_AUTH_ENABLED=true --build-arg VITE_PUBLIC_API_BASE_URL= -t thanh-fe-auth-config:test-20261208 apps/web` | 0 / **PASS** | `image-build.log`, 1.81s; cache reused |
| `FE_GATEWAY_IMAGE=thanh-fe-auth-config:test-20261208 node --test apps/web/test/gateway-deployment.test.mjs` | 0 / **PASS**, **8 tests, zero skipped** | `deployment.log`, 6.52s |
| `node .test-data/fe-signup-gateway-config-test-20261208/production-browser.mjs` | 0 / **PASS**, supplemental production-bundle browser journey | `production-browser.log`, `production-browser.json`; script retained locally |
| `/bin/sh -n apps/web/docker-entrypoint.d/15-gateway-config.envsh` | 0 / **PASS** | `scope-snapshot.json` |
| `node --check apps/web/test/gateway-deployment.test.mjs` | 0 / **PASS** | `scope-snapshot.json` |
| `git diff --check e399afd..HEAD` | 0 / **PASS** | `scope-snapshot.json` |
| `npm run test:e2e --prefix apps/web -- --config=playwright.live.config.ts --list` with all `FE_E2E_*` inputs absent | Expected 1 / **BLOCKED**, explicit missing-input message before network execution | `live-preflight.log` |
| Same live `--list`, synthetic `FE_E2E_BASE_URL=https://frontend.example.test`, `FE_E2E_EMAIL=isolated@example.test`, `FE_E2E_PASSWORD=synthetic-collection-only` | 0 / collection **PASS**, 2 specs; **not live execution/PASS** | `live-collection.log` |
| Workflow's exact scope-check script, `bash --noprofile --norc -eo pipefail -c <script>`, at tested HEAD and detached baseline `e399afd` | 1 / **FAIL at both refs**, pre-existing CI blocker | `ci-scope.sh`, `ci-scope-head.log`, `ci-scope-base.log`, `ci-scope-baseline.json` |

The image manifest list is `sha256:589a74a941524c629212068c1f9247c1a607d3110860af2ffe5d0ab2adc8f8b3`. Docker emitted two name-heuristic `SecretsUsedInArgOrEnv` warnings for the public boolean `VITE_REAL_AUTH_ENABLED`; no secret build argument was supplied or warning suppressed. Chromium test output also contains the existing NO_COLOR/FORCE_COLOR warning; all assertions completed successfully.

Supplemental static verification of server/live TypeScript used existing Node declarations in a cached backend development image, with read-only mounts and no network:

```sh
docker run --rm --network none \
  --mount type=bind,src=/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-fe-auth-pr/apps/web,dst=/work,readonly \
  --mount type=bind,src=/home/thanh/Documents/1.Projects/thanh-tam-tam-linh/apps/web/node_modules,dst=/work/node_modules,readonly \
  --workdir /work --entrypoint node thanh-local-auth:dev \
  /work/node_modules/typescript/bin/tsc --noEmit --skipLibCheck --strict \
  --target ES2022 --module ESNext --moduleResolution Bundler \
  --allowImportingTsExtensions --lib ES2022,DOM \
  --typeRoots /app/node_modules/@types --types node \
  vite.config.ts playwright.live.config.ts e2e/auth.live.spec.ts
```

Exit0 / **PASS** (`config-typecheck.log`/`.json`). This is environment-assisted supplemental evidence: the standard FE tsconfig includes `src` only and FE-only dependencies do not supply `@types/node`. It is not a claim that the FE-only install has a separate server-config typecheck script. Actual Vite/Playwright configuration execution and container startup were also exercised.

## Acceptance criteria

Each plan criterion is mapped below. AC9 is split so each row has a supported pass/blocked status; its combined coverage remains partial.

| Criterion | Status | Observable evidence and limits |
| --- | --- | --- |
| AC1 registration request/success | **pass** | `authApi.test.ts`: exact four-field POST, credentials/redirect boundary, ordinary-account allowlist, strict 201/status/shape/id/enums, failure metadata and no automatic retry. Signup page and browser journey verify no login POST/session on registration success; only email/notice cross to login. |
| AC2 validation/normalization | **pass** | `RegistrationForm.test.tsx`: trimmed name/lowercase email, unchanged raw password/confirmation, 11/12 and ASCII72/73/multibyte/emoji byte boundaries, first invalid focus and confirm mismatch. Source matches working registration request rules (UTF-16 length plus UTF-8 cap); old-account login minimum is unchanged and short-password login regressions pass. |
| AC3 error/concurrency | **pass** | Form/page/API tests exercise 400/413, registration-disabled403 vs generic Origin403, unavailable-email409, valid/missing Retry-After, network/proxy/malformed/different-email uncertainty, explicit recovery, delayed response after leaving signup. Browser cases verify error focus/cooldown/no replay. Production probe holds a response pending and submits twice (including Enter): exactly one registration POST. |
| AC4 route/session outcome | **pass** | Default-disabled real signup sends no Auth request and does not show demo login as real Auth. Already-authenticated signup redirects to account. 390/1440px signup201→login→account→reload→logout journeys pass; existing password/MFA, return-from-demo and real/demo query isolation regressions pass. |
| AC5 public gateway config | **pass** | `gatewayConfig.test.ts`/transport suite cover unset/empty/whitespace fallback, valid HTTP/HTTPS/IPv6 origins, rejection of credentials/path/query/hash/invalid input and forced credentials/no redirects. No direct Auth service URL is added. |
| AC6 dev/build/container config | **pass** | Eight real Vite/Nginx local probes verify HTTP/verified-HTTPS, public `/api` path/query/method/body, Origin/Cookie/CSRF/Set-Cookie preservation, envsubst runtime variables, invalid config refusal, untrusted certificates rejected before upstream HTTP request. Image builds with both public args, signup SPA fallback and production Auth-enabled UI work. This is synthetic local upstream evidence, not a live gateway/cookie topology. |
| AC7 source regressions | **pass** | Actual manifest-defined FE typecheck/build, 217 unit/component, 7 default/demo and 13 Auth Chromium tests pass. Supplemental production-bundle journey has no runtime error, failed request, unexpected HTTP response or persistent storage entry. |
| AC8 live browser | **blocked** | No real FE/API origins, issued accounts, fresh MFA factors or registration target approval supplied. Preflight fails clearly, collection works; no live mutation/network or server revocation/Origin/CSRF enforcement result exists. Public `/csrf` versioned contract remains an owner dependency. |
| AC9a automated/visual accessibility | **pass** | Label/error associations, first-invalid/email/server-error focus, keyboard/Enter, narrow/wide and long metadata/CSS text zoom assertions pass. Fresh signup captures at390/1440 and uncertain-recovery390 inspected: four fields/helper/actions fit with visible focus and no clipping/horizontal overflow. Production390 journey also checks overflow. |
| AC9b actual screen reader/native zoom | **blocked** | No actual screen reader or native browser zoom session exercised. CSS zoom/viewport assertions are distinct and cannot establish these results. |
| AC10 docs/scope/publication | **pass** for bounded FE scope | Actual 35-file Cook diff is `apps/web` and task/docs only; manifests/lockfiles/backend/contracts/workflows/root scripts unchanged. Scoped credential scan matches only synthetic credentialed-URL rejection fixtures; no real key/token/artifact identified. README/API map explain real/demo split, build/runtime env, TLS/topology and live opt-in. PR33 read-back OPEN/Draft/MERGEABLE, matching tested head, autoMergeRequest null; review and CI remain external gates below. |

## Coverage and browser observations

The 13 Auth browser cases include signup at390/1440, conflict/closed/rate-limit/uncertain outcomes, password/MFA at390/1440, session restoration/logout, lost response without credential replay, real/demo isolation, long metadata/CSS zoom, session Retry-After on both login/account and logout cooldown surviving revalidation. Seven default/demo cases cover disabled Auth, demo navigation and course chat/citations/feedback/permission/dependency regressions. Mocked403/CSRF/cookie results establish UI handling only, not real server enforcement or tenant authorization.

The supplemental probe serves the production image through its real Nginx frontend, intercepts only contracted Auth responses in Chromium, uses synthetic data, and records console/network outcomes. It verifies one pending registration despite Enter plus repeated form submit, then explicit login, account reload and CSRF-bearing logout. Outcome: one register POST, one login POST, zero page errors, zero failed requests, zero unexpected HTTP responses and zero unexpected console errors. One expected anonymous `/me`401 appears as Chromium's resource-error console message and is classified explicitly, not hidden as a clean raw console. It creates no backend account.

The current suite covers ordinary vs privileged-account rejection and real/demo lifetime isolation. Real tenant/course roles, cross-tenant denial and membership routing are outside this feature; no mock role is treated as service authorization. Browser execution is Chromium only, not Firefox/WebKit coverage or a full accessibility audit. The proxy suite has a trusted-CA success and untrusted-CA failure; it does not include a separate trusted-CA/wrong-hostname negative test or a real reverse-proxy edge. These remain integration/coverage limits, not observed regressions.

## Failures, baseline and reproduction

**No introduced FE build/type/unit/browser/proxy failure was observed.** Required local FE checks returned0; no app/test source or safeguards were edited to obtain this outcome.

**Pre-existing repository CI scope failure (unresolved):** GitHub [run47868203234/job146800176964](https://github.com/doandinhlinh25/thanh-tam-tam-linh/actions/runs/47868203234/job/146800176964), checked at tested head `d72c08a`, reports FAILURE at `Enforce Auth and Actor dependency scope`. Npm ci, build/regression, typecheck and Document regression are skipped. The workflow's unchanged case allowlist excludes `apps/web/*` although the workflow runs on PRs into main.

Reproduction: extract the exact shell body from `.github/workflows/auth-features.yml` and run it with Bash `-eo pipefail` and verified `origin/main@7792d1e`. Repeat in a new detached scratch worktree at `e399afd`, before the signup/config Cook. Both return exit1, exactly `Outside dependency scope: apps/web/.dockerignore`. The baseline worktree was removed after confirming it remained clean; no stash/reset of user work occurred. This failure predates signup/config; local FE PASS does not make PR CI green. Maintainer owns FE workflow/scope configuration; this task does not weaken the whitelist or branch rules. Main still requires an approving review, which is not a reviewer change-request finding.

Two disposable harness setup attempts failed before their intended checks ran: the first CI-script extractor assumed the wrong YAML indentation and stopped at an assertion before creating a worktree; the first production probe import had one too many parent directories and exited `ERR_MODULE_NOT_FOUND` before container/browser execution. Only the ignored harness paths/extraction were corrected, then both probes completed with the recorded results. These are harness errors, not app/baseline regressions; no expectation or production implementation was changed.

## Skips, blockers and next action

- **Live: BLOCKED.** Required `FE_E2E_*` inputs are absent; no real deployment/account was used. Owner must supply the agreed public gateway/FE origins, CA/TLS/CORS/Origin/cookie/CSRF topology, `/csrf` contract, backend Mongo/MFA startup and isolated credentials/factors outside Git. Registration needs separate explicit opt-in on the approved isolated target; no automatic account cleanup is performed.
- **Manual accessibility: BLOCKED.** Actual native zoom and screen-reader behavior need a manual session. Headless/CSS evidence is not substituted.
- **Lint/formatter:** not defined in `apps/web/package.json`; no invented lint/format PASS. Whitespace check did run. Root Node/backend tests and OPA policy tests were not run because no corresponding source/policy changed and they do not verify this FE feature.
- **CI/review:** existing scope gate and approving-review requirement remain. No workflow/rule changes, merge, auto-merge or deployment.
- Next recommended stage: **`$review`**, using this PARTIAL result and keeping live/manual/CI gates visible. Formal Review was not started automatically. Filling those gaps is required before declaring live readiness or enabling shared Auth by default.
