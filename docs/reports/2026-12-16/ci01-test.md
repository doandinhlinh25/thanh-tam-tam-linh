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
