# Review: FE Auth R1/R2 repairs

- Date: 2026-12-08, `Asia/Ho_Chi_Minh`.
- Decision: **APPROVE WITH CONDITIONS** for bounded FE preparation. R1/R2 closed by code and regression evidence; no remaining confirmed Critical/High finding in this repair diff. This does not approve production activation, merging past repository gates, or claim live security certification.
- Scope: user explicitly authorized fixing both defects and automatic Cook→Test→Review. Reviewed base `a07f336018337969846ab66d98bd86f4b7a31be9` plus actual working diff/untracked files, compared with [original review](2026-12-07-fe-signup-gateway-config-review.md), [Cook](2026-12-08-fe-auth-review-fixes-cook.md), [Test](2026-12-08-fe-auth-review-fixes-test.md) and parent plan.
- FE snapshot: `2ed41471ac83b5bed08c2aceee9c27ffb5c3ffa2c6e0ceb4e40c2a8d46993bb8` (80 files excluding README, sorted path+NUL+bytes+NUL). No implementation changed after Test or during Review; Review writes only this report/handoff. Same Codex conversation, not an independent human/GitHub approving reviewer.

## Findings and disposition

**R1 High confirmed defect — resolved.** `apps/web/playwright.live.config.ts:6` sets `PLAYWRIGHT_NO_COPY_PROMPT=1` before fixtures/workers; the already disabled trace/video/screenshots, sanitized errors and no-replay behavior remain. New `test/live-auth-artifacts.test.mjs` does not assert only a config constant: it invokes the real live runner/spec against a disposable synthetic server, supplies random synthetic credentials/cookie, forces pending-MFA expectation failure and full-test timeout, requires exactly1 factor POST, and scans all generated files plus both processes' stdout/stderr. No sentinel or binary capture/page snapshot remains. The same expectation-failure test fails on the pre-fix baseline. No backend factor/account is touched. Diagnostics version coupling is recorded as a condition below, not hidden.

**R2 Medium confirmed defect — resolved.** `SignupPage.tsx` keeps the form at a stable tree position once first anonymous verification permits it; subsequent checking/error branches render separate feedback while `disabled={state.phase !== "anonymous"}` blocks controls and forced form submission. `RegistrationForm.tsx` retains password/confirmation locally; no route/page/query/persistent password copy is added. Submit still rechecks actual session snapshot; authenticated/MFA/login redirects remain before form rendering. Initial heading focus runs once per page mount, avoiding repeated focus theft. Page/browser regressions cover same-node draft preservation, pending/rejected POST plus502 recovery→401 without replay, disabled attempts, authenticated return, and clearing password on leaving signup. The pre-fix implementation fails the new draft tests.

No unrelated refactor, new dependency, lockfile/script/backend/API/gateway/workflow change or weakened Origin/CSRF/TLS control was found. Keeping a bounded fixture harness as a separate Node test file is justified; live mutation tests remain excluded from default browser suites. Review inspected source values and assertions directly, not only prior reports.

### C1 — Medium — Concern, still open: upstream HTTP Host topology

- **Location:** unchanged `apps/web/nginx/default.conf.template:16`.
- **Finding:** Nginx forwards FE Host while Vite changes Host to target authority. A host-routed public gateway may require a different HTTP Host; actual target requirements are unknown. This repair intentionally changes no Host/Origin policy.
- **Impact:** a future gateway configuration may require an explicit bounded policy/configuration before container smoke works; synthetic echo/TLS results do not settle that topology.
- **Evidence:** original Review's owned virtual-host probe returned421 when target authority was required; actual live gateway has not been handed off. No regression of current gateway is asserted.
- **Recommendation/condition:** confirm upstream Host/SNI/public Origin with gateway owner and exercise the chosen topology. Preserve Origin, X-Forwarded-Host and certificate verification. This concern is outside the two confirmed fixes and is not silently marked resolved.

### C2 — Low — Concern: runtime-dependent snapshot suppression

- **Location:** `apps/web/playwright.live.config.ts:6`, `apps/web/test/live-auth-artifacts.test.mjs`.
- **Finding:** suppression uses the installed Playwright runtime's environment flag, not a typed config option. A runtime upgrade may change its behavior.
- **Impact:** relying only on the flag's presence could reintroduce secret artifacts after upgrades.
- **Evidence:** actual1.64.1 runner passes artifact scans while the baseline fails; README now requires rerunning these regressions on Playwright upgrades.
- **Recommendation/condition:** keep the real-runner artifact tests as an upgrade check; do not replace them with configuration-value assertions. No dependency upgrade is in this task.

## Acceptance coverage

| Criterion | Status / evidence |
| --- | --- |
| R1 diagnostic boundary | **PASS**:2 actual failure/timeout artifact scans, baseline sensitivity and fresh code inspection; no real account credentials used. |
| R2 draft/session lifecycle | **PASS**:3 new page scenarios, disabled form guard,390px browser regression, baseline failures and fresh production-image probe. |
| AC1 registration payload/strict201/no-session | **PASS**: unchanged adapter and continued API/signup→separate-login regressions. |
| AC2 validation/legacy compatibility | **PASS**: existing normalization/UTF-8 limits/confirmation/old-account tests included in221PASS; no validation changes. |
| AC3 errors/concurrency/recovery | **PASS** for FE scope: R2 regression gap closed; rate limit/uncertain/no-replay behavior preserved. |
| AC4 routes/session/demo | **PASS**: default-disabled, authenticated redirect, signup/login/MFA/reload/logout and real/demo isolation tests pass. |
| AC5 origin/credentialed transport | **PASS**: unchanged validated config/transport, covered by existing suites. |
| AC6 dev/container config | **PASS local / C1 condition**: fresh image +8 proxy probes; actual Host/edge topology still unverified. |
| AC7 source regression | **PASS executed checks**: typecheck/build,221 unit/component,21 Chromium,2 artifact and8 proxy tests. |
| AC8 real gateway | **BLOCKED**: live inputs/target/owner handoff absent; synthetic runner checks are not live authorization/revocation proof. |
| AC9 interaction/accessibility | **PARTIAL**: automated focus/labels/viewport and draft behavior pass; native zoom/screen reader blocked. |
| AC10 scope/docs/secrets/publication | **PASS bounded scope**: tested fingerprint unchanged through Review, no secrets/deps/BE/policy edits; final publication read-back after report commit. Existing repository CI/reviewer gate remains. |

## Evidence assessment and independent check within this review

Test logs/JSON metadata support exact commands and exit0 results:221 Vitest,7 demo +14 Auth Chromium,2 real-runner artifact regressions,8 actual proxy tests and FE Docker build. Intentional nested live failures are not mislabeled live PASS. Initial Cook test-authoring failures and baseline fail results are preserved. All report-linked inputs exist; scoped diff/whitespace checks pass. No full stage was repeated merely for publication.

Fresh read-only production probe used image `thanh-fe-auth-config:review-fixes-20261208` (manifest `sha256:e6e85f9d0e98f2241583b0f1f332e6fd899508997cb076763fd8268c88b1344b`) in an owned disposable container. Headless Chromium390px filled signup, held an anonymous `/me` recheck, forced submit while checking, then completed401: identical email DOM node, draft/password retained, submit disabled until anonymous,0registrationPOSTs, no page errors or horizontal overflow. Auth responses were explicit fixtures; no real gateway/account. Owned container/browser removed in finally. This directly retests the R2 failure trigger on the production bundle without changing source/tests.

No introduced correctness/security defect requiring another Cook round was found in this repair diff. Test timing relies on explicitly held requests and actual runtime outcomes; no retry/sleep was added to mask an assertion. Error-context files may still exist with phase-only/source text; the condition is absence of credentials/page captures, which the tests scan directly.

## Conditions and remaining limits

1. Keep Auth false by default and complete real gateway/TLS/CORS/Origin/cookie/CSRF/MFA/revocation/optional signup smoke after owner handoff, including `/csrf` contract and isolated credentials. Do not infer service/tenant enforcement from these fixtures.
2. Confirm C1 Host topology and run its appropriate gateway integration check before claiming container settings are sufficient for that target.
3. Obtain actual screen-reader/native-zoom evidence before declaring full accessibility/live readiness.
4. Rerun artifact regressions when changing Playwright/runtime/diagnostic settings. Keep credential-bearing debug traces disabled and preserve phase-only errors.
5. Maintainer must resolve the pre-existing Auth/Actor CI scope gate and repository required review before merge under normal rules. This agent report is not a GitHub approving review. No merge/auto-merge/deployment authorized or performed here.

**APPROVE WITH CONDITIONS** therefore accepts the bounded repairs/preparation while recording these unverifiable integration/manual checks. Prior REQUEST CHANGES for R1/R2 is superseded only for these resolved findings; original reports remain historical evidence. Final source fingerprint matches Test, and only review report/handoff were written during this Review stage.
