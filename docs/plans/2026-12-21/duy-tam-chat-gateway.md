# Plan: Chat public Gateway

- Task ID: `duy-tam-chat-gateway`
- Status: APPROVED (by user implementation request, 2026-12-21)
- Baseline: origin/main at 3266894; branch feat/duy-tam-chat-gateway-20261221

## 1. Objective and background
Expose existing course Chat, conversation read/delete and user feedback through Kong.

## 2. Scope and non-goals
Backend Gateway, related tests, CI and docs only. Preserve frontend, Chat business logic, Auth/Tenant authorization and all other existing routes. Personal-document chat remains unavailable (existing controller returns 403). No push, PR, merge or deployment in this task.

## 3. Current-state findings
`contracts/openapi/chat.yaml` already defines the public operations. `services/chat-service/app/dependencies.py` verifies cookie session, selected tenant and mutation Origin/CSRF using Tenant and Auth; callers cannot supply a trusted user ID. `infrastructure/operations/compose.yaml` already connects real Chat to the Gateway network. Kong lacks these public routes. Docker CLI is unavailable locally.

## 4. Proposed design
Add one HTTPS-only service to Kong using existing chat-service:8000, unchanged paths, explicit methods, bounded timeouts and zero retries. Use five anchored route shapes for six operations. No public internal LLM/Retrieval/metrics/docs routes. Add a Docker-only upstream transport probe to the existing isolated Kong fixture: this verifies routing/forwarding, not Chat business authorization or full LLM E2E. Run existing real Chat controller authorization tests separately.

## 5. Files and components affected
- infrastructure/gateway/kong/kong.yml, README.md: routes and operational contract.
- infrastructure/gateway/test/compose.yaml, scripts/gateway-auth.mjs: isolated test-only probe phase.
- test/gateway-chat-config.test.js, gateway-chat-route-probe.mjs, gateway-chat.e2e.mjs: config, probe unit and real Kong transport tests.
- .github/workflows/gateway-auth.yml: include tests and branch trigger.
- .github/scripts/check-auth-scope.sh and auth-features.yml: exact new-test whitelist and matching reviewed pin; preserve all protected cases.
- This plan, handoff and test/review reports.

## 6. Ordered implementation tasks
T1 add routes; verify exact shape/method/no retry static tests.
T2 add private probe, CI orchestration and TLS tests; verify probe units, fixture static tests and Docker suite if available. Depends T1.
T3 update docs and exact scope gate; run scope tests, build/typecheck and relevant regressions. Depends T2.
T4 independent read-only review, fix findings, local coherent commit and external evidence. Depends T3.
No parallel implementation; independent reviewer reads only.

## 7. Dependencies and prerequisites
Existing pinned Kong/Node images and npm lockfile; no new dependency. Actual Kong run requires Docker Compose/Engine. No migration or new production credentials.

## 8. Testing and verification strategy
AC1 static route/method matrix and contract alignment; real Kong fixture if Docker available.
AC2 probe unit tests plus Kong TLS forwarding/status/no-retry matrix; existing Chat authorization integration tests separately.
AC3 static HTTPS/private-path exclusions and production fixture assertions.
AC4 diff whitelist, secret scan, diff --check, Node build/typecheck and targeted regression.
AC5 review and report accurately distinguish local PASS from Docker BLOCKED.

## 9. Risks and mitigations
Do not retry questions or feedback; read timeout 90000 ms covers existing sequential dependency budgets. Broad service prefixes could expose internal APIs: use anchored allowlisted shapes. Probe is isolated under test profile with random control key and no published ports; never deploy it. Docker evidence remains blocked until a Docker host runs CI. No claims of production readiness or full real Chat flow based on probe results.

## 10. Acceptance criteria
- AC1 six existing public operations routed with original API paths/methods.
- AC2 Cookie, Origin, tenant, CSRF, idempotency, query/body and upstream status unchanged; no retries.
- AC3 HTTPS-only, no new internal/personal/debug routes.
- AC4 unrelated backend/frontend unchanged, no secrets/dependency changes.
- AC5 honest recorded test evidence and independent review; no push/merge.

## 11. Rollback or recovery
Revert the isolated feature commit, restore the previous Kong config and reload through the normal deployment process. No persistent data change.

## 12. Completion checklist
Record implementation, test results/limits, independent review, scope and local commit evidence in handoff/report.


Completion: T1–T3 implemented and locally checked; T4 independent review completed with Docker runtime condition. Local commit is delivery only, not runtime acceptance. Test/review reports record the remaining Docker/CI limitation.
