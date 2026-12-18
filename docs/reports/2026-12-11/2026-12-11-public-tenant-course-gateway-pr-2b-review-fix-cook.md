# Cook follow-up: address review R1

- Task ID: `2026-12-11-public-tenant-course-gateway-pr-2b`.
- Date: 2026-12-12.
- Approved plan: [PR 2B](../../plans/2026-12-11/public-tenant-course-pr-2b.md), status APPROVED by user.
- Review input: [R1](2026-12-11-public-tenant-course-gateway-pr-2b-review.md), invalid controlled-failure setting was checked after creating fixture secrets and before cleanup protection.
- Branch/worktree: `feat/public-tenant-course-gateway`, `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-tenant-course-gateway`.
- Commit: `fcac434 fix(gateway): validate abort phase before fixture setup`.

## Change

Moved `GATEWAY_TEST_ABORT_AFTER_PHASE` validation to the beginning of `runGatewayIntegration()`, before Docker preflight and all fixture directory/secret creation. Added a config regression assertion that locks this ordering. The existing T7 metadata/evidence hunk in `scripts/gateway-auth.mjs` and all other pre-existing unstaged files were left unstaged and unchanged by this commit.

## Plan mapping

- T6 / V6 / AC10: invalid fixture configuration now fails before creating files; valid controlled failure continues to exercise `finally` cleanup.
- Files changed for this fix: `scripts/gateway-auth.mjs` and `test/gateway-tenant-course-config.test.js`.
- No plan deviation, dependency, deployment, push, or PR action.

## Verification

| Command | Result |
| --- | --- |
| `node --test test/gateway-tenant-course-config.test.js test/tenant-course-contract.test.js` | **PASS**, 8/8. |
| `node --check scripts/gateway-auth.mjs && node --check test/gateway-tenant-course-config.test.js && git diff --check` | **PASS**. |
| Invalid-setting check (`GATEWAY_TEST_ABORT_AFTER_PHASE=invalid npm run test:gateway-auth`) | **PASS as a negative test**: exit 1 with `Unknown fixture abort phase`. A wrapper compared `.test-data/duy-tam-gateway-*` directories before/after and found no change. |
| `GATEWAY_TEST_ABORT_AFTER_PHASE=tenant-functional npm run test:gateway-auth` | **Expected injected exit 1** after `tenant-functional`. Report `.test-data/duy-tam-gateway-7c61634a73f6/report.json` records `controlledFailureAfter=tenant-functional`, `cleanup=PASS`, `secretScan=PASS`; exact-project container/network/volume checks returned no resources. |

The full normal gateway fixture and root `npm test` were not rerun because this follow-up only changes preflight ordering and its static assertion; they remain for the next formal `$test` stage. The expected Kong Dockerfile ARG warning is unchanged and the build/config parse succeeded.

## Remaining work

The R1 code path is fixed locally. Run `$test` to refresh the full test report, followed by `$review` to confirm the condition is resolved. Publication still requires 2A merged into fresh main, a 2B-only diff, and remote CI; no push or PR was performed.
