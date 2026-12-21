# Independent review: Chat Gateway

Decision: APPROVE WITH CONDITIONS. No blocking code finding in the reviewed backend Gateway scope. Actual Kong Docker TLS transport remains pending, full real Chat/dependencies E2E requires separate evidence, and CI/runtime acceptance must not be claimed yet.

Reviewed tracked/untracked implementation against baseline 3266894: five method-specific HTTPS route shapes expose six existing Chat/history/feedback operations, unchanged paths, bounded timeouts and zero retries. Existing Chat session/Tenant/Origin/CSRF authorization remains authoritative. Private/internal/personal/debug APIs are excluded. Frontend, service business code and D03 helper compare unchanged to baseline.

Private probe is limited to the test Compose profile, has no published ports, requires its fixture flag/control key and bounds bodies/attempt counters. CI phase checks forwarding, status preservation and no retries through actual Kong when Docker runs. It is a transport fixture, not a substitute for Chat authorization or LLM integration.

Scope gate adds exactly three test paths below protected cases; all protected checks/pins and D03 fallback remain unchanged. Actual hash c565f33aceedffcc25afbb3121afd6415c2cf8e2 matches the workflow pin. Independent diff check passes. Untracked build log must remain outside the commit; implementing agent plans to move it into ignored evidence storage.

Independent execution: new config/probe suite 3/3 passed, zero failures/skips. Implementing agent reports real Chat authorization/contract pytest 30 passed, build passed, post-build typecheck passed and full npm regression exit 0. All root/workspace/platform/Auth/actor/Tenant/activity/notification commands passed; root tests retain ten existing Windows/platform-dependent skips. Initial fresh-workspace typecheck failed before generated package dist existed.

Confirmed restoration of the workflow's original integration-step name matches the existing cleanup regression's exact-name lookup. This removes a cosmetic incompatibility without changing the step command, Chat runner phase, failure propagation or test assertions. Build log has moved to ignored .test-data evidence storage.

Acceptance mapping:

- AC1: PARTIAL — static six-operation path/method alignment passes; actual Kong routing pending Docker.
- AC2: PARTIAL — probe units and separate real Chat authorization tests pass; TLS forwarding/status/no-retry Docker phase pending. Full business E2E remains separate.
- AC3: STATIC PASS — HTTPS/private-path exclusions and isolated fixture topology verified; runtime Docker confirmation pending.
- AC4: PASS — unrelated frontend/service code and protected gates preserved; build/typecheck, scope checks and full npm regression pass, with ten existing platform-dependent root skips.
- AC5: PASS — independent review and explicit BLOCKED Docker limitations recorded, without CI/runtime acceptance claims.

Docker actual Kong Chat transport phase is BLOCKED locally because Docker is unavailable. No CI-passed or fully accepted runtime claim is made. Full real Chat plus Auth/Tenant/Mongo/Retrieval/LLM E2E is outside probe coverage and remains separate acceptance evidence. Reviewer wrote only this report; no implementation edit, commit, push, merge or deployment performed.
