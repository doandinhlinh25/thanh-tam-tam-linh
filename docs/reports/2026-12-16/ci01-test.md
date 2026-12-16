# CI01 verification

Overall **PARTIAL**. Local functional checks passed. Security acceptance and
remote verification remain outstanding.

| Check | Result |
|---|---|
| Controlled Git SHA fixtures using existing merge and parents | PASS, 9 cases |
| `node --test test/ci-approved-d03-scope.test.js test/tenant-course-contract.test.js test/ci-change-classification.test.js` | PASS, 10 passed, 1 Windows skip |
| Real Git Bash scope checker via Tenant contract test | PASS, valid and rejected paths |
| `npm test` | PASS, one Windows-only skip |
| `npm run typecheck` | PASS |
| `npm run typecheck --prefix apps/web` | PASS |
| `npm run build --prefix apps/web` | PASS |
| `npm run test --prefix apps/web -- --run` | PASS, 252 tests |
| `npm run test:e2e --prefix apps/web` | PASS, 7 tests |
| Workflow YAML parsing and `git diff --check` | PASS |
| `npm audit --json` | FAIL, 4 critical, 4 high, 4 moderate |
| `npm audit --omit=dev --json` | FAIL, 2 critical, 3 high, 2 moderate |
| Java and gateway integration | SKIP locally, Maven unavailable and no additional sandbox authorized |
| Remote CI | BLOCKED pending security acceptance and eligible push |

The audit findings predate CI01. The dependency manifests and lockfile match
the fetched main baseline. See the administrator/security handoff for the
advisory inventory and required actions. The independent review decision is
APPROVE WITH CONDITIONS. The skipped Linux shell case, Java and gateway
checks must pass on the protected PR candidate before acceptance.

## SEC01 integration verification

The integrated baseline is 4b09c2301662882eeef56bdd1df4106532d2812d.
The combined scope script is pinned at 903f4e591903ce6c6763c78bd2952d535abeea1c.
The tested code tree was 4be2c23a67886928a85fd0a0da055916cbbf345d before
this documentation update.

| Check | Result |
|---|---|
| Root clean install, audit, typecheck and full tests | PASS, zero audit findings |
| Frontend clean install, audit, typecheck, build and unit tests | PASS, 252 tests |
| Frontend Playwright | PASS, seven tests |
| SHA verifier | PASS, nine controlled cases using the existing PR #55 merge |
| D03/D04/frontend scope and unauthorized rejection | PASS on Git Bash |
| P06 | Pinned synthetic tests PASS, unchanged files fail closed as exceptions after main advances |
| Independent delta review | PASS |
| Secret scan and git diff --check | PASS |

Windows skips three Linux-only Node shell tests. The Git Bash scope checks
exercise the real gate locally. Linux PR CI remains mandatory.

Evidence is retained under .test-data/ci-candidate/merge-*.
Protected publication remains blocked by the failed PR #55 approval rule
recorded in rule suite 5868499757. See the independent review report.
