# Cook report: PR 2B Auth fault stability

- Task: `2026-12-11-public-tenant-course-gateway-pr-2b`
- Stage: **Cook follow-up — fault-phase stability**
- Date: 2026-12-12
- Status: **DONE** for this scoped fix; ready for the next `$test` stage.
- Checkpoint commit: `bb8c443 test(gateway): stabilize Tenant Auth timeout fault`.

## Summary

The prior Test run exposed an intermittent `tenant-auth-faults` failure. The fixture's `slow` Auth probe flushed response headers and then stalled the body. That made Tenant's `fetch()` resolve before `response.json()` timed out, so the intended transport-timeout case could be classified as `AUTH_RESPONSE_INVALID` instead of `AUTH_SERVICE_UNAVAILABLE`.

The probe now keeps response headers pending in `slow` mode. Tenant therefore times out while waiting for the upstream response, which exercises the planned dependency-unavailable path deterministically. The E2E assertion also reports the received public code when it fails, without changing the expected status or code.

## Files changed and plan mapping

- `test/gateway-tenant-course-auth-probe.mjs` — T5: make the fixture's stalled Auth response a header-level timeout; this is fixture-only behavior and does not change production Auth/Tenant code.
- `test/gateway-tenant-course.e2e.mjs` — T5: improve failure diagnostics while preserving the existing 503/code assertions.
- `test/gateway-tenant-course-config.test.js` — T5/T6: assert the slow-mode timeout shape remains in the private fixture probe.

## Commands and actual results

- `node --test test/gateway-tenant-course-config.test.js test/gateway-auth-config.test.js test/operations-config.test.js test/tenant-course-contract.test.js` — **PASS, 22/22**.
- `node --check test/gateway-tenant-course-auth-probe.mjs` and `node --check test/gateway-tenant-course.e2e.mjs` — **PASS**.
- `git diff --check` — **PASS**.
- `npm run test:gateway-auth` — **PASS**, 21 phases; report `.test-data/duy-tam-gateway-68852e6fb5a6/report.json` has `result=PASS`, `cleanup=PASS`, `secretScan=PASS`.
- `npm run test:gateway-auth` (second sequential run) — **PASS**, 21 phases; report `.test-data/duy-tam-gateway-ffc93a1191fd/report.json` has `result=PASS`, `cleanup=PASS`, `secretScan=PASS`.
- Exact project resource checks for `duy-tam-gateway-ffc93a1191fd` — **PASS**, no containers, networks, or volumes remained.

The earlier failed run is retained in the Test evidence and was not reclassified as a pass. Its immediate retry passed, which led to this fixture-level timing diagnosis and fix.

## Scope, deviations, and outstanding work

- No production service, API contract, authorization rule, dependency, or Docker topology was changed.
- No approved plan task is newly outstanding; the fix is within T5's fixture fault matrix and its static guard.
- Formal `$test` should rerun the repository regression commands and controlled-failure cleanup evidence after this change. `$review` should then refresh the conditional R1/stability review.
- No push, PR, merge, deploy, or publication action was performed.
