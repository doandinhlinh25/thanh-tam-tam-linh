# Review: FE signup and gateway configuration

- Date: 2026-12-08, `Asia/Ho_Chi_Minh`.
- Decision: **REQUEST CHANGES**.
- Reviewed head: `63648e00b2eae471657aa1a368f76ac3c4668bea`, branch `feat/frontend-auth-foundation`, [Draft PR33](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/33).
- Diff: `git diff e399afd5830ea7f6268a082f4c3fb903afa07ffd...63648e00b2eae471657aa1a368f76ac3c4668bea`. The approved plan's source foundation is `204d99c`; `e399afd` only adds the plan/handoff before Cook. Main remains `7792d1eea5e583e4ff5d31eb41b9f1e72d8fca03`, verified with the remote.
- Inputs: [approved plan](../../plans/2026-12-07/fe-signup-gateway-config.md), [Test report](2026-12-07-fe-signup-gateway-config-test.md), [handoff](../../handoffs/2026-12-07-fe-signup-gateway-config.md), actual diff/source/contracts and executable evidence.
- Review performed by Codex in the same conversation as Cook/Test, not an independent human/GitHub approving reviewer. Findings come from fresh source inspection and targeted reproductions; passing reports were not taken as approval.
- Implementation remained read-only. Only this report and the handoff are changed; no fixes, dependencies, plan revisions, gateway/workflow changes or deployment are included.

## Summary

The bounded implementation follows the intended FE architecture: a separate registration DTO, four-field request projection, strict201 decoding, no registration-created FE session, explicit login handoff, separate real/demo route lifetimes, normalized public origin and server-only proxy settings. Auth stays off by default. The `.envsh` entrypoint and focused SignupPage test-file deviations are justified and within scope. Backend membership and authorization are not inferred from the UI.

Two confirmed defects prevent acceptance: the prepared live suite can persist a recovery code in Playwright's automatic error-context artifact, and signup loses all draft fields on an ordinary visible-tab session recheck. The first is High severity and violates the explicit diagnostic-secret boundary. Both were reproduced with synthetic inputs and no real account. An additional gateway Host-routing concern needs topology confirmation; it is not presented as a demonstrated failure of the actual gateway.

## Findings, ordered by severity

### R1 — High — Confirmed defect: automatic live failure artifacts can contain an MFA recovery code

- **Location:** `apps/web/playwright.live.config.ts:15`; `apps/web/e2e/auth.live.spec.ts:22` and `:58`; related plaintext factor field `apps/web/src/features/auth/components/MfaForm.tsx:28`.
- **Finding:** disabling trace/screenshot/video and replacing the thrown error does not disable Playwright1.64.1's automatic `error-context.md` page snapshot. The prepared live run can write the recovery code while an MFA POST is pending when a later expectation times out. The current safe-diagnostics claim is therefore incomplete.
- **Impact:** a real recovery code can leave its intended in-memory/form boundary and persist as a local test artifact or be included in a report/upload. A code that was never consumed by the server can still be usable. No real credential exposure was observed in this review: the reproduction used a synthetic22-character sentinel only, printed booleans, and removed the temporary artifacts afterward.
- **Evidence:** the installed Playwright runtime at `node_modules/playwright/lib/index.js:662` captures `page.ariaSnapshot({ mode: "ai" })` for failures, independently of trace/screenshot/video, and `:714` writes `error-context.md`. The unchanged live test ran against an owned production FE container and a disposable synthetic HTTP upstream: `/login` returned contracted202, `/login/2fa` accepted the one request but held its response, causing the account-restoration expectation to fail. Result: test exit1, one factor POST, sanitized error message reached, `error-context.md` existed, its page snapshot contained the exact synthetic recovery sentinel. No interception or real gateway/account was used in this probe.
- **Recommendation:** explicitly suppress automatic failure page/context snapshots in the live-run process before fixtures start, in addition to trace/video/screenshot controls and sanitized errors. For the currently installed runtime, `PLAYWRIGHT_NO_COPY_PROMPT=1` is the checked mechanism controlling this snapshot; verify it in the locked runtime rather than assuming it covers all diagnostic channels. Add a synthetic-secret failure-path check that searches every produced artifact/reporter output for password/factor/cookie sentinels, including pending MFA/test-timeout cases. Preserve actionable phase-only messages. Do not run this suite with real credentials until the boundary is verified.

Reproduction outline:

1. Serve the unchanged Auth-enabled FE image and an isolated synthetic upstream. Return401 for anonymous `/me`, contracted202 for login, and hold `/login/2fa` without returning a result.
2. Supply only synthetic `FE_E2E_BASE_URL`, email/password and a22-character recovery sentinel, leaving `PLAYWRIGHT_NO_COPY_PROMPT` unset. From `apps/web`, run `node ./node_modules/playwright/cli.js test --config=playwright.live.config.ts --grep="issued account" --reporter=line --workers=1 --timeout=20000 --output=<owned-temp-dir>`.
3. After the expected failure, scan `error-context.md` locally for the sentinel, without printing its raw contents. It is present despite the safe top-level error and disabled trace/video/screenshots.

### R2 — Medium — Confirmed defect: returning to the tab destroys the signup draft

- **Location:** `apps/web/src/features/auth/pages/SignupPage.tsx:66` and `:70`; `RegistrationForm.tsx:30`; existing revalidation trigger `AuthSessionProvider.tsx:20` and `authSession.ts:76`.
- **Finding:** an anonymous visible-tab revalidation sets the shared session phase to `checking`. Signup replaces `RegistrationForm` with the checking paragraph, unmounting its only copy of fullName/email/password/confirmation. When the anonymous read completes, a new empty form mounts. This happens without a signup submit or route change.
- **Impact:** switching to a password manager, checking an email in another tab or returning to the page forces the user to re-enter the whole registration draft. Name/email loss is unnecessary even if a deliberate policy clears sensitive fields; a recoverable session read should not silently discard the user's form work. Focus also returns to the heading. No duplicate POST or persistent-secret leak was observed in this reproduction.
- **Evidence:** production-image Chromium probe filled all four fields, held the next anonymous `/me` read, dispatched the same `visibilitychange` consumed by the actual provider, observed `Đang kiểm tra phiên…`, then completed401. Before: name/email/password present, reads1, registerPOSTs0. After: all three empty (confirmation also remounted), reads2, registerPOSTs0. Existing tests cover unmount after navigating to demo and duplicate submissions but do not cover revalidation during a draft.
- **Recommendation:** preserve the mounted form/draft during background revalidation, disabling submission while the session is unverified; or retain non-secret draft state in the page across that replacement and specify the intended sensitive-field policy. Keep authenticated-session redirects and the submit-time anonymous-session guard. Add regression coverage for draft and pending/rejected registration across visible-tab rechecks, including a401 return and an authenticated return. Do not move passwords into route/query/persistent storage to solve this.

Reproduction outline: open real `/signup` with anonymous contract fixtures, fill all fields, switch away/back (or dispatch `visibilitychange` while visible), let `/me` return401, and inspect the resulting form. The review's controlled probe held the read so the intermediate unmount was observable. This interaction is introduced by the new signup form's use of the existing session owner; the session revalidation implementation itself predates Cook.

### C1 — Medium — Concern: configurable remote upstreams may require a different HTTP Host

- **Location:** `apps/web/nginx/default.conf.template:16`; compare `apps/web/vite.config.ts:23` and `apps/web/test/gateway-deployment.test.mjs:65`.
- **Finding:** container Nginx always sends the frontend browser's `$http_host` upstream, whereas the Vite proxy uses `changeOrigin: true`. `GATEWAY_UPSTREAM` and TLS SNI/name configuration do not provide a corresponding upstream HTTP Host selection. A gateway/edge that routes by its own authority can reject the otherwise valid request. The echo fixture currently asserts Origin/Cookie/CSRF, not virtual-host routing.
- **Impact:** dev can work while a container configured to a host-routed public gateway receives404/421. Whether the actual gateway requires that Host is unknown, so this is a topology concern, not a confirmed outage/security defect in the deployed gateway. The Host-preservation behavior existed in the old fixed-local Nginx config; the new remote-upstream support makes the assumption relevant.
- **Evidence:** a disposable upstream configured to accept its own target authority returned421 through the current image; it received the FE loopback Host and X-Forwarded-Host, while Origin remained correct. No real gateway was contacted. The approved topology has not been handed off, so the synthetic behavior alone cannot select the correct production Host policy.
- **Recommendation:** confirm the gateway owner's Host-routing requirement, then either document this restriction or add the smallest explicit validated upstream Host policy/configuration and a virtual-host integration assertion. Preserve the browser Origin and X-Forwarded-Host and keep TLS verification enabled; do not rewrite Origin to hide an allowlist mismatch.

## Requirement and acceptance coverage

| Criterion | Review status | Code/evidence assessment |
| --- | --- | --- |
| AC1 exact registration/success boundary | **PASS** | Four explicit request fields, separate ordinary-account type/strict201 decoder, allowlisted response, success→login email/notice only; no registration session/role/membership inferred. |
| AC2 validation/normalization | **PASS for client boundary** | Trim name/email, lowercase email, raw password UTF-16/UTF-8 caps and confirmation match working Auth DTO; unchanged old-account login validation. Backend email validation remains authoritative; client regex is not a replacement for it. |
| AC3 errors/concurrency/recovery | **FAIL** | Explicit deterministic/uncertain/cooldown paths and duplicate-submit protection are sound in exercised cases, but R2 loses the draft during a recoverable background session recheck. |
| AC4 routes/session outcome | **PASS for exercised route boundaries** | Real signup/default-disabled/authenticated guards and real/demo query lifetimes match plan; registration does not auto-login. Revalidation-draft UX is tracked separately in R2. |
| AC5 public origin/transport | **PASS** | Empty/whitespace fallback, HTTP(S) origin validation, credentials and redirect rejection are central and tested; no new internal browser URL or client authorization claim. |
| AC6 dev/container configuration | **PASS for verified local topology; C1 unresolved** | Explicit envsubst allowlist, sourced normalization, TLS verification/no upstream mutation retry, real local proxy probes. Host-routed public gateway and external TLS edge remain topology-specific. |
| AC7 build and regression checks | **PASS for executed checks; coverage gaps identified** | Actual commands/outputs support217 unit/component,20 Chromium and8 proxy tests; they do not exercise R1/R2. Review reran59 API/config tests successfully. Passing assertions do not override the new failure-path repros. |
| AC8 live preparation and smoke | **FAIL for safe diagnostics; live BLOCKED** | Prepared suite has R1. No genuine gateway/account/MFA/revocation evidence exists; the review's synthetic error-path execution is not live smoke. |
| AC9 accessibility/interaction | **PARTIAL / manual BLOCKED** | Automated labels/errors/focus/viewport evidence exists; R2 introduces disruptive revalidation focus/draft behavior. Actual screen reader/native zoom remains unverified. |
| AC10 scope/docs/secrets/publication | **PARTIAL** | Scope/manifests/WIP/artifact Git exclusions are respected, PR stays Draft/no-auto-merge, and blockers are documented. The live safe-diagnostics claim requires R1 correction; ignored files still can contain secrets and are not a confidentiality boundary. |

## Test evidence and checks performed in Review

The Test report's local logs/exit metadata and unchanged FE source/config fingerprint were inspected. They support the claimed executed results. Fingerprint: `39c1aca6649129b542b31a0770ba97a436729fc25fd3458471befe129b89879d`. The reference production image is `thanh-fe-auth-config:test-20261208`, manifest `sha256:589a74a941524c629212068c1f9247c1a607d3110860af2ffe5d0ab2adc8f8b3`. No full build/browser suite was repeated merely to restate Test.

Fresh checks:

- `npm test --prefix apps/web -- --run src/features/auth/api/authApi.test.ts src/shared/api/gatewayConfig.test.ts`: exit0,2 files / **59 tests PASS**.
- Read-only `node --input-type=module` Chromium reproduction on the existing production image: R2 confirmed, with boolean field-presence assertions and zero register POSTs. Contract responses intercepted only for this UI reproduction, not labeled backend integration.
- Read-only `node --input-type=module` wrapper launched the unchanged live config/spec with the exact CLI described under R1, against owned local synthetic FE/upstream. Wrapper exit0 means it successfully asserted the intended failure and sentinel leak; nested Playwright exit1 is expected. No real account was created, no factor was consumed by a real service, and raw error-context contents were not printed. The initial harness used an anchored grep that matched no full Playwright title; correcting only the command's filter allowed the actual issued-account case to run. No implementation/test file was edited.
- Read-only local Nginx virtual-host probe: wrapper exit0, expected421 and mismatched Host observed; C1 applicability to actual gateway remains unproven.
- Owned temporary containers/HTTP listeners/error-context directory were removed in `finally`; no user service/volume/worktree cleanup was performed. Implementation diff/status/fingerprint checked again before publication of this report.

The tests would catch many meaningful regressions: extra/privileged registration fields, wrong successful status/schema, double submit within the normal mount, automatic mutation retry, invalid origin config, lost path/Origin/cookies/CSRF, untrusted-CA forwarding and real/demo cache leakage. Missing failure-artifact and background-revalidation cases explain why the two defects coexist with passing suites. A wrong-hostname trusted-CA negative test, real external edge and Firefox/WebKit/native assistive testing also remain uncovered; these are not upgraded to confirmed defects without evidence.

## Scope, architecture and remaining gates

The reviewed36-file diff consists of FE code/config/tests and task/docs. No dependency/lockfile/root script, backend/shared package, OpenAPI, gateway/OPA, DB migration, GitHub workflow or branch rule is changed. The feature stays within existing React feature/session/transport boundaries and does not claim real tenant/course authorization. No debug production adapter or new external package was identified. The two confirmed issues require bounded FE/test corrections, not a backend design change.

At initial read-back PR33 is OPEN/Draft, head63648e0, base main, autoMergeRequest null, REVIEW_REQUIRED. [Current-head CI run47964110999/job147133592175](https://github.com/doandinhlinh25/thanh-tam-tam-linh/actions/runs/47964110999/job/147133592175) is FAILURE. Prior Test reproduced the unchanged Auth/Actor whitelist failure at both pre-Cook baseline and tested head before npm/build/tests; that remains a maintainer-owned gate, not proof that the FE compilation failed. The agent's Review report does not satisfy GitHub's required human/repository approving review.

Actual public gateway/TLS/CORS/cookie/Origin/CSRF/MFA/revocation and optional real signup evidence are still blocked by owner handoff, including the versioned `/csrf` operation. Auth should remain disabled by default. Manual screen-reader/native zoom evidence remains blocked. Do not treat fixture/local synthetic proxy results or this review as production/security certification.

## Decision and next action

**REQUEST CHANGES** because R1 is an unresolved High defect without an accepted mitigation, and R2 leaves an intended recovery/input-preservation behavior unmet. Return to **`$cook`** for the two bounded fixes and corresponding regressions, then Test and Review the changed diff. Resolve C1 with the gateway owner before asserting container configuration is sufficient for that live topology. Keep the existing PR Draft with no merge/auto-merge; no implementation fix was made during this review-only stage.
