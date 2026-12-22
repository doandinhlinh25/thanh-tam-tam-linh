# Tenant–Chat quota verification

Result: PASS for the local backend/native integration scope. Remote CI and Docker deployment checks were not run; this task does not activate quota on a real environment.

## Baseline and scope
New branch feat/duy-tam-tenant-chat-quota-20261221. Started from main430c205, privately integrated own PR66 head33d848e via b48cde4, then current main aa2f21a via2f162c7. PR66 remains remotely untouched. Final source preserves Retrieval/Document/frontend and other authors' branches. Dependency and consumer evidence are isolated under ignored `.test-data/tenant-chat-quota/`.

## Checks
| Command / check | Actual result |
| --- | --- |
| npm ci --no-audit --no-fund | PASS, existing lockfile; no dependency changes |
| npm test (final full rerun) | PASS exit0; Node/workspace/platform/Auth/actor/Tenant/activity/notifications and quota policy suites |
| npm run typecheck (final) | PASS exit0 |
| npm run test:tenant-quota-policy | PASS31 native Mongo tests; also in final npm test |
| node --test test/*.test.js | PASS62;10 pre-existing Windows/platform skips; no failures |
| npm run test:operations | PASS13 real Auth/Tenant API/native Mongo/cross-language checks |
| Full Python native replica-set rerun | PASS718;2 existing Mongo credential-permission skips;1 existing Starlette warning; exit0 |
| Focused quota/client and real HTTP native tests | PASS84, no failures/skips, fixture cleanup verified |
| Java native regression through test:operations | BUILD SUCCESS;239 total,0 failures/errors,43 local Docker-dependent skips |
| Ruff0.17.1 check app tests scripts from services/chat-service | PASS |
| Ruff format --check app tests scripts | PASS |
| Actual Bash scope gate with full staged diff against origin/main | PASS; exact15 reviewed snapshot paths, original protected checks intact |
| Workflow gate pin / D03 helper / source whitelist / diff check | PASS; no frontend/Retrieval/Document/package-lock source change |
| Credential marker scan of changed source | PASS; no private keys, real GitHub/AWS/JWT literals or real .env/key files |
| Remote GitHub CI / Docker live deployment | NOT RUN / unavailable locally; no push or deployment |

Full Python uses an owned disposable native rs0 fixture; it creates and closes only its own process/database resources. Exact command is existing venv Python -m pytest tests/unit tests/contract tests/integration -q with MONGODB_TEST_URI for the owned primary. Local wrapper and sanitized logs remain ignored, not committed. Focused command selects test_tenant_quota_consume.py, test_tenant_authorization_client.py and test_tenant_chat_quota_http.py.

## Acceptance criteria
- AC1 PASS: actual Tenant HTTP/Mongo transactions enforce tenant and user allowances, zero means disabled, parallel requests cannot overdraw, replays charge once and cross-user/course key conflicts do not charge.
- AC2 PASS: deployed production/prod/staging Settings choose Tenant, reject local mode/nonzero local cap; consumer never calls local allowance or falls back. Chat usage recording remains analytics only.
- AC3 PASS: UUID correlation, typed/arithmetic snapshot validation, Vietnam reset, minimal legacy replay, 429 distinction/Retry-After, and401/403/404/409/502/503/504 semantics verified. Invalid minimum/maximum offset timestamps normalize safely.
- AC4 PASS: durable operation IDs survive lost acknowledgments and safe provider failures; session/membership/course/tenant revocation and isolation reject replay before increment. Course authorization reused. Tenant reporting uses Vietnam admission ledger while analytics stays UTC.
- AC5 PASS: unrelated source/frontend untouched, no real migration/push/main merge, independent review APPROVE.

## Defects found and corrected
Initial fixture cleanup retained an open stdin pipe: fixed graceful EOF/destroy and child exit verification. Existing mock success fixture lacked the newly required acceptance snapshot: updated to real v1 shape, preserving wire assertions. Reporting invalid-response test initially expected503 although established contract is502: corrected expectation. Native operations migration setup initially passed a Mongoose Connection instead of its native Db: corrected and moved before writer startup. Independent review caught UTC conversion overflow on malformed dates: normalized to ValueError/502 and added boundary cases. Successful final reruns above supersede these initial failures; no tests or safeguards were removed.

## Boundaries / rollout
Quota HTTP tests use actual Python Chat service/client, actual Tenant routes and real native Mongo transactions, with synthetic Auth identities and AI pipeline responses. Existing native Operations tests separately cover real Auth/Tenant. This is not full deployed Gateway/Retrieval/paid-LLM E2E. Production activation requires coordinated writer stop, backup, migration dry-run/apply and all-writer cutover from docs/architecture/tenant-quota-policy-v1.md. No production database or secret was changed. Monetary/token budgets remain outside this daily-request allowance feature.


## Authorized PR delivery follow-up
User explicitly authorized push, PR, review, CI fixes/conflicts and merge after checks. Fresh main4a62035 adds PR92 conversational Chat. Merged it into this feature branch, preserving pipeline/controller exactly; resolved only the Auth workflow gate checksum conflict. All original quota snapshots and latest-main protected checks retained; merged gate pin1ff077291babcc2fdb6accff6d83fb959cd5108c. Independent merge review found no defect and confirmed quota precedes both Chat paths. Fresh local checks:767PythonPASS/2existingpermission skips;31policyMongoPASS;62rootPASS/11existingWindows skips; RuffcheckPASS/232filesformatted; actual BashscopegatePASS; no unmerged paths. Current-head remote CI remains required before main merge. No production migration/deployment is authorized by this PR delivery request.


## PR94 CI repair
First Gateway CI failed before testing because Maven Central returned429 while building Document; cleanup/secret/credential cleanup passed and a normal rerun was requested. Chat CI exposed Mongo binary cold-download progress on stdout, corrupting the fixture JSON control channel. Fix reserves the original bound stdout writer for RPC and redirects diagnostics to stderr before replica startup. A startup diagnostic exercises this path on every run, with a new assertion that diagnostics reach stderr and the synthetic credential does not. JSON parsing and all quota assertions remain strict. Independent review verified FD1/FD2 behavior;85 focused tests and full Ruffcheck PASS. Only the two fixture snapshots and matching gate checksum are updated; production code and other protected checks stay unchanged. Current-head remote CI must rerun before merge.
