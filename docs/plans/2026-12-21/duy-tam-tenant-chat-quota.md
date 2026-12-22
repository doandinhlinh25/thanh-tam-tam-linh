# Plan: Tenant–Chat quota integration

- Status: APPROVED by explicit user implementation request, 2026-12-21
- Baseline: main 430c2058315bffaad27da5b468936eba972708cd
- Branch: feat/duy-tam-tenant-chat-quota-20261221
- Dependency: own PR #66, head 33d848e658d716dfcf22098fb9a96ee6342bb6bd, not merged remotely.

## 1. Objective
Finish Tenant-owned tenant/user daily Chat allowance and disable independent production enforcement in Chat.

## 2. Scope / non-goals
Backend only. Reuse existing PR66 policy, migration, receipts and tests in this new local branch; preserve other branches and frontend. No production migration/deployment, push or main merge requested for this task. No cost budgets, token billing or new membership/course authorization.

## 3. Verified findings
Main Chat has a Tenant consumer but defaults to local UTC enforcement. Tenant on main still has old UTC-only quota. PR66 adds tenant/user Vietnam-day counters, 429 reasons, UUID receipts and migration readiness checks. Chat currently ignores extra success fields and does not bind response requestId to the operation. PR66 403 ACCESS_DENIED needs explicit quota consumer mapping. Local Docker unavailable.

## 4. Design
Privately integrate PR66 implementation into the new main-based branch, preserving current source and reviewed scope gates. Tenant owns all allowance writes/decisions; Chat continues analytics/model usage recording independently, which is not an allowance counter. Keep local quota mode only for development/testing; reject production/staging local mode or a simultaneous nonzero local cap. Runtime example selects Tenant mode. Missing Tenant/outages never fall back to local. Preserve stable operation IDs and existing replay state machine; verify actual HTTP interaction and receipts.

## 5. Files
PR66 dependency files as its 35-file diff (policy/config/services/models/migration/contracts/tests/docs and exact CI allowances). New integration: Chat config, .env.example, controller/client/schemas/errors only as required; quota consumer tests; new real-HTTP Tenant/Mongo fixture and Python integration test; OpenAPI/examples, runtime docs and exact reviewed CI scope pins/workflow test wiring. Existing reports and usage projection contracts stay unchanged unless a verified issue requires a directly related fix.

## 6. Tasks
T1 integrate dependency, resolve only actual conflicts preserving both sides, run existing native policy tests/build/typecheck. T2 validate quota success correlation/counters, quota-specific denials and single production authority; add tests. T3 run a real Tenant HTTP/native Mongo fixture with the Python Chat consumer/service; verify tenant/user boundaries, retry/revocation/outage and no local counter calls. T4 docs/rollout, full relevant regressions, independent review/security/scope check, local commit/evidence. No parallel implementation; separate read-only review.

## 7. Prerequisites
Existing npm lockfile and Python venv; no new package. Native Mongo fixture is disposable and loopback only. Migration remains dry-run by default and production apply stays an explicit operational step.

## 8. Verification
Build/typecheck/full npm test including PR66 policy tests; full Python Chat pytest and lint with existing toolchain; direct real HTTP Tenant+native Mongo+Python Chat quota integration. Check contract examples/error mappings and dependency outages. Exact scope gate with updated reviewed blobs, unchanged unrelated protected cases, secret scan and diff check. Docker checks explicitly BLOCKED locally if unavailable.

## 9. Risks
No mixed old/new quota writers: retain PR66 stop-writers/backup/migration rollout. No automated refund after accepted requests. UTC analytics projection must not be confused with Vietnam-day enforcement. Legacy receipt replay is supported without fabricating missing counters. Inconsistent/unknown response fails closed. Auth credentials are never browser session errors. Don't reset quota or modify real databases.

## 10. Acceptance criteria
AC1 real Tenant enforces both tenant/user quota atomically and only once per logical operation. AC2 production config selects a single authority, no local fallback/count. AC3 canonical UUID correlation, valid snapshots, 429 distinctions/Retry-After and safe 401/403/409/503/504 semantics. AC4 retries, races, tenant/user isolation and revocation verified through actual HTTP/Mongo with existing course authorization reused. AC5 frontend/other branches unchanged; review and honest test/evidence report, no push/production migration.

## 11. Recovery
Keep receipt/counter data. Rollback is coordinated pause, never concurrent legacy UTC writers or automatic ledger resets. Revert code only after reviewed operational reconciliation. Disposable fixtures clean only their owned processes/databases.

## 12. Completion
Record dependency integration, implementation, tests, review, limitations and local commit SHAs in handoff/external evidence. User request authorizes within-scope design; no further confirmation needed.

Verified related issue: existing usage-report Tenant quota reads legacy UTC reporting projection; the new admission window is Vietnam day. T2/T3 also update the Tenant reporting reader, Chat reporting contract validation and quota view/tests to expose authoritative Vietnam-day reservations while retaining separate UTC analytics and development-only local runtime metrics. No frontend edits.

Completion 2026-12-22: all T1–T4 and AC1–AC5 passed for local native backend scope; final reports in docs/reports/2026-12-22/. Latest main aa2f21a integrated without losing unrelated work. Independent review APPROVE. Remote CI/Docker deployment and operational migration remain explicit rollout steps; no push/main merge in this task.
