# Duy Tam: Chat Gateway

## Scout / Brainstorm / Approval
User explicitly requested backend-only Chat Gateway implementation. Baseline origin/main 3266894, clean new worktree. Existing six operations verified against controllers and OpenAPI; personal Chat intentionally unavailable. Approved plan: ../plans/2026-12-21/duy-tam-chat-gateway.md. Keep current authorization and frontend unchanged; no push/merge.

## Cook
Implemented. Transport probe is test-only; full Chat+Mongo+LLM E2E is not represented by this probe. Existing real Chat controller authorization tests will be run separately. Docker is absent locally.


## Cook completion
- Added five HTTPS-only Kong shapes for six existing public Chat operations, no path stripping, explicit methods, no retry and bounded timeouts. Backend validators and authorization unchanged.
- Private profile-only Node transport probe and real Kong TLS phase added to existing fixture/CI. No production dependency or secret change.
- Scope gate changed only by three exact test paths; reviewed pin updated; protected cases and D03 helper unchanged.
- README documents contract, existing runtime configuration, errors and explicit evidence boundary.
- Small implementation choice: invalid identifiers still route to existing backend validators to preserve errors. Personal Chat remains unavailable and is not exposed. Fixture starts before Kong to avoid negative DNS caching of its alias.
- No frontend, service implementation, package lock or unrelated route change.

## Test
Build, post-build typecheck and full npm test PASS. New Chat config/probe suite 3/3 PASS; targeted Gateway/scope group 42 PASS / 10 existing platform skips. Existing Chat authorization+route contract pytest 30/30 PASS. Scope gate, protected-content comparison, credential marker scan and diff check PASS.
Initial fresh-workspace typecheck needed build first. Initial full npm run caught an introduced cosmetic CI step-name incompatibility; restored original name and reran full npm suite successfully.
Actual Kong TLS phase BLOCKED locally (Docker Engine/Compose absent), not passed. No real Chat+dependencies E2E or remote CI result claimed. See ../reports/2026-12-21/duy-tam-chat-gateway-test.md.

## Review
Independent reviewer: /root/ci_merge_independent_review. APPROVE WITH CONDITIONS: no blocking code finding; actual Kong Docker transport evidence remains pending. See ../reports/2026-12-21/duy-tam-chat-gateway-review.md.

## Delivery
One local feature commit contains tightly coupled route configuration, tests/CI and docs. Final commit/parent/file list and checks recorded externally in ignored .test-data/chat-gateway/commit-evidence.json after commit. No push, PR, merge or deployment performed. Runtime/merge acceptance remains pending Docker/CI evidence.


## Authorized PR / CI follow-up
User subsequently authorized push, PR, review, CI fixes/conflicts and merge after checks. PR #85 targets main. Merged latest main add35b0 into this branch without conflict (two inherited Linh docs only); 18 Gateway tests passed before push.
First real Docker Gateway run 50831465892 failed before its first phase: the dynamically addressed probe started before Kong and claimed Kong's fixed IP, producing Docker `Address already in use`. Cleanup/secret/credential cleanup all passed. Fix: reserve a distinct per-project .8 address for the private Chat probe and add a regression asserting explicit distinct edge addresses. Production routes/runtime are unchanged by this fix. Rerun checks and independent review required before push; real CI rerun required before merge.

Fixture correction verification: 23/23 targeted Gateway tests PASS; all root tests 62 PASS / 10 existing platform skips, zero failures. Independent reviewer approved the correction, no blocking finding; actual Docker CI rerun is still required. Latest main unchanged at add35b0.
