# Independent review: Tenant–Chat quota integration

Reviewed 2026-12-22, read-only implementation review under `.agents/skills/review/SKILL.md`. Scope: approved plan `docs/plans/2026-12-21/duy-tam-tenant-chat-quota.md`, staged integration against HEAD `2f162c7`, runtime integration, reporting, native HTTP acceptance tests, and CI scope preservation. No implementation files were edited by this reviewer. This report is the only reviewer write.

## Decision

APPROVE. No unresolved code findings remain in the reviewed snapshot. The final native Python regression run passed after the timestamp-boundary fix: 718 passed, 2 existing Mongo credential-permission skips, and 1 existing Starlette warning. No further implementation changes are required by this review.

## Findings

One confirmed Low defect was identified and resolved during review: a malformed upstream quota snapshot with `resetAt=0001-01-01T00:00:00+01:00` could raise `OverflowError` during UTC conversion, bypassing dependency-response normalization. The conversion now occurs inside the validator's OverflowError-to-ValueError boundary. The client maps the resulting validation failure to sanitized HTTP 502 (`AUTH_DEPENDENCY_INVALID_RESPONSE`). The earlier preliminary reviewer message incorrectly described the intended status as 503; 502 is the established invalid-response contract. Minimum/maximum offset timestamps and maximum calendar day now have regression cases. Reporting's analogous `asOf` conversion is inside its existing overflow boundary, with a regression case.

No remaining confirmed defects, concerns requiring mitigation, or scope violations were found in this review.

## Acceptance criteria

| Criterion | Assessment and evidence |
| --- | --- |
| AC1: atomic tenant/user allowance, once per logical operation | Verified in Tenant transaction code and real HTTP acceptance tests. Tenant and user counters, UTC reporting projection, and receipt commit together. Receipt context conflicts do not charge. Parallel replay and new-request races are covered. |
| AC2: one production authority, no local fallback | Verified. Production/prod/staging require Tenant mode; Tenant mode rejects a nonzero independent local limit. Controller wiring installs the Tenant consumer. Chat's consumer path returns before local quota reads, and dependency failures propagate. Tests explicitly fail if local allowance reads occur. |
| AC3: request correlation, snapshots, errors | Verified by code, focused tests, and final regression evidence. Canonical UUIDv4 shape and case-normalized correlation are checked; strict bounded counters, complete snapshots, Vietnam reset and arithmetic consistency are validated. Only old replay receipts may omit all snapshot fields. Tenant/user 429 reasons and bounded Retry-After are distinct. Session 401, access 403, missing context 404, conflict 409, malformed response 502, dependency/service credential 503, and timeout 504 remain separate. |
| AC4: retries, isolation, revocation over HTTP/Mongo | Verified by actual HTTP acceptance test implementation and supplied passing native-suite evidence. Lost acknowledgment retries retain the durable operation UUID and replay the committed receipt. Safe provider failure retries do not refund or double charge. Tenant reuses CourseService access checks before receipt replay. Session, membership, course and tenant revocation, cross-tenant access, and quota boundaries are covered. |
| AC5: frontend preserved, review and honest evidence, no deployment | Verified frontend diff against origin/main is empty; latest main aa2f21a is an ancestor of HEAD. Changes match backend integration and related reporting correction in the approved plan. No push, main merge, production migration or deployment was performed by this reviewer. |

## Scope gate and CI

Independently compared all 15 exact integration path entries to their origin/main, HEAD, and new worktree blobs using no-filter Git hashing. After the timestamp fix, independently checked every staged entry is mode 100644, stage 0, an approved hash, and identical to the raw worktree blob. The protected suffix beginning at the existing Linh integration cases remains unchanged from HEAD. No broad wildcard allowance was added.

The current gate blob is `7602d52dfce1f012f9dc66564e61fb356fc472d3`; the workflow pin matches. The Chat workflow supplies Node 22, root npm dependencies and build output needed by the Python-to-Tenant fixture. The parent reports the actual scope gate passes.

## Test evidence and limits

Parent-provided evidence: native quota tests 31 passed; full npm tests and typecheck passed before the final boundary-only changes; a final full npm rerun was finishing when this report was updated. Final focused quota/client/real HTTP suite: 84 passed. Final full native Python suite: 718 passed, 2 existing Mongo credential-permission skips, and 1 existing Starlette warning, including the timestamp and ancient-asOf regressions. Root scope/CI tests: 62 passed with 10 existing Windows skips; native operations: 13 passed; Java: 239 tests, zero failures, 43 local Docker skips. Full Ruff check passed after the fix. The actual Bash scope gate passed over the staged diff against origin/main. This reviewer inspected test assertions and independently reproduced the original datetime overflow, rechecked the correction, hashes, staged modes, unchanged gate suffix, frontend scope and main ancestry; the reviewer did not independently rerun the full suites.

The native fixture runs real Tenant HTTP routes, policy transactions and disposable native Mongo, with deterministic Auth identity and mocked AI pipeline. It does not establish deployed Auth, Gateway, paid-provider or complete production end-to-end behavior. The provider-failure test exercises failure before inference ownership becomes uncertain; existing operation-state reconciliation remains responsible for uncertain inference outcomes.

Docker execution was unavailable locally. Passing native Mongo evidence does not replace Docker deployment verification. Migration/deployment readiness remains an operational prerequisite: stop incompatible writers, preserve receipts/counters, and perform the reviewed migration with backup and reconciliation. No real database was migrated by this review.
