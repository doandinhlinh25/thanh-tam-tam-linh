# Duy Tâm — AI usage report

Branch `feat/duy-tam-ai-usage-reporting-20261215`, base main `c33e144`.
Worktree:
`C:\Users\ASUS\.codex\worktrees\duy-tam-ai-usage-20261215\thanh-tam-tam-linh`.
Desktop attachment request failed (Invalid app tool request); checkout exists at
this path. Previous PR/worktrees remain unchanged.

## Implementation

Backend report GET /api/v1/tenants/{tenantId}/ai-usage: date/course/model filters,
day/course/model/combined grouping, totals and group pagination. Reuses existing
usage ledger and live Tenant authorization; no frontend or chat/quota write-path
changes. New usage:read policy admits managers/lecturers through existing course
rights; manager-only current quota shows separate Chat/runtime and Tenant
reservation ledgers. No fake historical/per-course/model quotas.

Direct execution request controls the workflow; plan:
[scope](../plans/2026-12-15-ai-usage-reporting.md).
[API/runtime/rollout](../architecture/ai-usage-reporting-v1.md).
[OpenAPI](../../contracts/openapi/ai-usage.v1.yaml).
[Self-review](../reports/2026-12-15/ai-usage-review.md).
[Test evidence](../reports/2026-12-15/ai-usage-test.md).

## Gates and publication

Native Mongo and real Auth/Tenant checks validate isolation, accounting/grouping,
legacy defaults, current revocation and quota visibility. Root regression/build,
typecheck, Python style, secret/scope/diff checks recorded in test evidence.
Self-review does not replace independent production review. No real migration,
deployment, PR, remote push or main integration authorized/performed for this task.

Current AGENTS.md requires one coherent local feature commit after the gates.
Tenant action/quota contract and Chat consumer form one atomic feature: neither
is independently usable. Its commit/parent/branch/file/check evidence is recorded
after commit under ignored .test-data/ai-usage-commit-evidence.json and in the turn
result. The feature is not independently accepted or deployed by that commit.

Feature flag defaults off. Configure existing Chat-to-Tenant credential and apply
the additive Chat usage reporting index before enabling. No dependency additions.
