# Cook: FE signup and gateway configuration

- Date: 2026-12-07, `Asia/Ho_Chi_Minh`.
- Plan: [fe-signup-gateway-config](../../plans/2026-12-07/fe-signup-gateway-config.md), explicitly approved by user `$cook` before implementation.
- Branch/worktree: `feat/frontend-auth-foundation`, `thanh-tam-tam-linh-fe-auth-pr`.
- Cook baseline: `e399afd5830ea7f6268a082f4c3fb903afa07ffd`; source foundation `204d99c`; verified remote main `7792d1eea5e583e4ff5d31eb41b9f1e72d8fca03`.
- Stage result: **DONE for FE implementation/preparation; live/manual evidence BLOCKED.** Formal Test/Review for this diff remain next stages. No production-readiness approval or merge is implied.
- Existing [Draft PR #33](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/33) is the publication target under the user's prior push/PR authorization. Publication SHA/read-back belongs in the [handoff](../../handoffs/2026-12-07-fe-signup-gateway-config.md).

## Implementation mapped to the approved tasks

| Task | Result and files | Verification |
| --- | --- | --- |
| T1 | `authApi.types.ts` and `authApi.ts`: separate registration DTO/decoder, exact four-field POST, ordinary account only, strict success201; typed mocks/fixtures updated | 37 focused Auth API tests, included in final full suite |
| T2 | New `RegistrationForm.tsx` and tests: name/email normalization, raw password UTF-16/UTF-8 caps, confirmation, labels/errors/focus, pending lock, Retry-After and uncertain-result guard | 16 focused form tests; browser signup journey at 390/1440px |
| T3 | New `SignupPage.tsx` and focused tests; login email/notice; real `/signup` route/provider family; authenticated/disabled/MFA guards; no auto-login/demo role | 29 page tests; default-disabled and Auth Chromium regressions |
| T4 | New pure `gatewayConfig.ts` and tests; transport uses normalized HTTP(S) origin, empty/whitespace fallback, invalid input fails before fetch | 54 shared API/config tests including credentials and redirect boundary |
| T5 | `vite.config.ts` and `.env.example`: server-only `/api` proxy, paired dev HTTPS inputs, upstream CA verification, no Origin/cookie rewrite | Actual Vite startup/proxy/TLS/negative-config probes |
| T6 | Docker public build args, Nginx template and sourced `.envsh` validation; runtime origin/TLS name/CA; allowlisted envsubst; private env/certificate files excluded | FE image build; actual `nginx -t/-T`; HTTP/HTTPS proxy and untrusted-certificate negative probes |
| T7 | Updated default/Auth Playwright configs and specs, fixtures and unit tests; no dependency changes | 217 Vitest, 7 demo Chromium, 13 Auth Chromium PASS |
| T8 | New explicit live Playwright config/spec: no interception, safe diagnostics, no automatic retry, issued account/revocation probes, separately opt-in signup | Missing-input preflight BLOCKED; collection-only check lists 2 specs; real live, native zoom and screen-reader checks BLOCKED |
| T9 | README, API map, approved plan and handoff/report updated with actual boundaries, commands, build/runtime settings and owner dependencies | Changed-path/dependency/whitespace/artifact checks; source inspection; final publication read-back in handoff |

Registration success returns to a separate login with normalized email/notice only; passwords remain in the form and disappear on unmount. A `201` response is not a session, email verification or tenant/course permission. Rate limiting waits for explicit retry; a lost/proxy/malformed result is uncertain and never automatically replays registration or guesses its outcome using `/me`. Existing password/MFA/login/logout and demo flows stay covered.

Browser settings remain build-time `VITE_*` values, default Auth false. Same-origin mode can change only the dev/container gateway upstream without a JavaScript rebuild; a public URL/flag change needs restart/rebuild. Both proxy implementations preserve contract paths, browser Origin, Cookie/Set-Cookie and CSRF. Verified HTTPS and failing untrusted certificates were exercised against disposable synthetic upstreams, not a real Kong/Auth deployment. Nginx's internal HTTP port still requires the agreed public HTTPS edge when Secure cookies are used.

## Evidence and exact commands

Implementation validation ran on Node `v24.14.0`, npm `11.9.0`; the FE Docker build used the existing Node22/Nginx1.28 Alpine bases and locked dependencies. No new package/dependency/lockfile was introduced.

| Command, from worktree root | Outcome | Ignored local log under `.test-data/fe-signup-gateway-config/` |
| --- | --- | --- |
| `npm run typecheck --prefix apps/web` | PASS, exit0 | `final-typecheck.log` |
| `npm run build --prefix apps/web` | PASS, exit0; production bundle generated | `final-build.log` |
| `npm test --prefix apps/web -- --run` | PASS, 14 files / 217 tests | `final-vitest.log` |
| `npm run test:e2e --prefix apps/web -- --workers=1` | PASS, 7 Chromium tests | `t7-demo-browser.log` |
| `npm run test:e2e --prefix apps/web -- --config=playwright.auth.config.ts --workers=1` | PASS, 13 Chromium fixture tests | `t7-auth-browser.log` |
| `docker build --build-arg VITE_REAL_AUTH_ENABLED=true --build-arg VITE_PUBLIC_API_BASE_URL= -t thanh-fe-auth-config:cook-20261207 apps/web` | PASS, exit0 | `final-image-build.log` |
| `FE_GATEWAY_IMAGE=thanh-fe-auth-config:cook-20261207 node --test apps/web/test/gateway-deployment.test.mjs` | PASS, 8 tests, zero skipped | `final-deployment.log` |
| `/bin/sh -n apps/web/docker-entrypoint.d/15-gateway-config.envsh` | PASS, exit0 | Tool result |
| `node --check apps/web/test/gateway-deployment.test.mjs` | PASS, exit0 | Tool result |
| `npm run test:e2e --prefix apps/web -- --config=playwright.live.config.ts --list` without live inputs | Expected exit1, **BLOCKED**, before any network/account write | `t8-live-preflight.log` |
| Same `--list` with synthetic collection-only env | Exit0, 2 specs collected; **not live execution/PASS** | `t8-live-collection.log` |
| `git diff --check` | PASS before publication | Tool result; staged check repeated before commit |

Final FE source/config fingerprint (79 existing/new files under `apps/web`, sorted `git ls-files --cached --others --exclude-standard`, omitted deleted paths and README, SHA256 over `path + NUL + bytes + NUL`): `39c1aca6649129b542b31a0770ba97a436729fc25fd3458471befe129b89879d`.

Final local image manifest list: `sha256:9fe71adac5ca29e373d99c26e98648053dbef0da37ed312dd398ead25972f369`. Disposable probes remove only their owned containers/processes/temp certificates. No backend stack, persistent volume or existing worktree was reset/cleaned.

The Chromium signup captures at 390px and1440px were visually inspected: labels/helper/inputs/actions fit, without clipping or horizontal overflow. Captures are ignored local artifacts under `.test-data/fe-auth-session/browser-fixtures/`, using synthetic inputs only. Existing styles sufficed; no stylesheet redesign was needed. Keyboard/error focus, long messages and fixture text zoom have automated coverage. Native browser zoom and an actual screen reader were not exercised and remain **BLOCKED**.

## Corrected issues, deviations and check limitations

- Initial app typecheck found unsupported Testing Library `{ exact: true }` on a `getByRole` test query; removed that test-only option, then the final standard typecheck/build passed. Tests were not weakened or skipped.
- Vite's explicit `.ts` helper import removes the native-loader warning encountered during config loading; runtime probes were rerun after the correction.
- Plan named `15-gateway-config.sh`; implementation uses **`.envsh`** because the official Nginx entrypoint sources it before `20-envsubst-on-templates.sh`. Normalized exports must reach the template process. Actual container tests verify that path, rather than assuming child-process exports propagate.
- Added `SignupPage.test.tsx` separately instead of crowding `AuthPages.test.tsx`; the behavior/scope is unchanged. No CSS adjustment or `vite-env.d.ts` addition was needed because new `DEV_*` inputs are server-only, not browser settings.
- A supplemental standalone typecheck for Vite/live config initially failed **TS2688** because the FE-only dependency tree has no `@types/node`. A first cached-image probe also had an incorrect dependency bind mount (`MODULE_NOT_FOUND`); correcting only that harness mount produced exit0 using the unchanged FE TypeScript/dependencies and Node declarations already present in cached `thanh-local-auth:dev`, with readonly binds and `--network none`. Exact compiler arguments were `--noEmit --skipLibCheck --strict --target ES2022 --module ESNext --moduleResolution Bundler --allowImportingTsExtensions --lib ES2022,DOM --typeRoots /app/node_modules/@types --types node vite.config.ts playwright.live.config.ts e2e/auth.live.spec.ts`. Log: `t8-config-types-cached-node-corrected.log`. This supplemental environment-assisted check does not claim a clean FE-only install includes Node declarations. Supported app scripts and real config probes passed independently; no package was added merely to repair the extra check.
- Docker emitted two `SecretsUsedInArgOrEnv` name-heuristic warnings on the existing public boolean `VITE_REAL_AUTH_ENABLED`. The value is not a secret; no credential was passed as a build arg. Warnings were recorded rather than hidden.
- Changed-file credential scan found only intentional invalid credentialed-URL fixtures for rejection tests; these need manual classification, not silent blanket exclusion. No real credentials/private-key blocks or forbidden environment/build/dependency artifacts were identified. This is a scoped scan, not a full security certification.

## Remaining dependencies and next stage

- **Live Auth/signup: BLOCKED.** Owner must hand off the public FE/API origins, approved TLS/CORS/Origin/cookie/CSRF topology, versioned `/csrf` operation, correct Mongo/MFA startup and isolated accounts/fresh factors outside Git. Registration must also be enabled on an explicitly isolated target; no account was created in Cook. The new suite makes signup separately opt-in and does not auto-delete accounts.
- **Manual accessibility: BLOCKED** for native zoom and actual screen reader. Fixture viewport/CSS text zoom is not equivalent evidence.
- **Repository gates unresolved:** source commit `e9eaae5cba9760ccaa5bf0cce928d53b0dff9b3d` was pushed and PR33 title/body updated. Read-back confirmed OPEN/Draft/MERGEABLE, `REVIEW_REQUIRED`, autoMergeRequest null and matching head. Source-head Auth check run47867791133/job146798720458 failed at `Enforce Auth and Actor dependency scope`; npm install/build/typecheck/regression steps were skipped. The earlier run47853765700/job146749096130 had the exact `Outside dependency scope: apps/web/.dockerignore` message. No Auth workflow, branch rule or review requirement was changed. Local FE PASS cannot stand in for CI PASS; final documentation-only head is verified separately after this record is committed.
- No backend, gateway, OpenAPI, tenant/course integration, dependencies or root scripts were changed. Original root/old Auth worktree WIP remains intact.
- Next requested workflow stage: **`$test`** against this implementation and its ACs; formal independent Review follows when authorized. Keep PR33 Draft; no merge or auto-merge.
