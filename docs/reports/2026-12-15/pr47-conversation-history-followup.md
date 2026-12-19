# PR #47 — post-publication self-review and fix

PR: https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/47 into main.
Original implementation head: `b981666dc4b3104e81982e18276a9948b6db7622`.
User authorized push, PR, review and same-branch fixes. No merge authorized.

## Confirmed defect — Low, fixed

Location: `services/chat-service/app/api/controllers/conversation_library_controller.py`,
query allowlist selection in `context`.

Finding: URL suffix matching classified a legal conversation ID `export` as the
export endpoint. Its metadata GET/PATCH accepted the otherwise unknown `format`
query and ignored it, contrary to the documented strict query contract.

Evidence: a real Mongo/HTTP regression seeded ID `export`. Before the fix,
`GET /api/v1/conversation-library/export?format=json` returned 200, expected 400.
The test failed on the published implementation; no cross-owner access or export
authorization bypass was reproduced.

Fix: use the registered route template, not the URL suffix, to select accepted
query keys. Regression covers detail and PATCH rejection while real nested
`/export/export?format=txt` still exports the owned conversation successfully.

## Re-review scope and evidence

Re-read the actual base-to-head diff and new controller/service/schema/repository,
Mongo transaction and message/citation storage integration, migration, gateway,
OpenAPI and CI changes. No frontend or unrelated service source changes.

The focused regression runs against real Mongo and ASGI with fake external
Tenant authority. Before fix: 1 failed (200 instead of 400). After fix,
`node .test-data/conversation-native.cjs tests/unit tests/contract tests/integration`
passed **579 tests, 2 existing skips**, one existing deprecation warning, 59.85
seconds. This full run includes both the new route regression and the previous
CORS contract test. Ruff on changed Python files and whitespace checks pass.
The prior full Node/build/typecheck/config results remain applicable; this fix
changes only Python query selection, regression coverage and handoff reports.
GitHub CI states are attached to the PR body for its current head; no independent
human review approval is claimed.

Remaining rollout concerns are unchanged: default-off feature, additive index,
replica-set requirement, real deployed Tenant/Kong validation, no automatic
archive restoration on flag rollback. No additional confirmed feature defect
identified in the re-review. A passing local or CI suite is not a production
deployment approval.

Decision: **APPROVE WITH CONDITIONS** for subsequent review/publication. No
unresolved confirmed feature defect remains in this self-review; deployment
validation conditions above remain. Fix is pushed on the existing Duy Tâm feature
branch, with frontend unchanged and no merge into main.
