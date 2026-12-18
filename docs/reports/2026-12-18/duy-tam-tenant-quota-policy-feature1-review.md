# Tenant quota policy feature 1 independent review

Read-only review of actual diff and untracked policy/history/period helpers and Mongo integration test in the tenant-quota-policy worktree, base b9139ef. No implementation changes or test executions by reviewer.

Decision: fix the two issues below before treating feature 1 as accepted for its coherent commit. Runtime results supplied by parent are not independently reproduced here.

## Required corrections

1. createTenant accepts ownerId plus explicit plan/quota without createdBy and then skips recordActivity. updateTenant now rejects missing audit actors for equivalent policy mutations, but create remains a direct-service audit escape. The HTTP controller supplies a server actor, so this is not an HTTP authorization finding; it is a service-contract/audit integrity gap. Require a valid creation actor and audit in the same transaction, or define an explicitly authorized actor derivation and test it. A failed audit must roll back tenant and owner membership.

2. effectiveQuota rejects null quota but accepts malformed primitives/arrays as if all fields were absent. A persisted quota string, number or empty array silently falls back to plan defaults, contradicting fail-closed invalid-policy behavior. Reject non-object/array policy values and test raw persisted malformed records. Keep undefined as genuinely missing, and zero as an explicit value.

## Reviewed behavior that is sound

- Admin update reads actual stored quota after the serialized tenant revision write, avoiding Mongoose-filled defaults when classifying legacy overrides. Explicit marker/overrides support plan upgrades while legacy stored values remain conservative overrides.
- Seat reductions count active, nondeleted memberships and live pending invitations. Add/invite paths use the same seat definition. Invitation acceptance first transitions its own invitation, then counts remaining pending reservations, avoiding double-counting. Resend delegates to the checked createInvitation path.
- Course cap zero rejects creation. Reasons and public quota metadata extend the error shape without arbitrary exception exposure.
- Every effective storage decrease, including resets and plan transitions, is rejected before saving. There is no new byte ledger or cross-service usage read. Returning zero bytes from Tenant remains a policy-only boundary: current Document rejects it as unavailable, as documented in the early design review.
- History proof covers both UTC dates intersecting the Vietnam day and verifies count equality plus receipt date/time consistency. Reduction guard compares current-day tenant total and largest per-user total. Timestamp helper handles Vietnam midnight and rollover.
- Pending, course, storage and receipt checks occur in the same admin Mongo transaction as revision/quota/audit changes; withTenant mutations share the tenant revision serialization point.

## Follow-up acceptance checks

Add real concurrent admin/member/course tests and forced-audit-failure rollback before final acceptance, as parent plans. Add current-day reduction history tests covering both UTC buckets and contradictory evidence. History proof currently validates receipt timestamp/date types but not user/course identity; validate these before using it to seed per-user counters in feature 2. Read legacy daily_usage evidence without Mongoose default synthesis so a malformed stored row missing chatCount is not silently treated as valid zero.

Clarify reset combined with downgrade: current implementation retains all effective quotas even when resetQuotaOverrides=true in that same request. If downgrade preservation is intended to override an explicit reset, document/test that precedence. Otherwise apply explicit reset semantics consistently while retaining usage/storage fences.

The actual feature is still uncommitted, frontend untouched in the reviewed diff. Final scope pin, contract, full tests and fresh candidate CI belong to subsequent acceptance review.

## Re-review after corrections

Decision updated: both required corrections are resolved; no remaining blocker for the feature 1 local commit, subject to the running regression and current typecheck succeeding. This approval is not permission to skip final feature 2/contract/scope/remote CI review.

createTenant now rejects absent or invalid createdBy before creating any records. New native tests force audit rejection and verify both the tenant and its owner membership roll back. A separate audit rejection test verifies quota and tenant revision rollback on update. effectiveQuota now rejects null, primitive and array policy values; tests cover helper rejection plus raw corrupt database quota through the detail reader. List/detail readers normalize genuinely missing fields using plan defaults.

Explicit reset now takes precedence over implicit downgrade preservation while the usage/storage fences still apply. Implicit downgrade retains current quotas. History proof reads raw daily aggregates, rejects malformed chatCount, and validates receipt identity/date/timestamp/policy types before aggregation. Final-seat concurrent membership test verifies exactly one success and one quota rejection, with exactly one audit.

Independent apps/web comparison against b9139ef passes. Test bodies were inspected; the parent's reported native nine-test pass was not independently rerun by this reviewer. Feature 2 must add the planned history/midnight/counter/retention tests before final rollout acceptance.

## Final feature 1 gate/contract/wiring review

No blocker for the coherent local feature 1 commit after the pending typecheck passes. Root npm test preserves every existing command and appends the real Mongo quota-policy integration suite sequentially. Activity OpenAPI adds only tenant:quota:update, matching the new allowed application action; no prior enum value or assertion is removed. Policy object validation additionally rejects Date/BSON objects.

Scope gate adds exactly seven task paths below protected cases, changes only the reviewed TenantService SEC01 pin to 060e5d6e1407729c766c1e6b06653afc1b4a6f8b, and retains all other protected pins/checks and D03 fallback. Actual scope hash bbf6832c8039be3b5b556f10bfa6ce146f694795 matches auth workflow. D03 helper and frontend compare equal to base. No production migration performed.

Feature 2 readiness must inspect the actual TTL index options, not its name alone, and must not automatically create the retention index at application startup. Coordinated old-writer shutdown and verified receipt readiness remain rollout prerequisites. This follow-up does not block the isolated local feature 1 commit.
