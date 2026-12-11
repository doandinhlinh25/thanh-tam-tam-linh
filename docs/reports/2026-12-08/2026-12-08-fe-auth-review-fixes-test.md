# Test: FE Auth review fixes R1/R2

- Date: 2026-12-08, `Asia/Ho_Chi_Minh`.
- Overall: **PARTIAL** for parent feature readiness; both bounded repairs/regressions **PASS**. Real gateway/manual accessibility and repository CI scope/review gates remain separate blockers, not local FE failures.
- Authorization: user explicitly requested Cook→Test→Review in this turn. Inputs: [repair Cook](2026-12-08-fe-auth-review-fixes-cook.md), [original Review](2026-12-07-fe-signup-gateway-config-review.md), [parent plan](../../plans/2026-12-07/fe-signup-gateway-config.md) and actual staged/unstaged/untracked diff inspected from `a07f336018337969846ab66d98bd86f4b7a31be9`.
- Tested snapshot: working repair diff on `feat/frontend-auth-foundation`, FE source/config SHA256 `2ed41471ac83b5bed08c2aceee9c27ffb5c3ffa2c6e0ceb4e40c2a8d46993bb8` (80 files, sorted `git ls-files --cached --others --exclude-standard apps/web`, excluding README, `path + NUL + bytes + NUL`). Commit assigned at final publication; code snapshot is immutable through Review.
- Environment: Node24.14/npm11.9, existing locked FE dependencies/Chromium/Docker/OpenSSL from previous Test. No dependency installation or package/lockfile/script/backend/gateway/workflow change. Fresh FE image `thanh-fe-auth-config:review-fixes-20261208`, manifest list `sha256:e6e85f9d0e98f2241583b0f1f332e6fd899508997cb076763fd8268c88b1344b`.

## Executed checks

Commands from the PR worktree root; logs/JSON metadata under ignored `.test-data/fe-auth-review-fixes-20261208/`.

| Command | Exit / outcome | Log / duration |
| --- | --- | --- |
| `npm run typecheck --prefix apps/web` | 0 / PASS | `test-typecheck.log`,3.14s |
| `npm run build --prefix apps/web` | 0 / PASS,106 modules | `test-build.log`,3.67s |
| `npm test --prefix apps/web -- --run` | 0 / PASS,**221 tests /14 files** | `test-vitest.log`,9.68s |
| `npm run test:e2e --prefix apps/web -- --workers=1 --output=../../.test-data/fe-auth-review-fixes-20261208/browser-demo` | 0 / PASS,**7 Chromium tests** | `test-browser-demo.log`,18.28s |
| `npm run test:e2e --prefix apps/web -- --config=playwright.auth.config.ts --workers=1 --output=../../.test-data/fe-auth-review-fixes-20261208/browser-auth` | 0 / PASS,**14 Chromium tests** | `test-browser-auth.log`,12.38s |
| `node --test apps/web/test/live-auth-artifacts.test.mjs` | 0 / PASS,**2 tests, no skip** | `test-artifacts.log`,11.31s |
| `docker build --build-arg VITE_REAL_AUTH_ENABLED=true --build-arg VITE_PUBLIC_API_BASE_URL= -t thanh-fe-auth-config:review-fixes-20261208 apps/web` | 0 / PASS | `test-image.log`,8.76s |
| `FE_GATEWAY_IMAGE=thanh-fe-auth-config:review-fixes-20261208 node --test apps/web/test/gateway-deployment.test.mjs` | 0 / PASS,**8 tests, no skip** | `test-proxy.log`,6.23s |
| `node --check apps/web/test/live-auth-artifacts.test.mjs` | 0 / PASS | Tool output |
| `git diff --check` | 0 / PASS | Tool output; repeated before publication |
| `npm run test:e2e --prefix apps/web -- --config=playwright.live.config.ts --list`, live inputs removed | Expected1 / **BLOCKED**, missing-input preflight before network | `test-live-preflight.log` |

Supplemental TypeScript for server/browser test configs ran in existing cached image `thanh-local-auth:dev`, readonly bind mounts of current FE at `/work` and existing FE deps at `/work/node_modules`, `--network none --workdir /work --entrypoint node`. Compiler command: `/work/node_modules/typescript/bin/tsc --noEmit --skipLibCheck --strict --target ES2022 --module ESNext --moduleResolution Bundler --allowImportingTsExtensions --lib ES2022,DOM --typeRoots /app/node_modules/@types --types node playwright.live.config.ts e2e/auth.live.spec.ts e2e/auth.fixture.spec.ts`. Exit0/PASS (`test-config-types.log`/`.json` contains full docker arguments). Existing cached Node declarations are supplemental, not a claim that FE-only dependencies supply them. App tsconfig/scripts and actual configs also ran independently.

Two Docker warnings on the public `VITE_REAL_AUTH_ENABLED` boolean use the secret-name heuristic; no secret build args. Existing NO_COLOR/FORCE_COLOR warnings appear in browser output. No assertion/test was skipped or weakened to hide these warnings.

## Acceptance mapping

| Criterion | Status | Evidence |
| --- | --- | --- |
| Repair R1: no automatic credential-bearing diagnostic snapshot | **pass** | Actual live Playwright runner/spec invoked against synthetic upstream, config sets snapshot suppression before workers, trace/video/screenshot remain off. Both expectation failure and test timeout exercise exactly1 factor POST. Every artifact plus Vite/runner stdout/stderr scanned for random synthetic password/recovery/email/cookie; no match. Binary captures/page snapshots rejected. No real credential/account used. |
| Repair R2: draft survives background session recheck | **pass** | Page tests assert identical input DOM node across checking→anonymous, values retained including form-local password/confirmation, form/inputs disabled and forced submit sends0POST while checking. No heading refocus. Pending/rejected registration survives read502/retry→401 without replay. Confirmed authenticated return removes form; navigating to login clears password. Browser390 covers tab rechecks, pending/rejected POST,1POST total and authenticated redirect. |
| AC1 registration DTO/strict201/no-session handoff | **pass** | Existing API/page/browser regressions remain; no adapter or contract changes. |
| AC2 validation/normalization/legacy login | **pass** | Existing UTF-8/name/email/confirmation and old login tests included in221PASS. |
| AC3 errors/concurrency | **pass** | Existing400/403/409/429/uncertain/no-replay and new checking/error submit guards/pending recheck tests PASS. |
| AC4 routes/session boundaries | **pass** | Disabled real Auth, separate signup→login, account restore/logout, MFA, demo isolation, new authenticated revalidation redirect PASS. |
| AC5 public-origin config | **pass** | Existing matrix/credentialed transport tests and proxy probes PASS; configuration semantics unchanged. |
| AC6 dev/container config | **pass for synthetic local topology** | Fresh image and8 Vite/Nginx HTTP/trusted/untrustedTLS/path/header probes PASS. C1 Host topology remains unverified for real gateway; no Host/Origin/TLS enforcement changed. |
| AC7 regressions | **pass** |221 unit/component +21 Chromium +2 artifact +8 proxy tests, type/build/image PASS. |
| AC8 actual gateway | **blocked** | No explicit real target/isolated accounts/factors; live preflight correctly refuses execution. Synthetic artifact checks are not real backend/session revocation/CSRF proof. |
| AC9a interaction/automated layout | **pass for exercised checks** | Existing keyboard/error-focus/mobile/wide/CSS zoom plus new no-refocus/revalidation browser regression PASS. |
| AC9b actual screen reader/native zoom | **blocked** | No manual assistive/native zoom session available; not inferred from headless checks. |
| AC10 scope/docs/secrets/publication | **pass locally; remote gates outstanding** | Bounded FE/test/docs paths only, no manifests/BE/contracts/infrastructure/workflows changes. README/handoff updated. Publication read-back occurs after Review and records final doc head outside this snapshot. |

## Baseline and failures

No required local check failed in formal Test. Initial Cook test-authoring failures and corrections are preserved in [Cook report](2026-12-08-fe-auth-review-fixes-cook.md), not relabeled PASS. Regression sensitivity was verified in an owned detached worktree at pre-fix `a07f336`, overlaying only the new regression files:2 new signup tests failed on missing inputs, and artifact regression failed on a boolean credential-sentinel match. These confirm both defects existed before the repair and that tests would fail if the fixes were removed. Scratch resources removed; original WIP preserved.

Repository CI failure is unchanged and pre-existing: Auth/Actor path whitelist rejects `apps/web/.dockerignore` before npm/build/tests. Previous Test independently ran exact gate on baseline and head with identical exit1; this follow-up changes no workflow/allowlist. Current/final PR check is read back at publication, not claimed green because local checks passed. Human/repository approving review remains required.

## Limits and next stage

Bounded repairs are verified. Live gateway/TLS/CORS/cookie/Origin/CSRF/MFA/revocation and versioned `/csrf` handoff remain blocked. C1 upstream HTTP Host routing requires gateway-owner confirmation, no policy invented. Actual screen reader/native zoom and Firefox/WebKit remain unverified. There is no lint/formatter command in FE manifest, so no lint/format PASS; root Node/backend/OPA tests do not verify this FE-only repair and were not run.

User already authorized automatic Review; proceed to **read-only `$review`** on this exact source snapshot, keeping parent overall PARTIAL readiness explicit. No deployment/merge/auto-merge.
