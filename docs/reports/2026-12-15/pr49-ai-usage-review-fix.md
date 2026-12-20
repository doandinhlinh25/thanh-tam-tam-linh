# PR #49 — review, fixes and re-review

PR: https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/49 into main.
Original head: `990137b6dfa65c3226060e25f34c5edcda0fcadc`; base main `c33e144`.
User authorized push, PR, review and same-branch fixes, not merge/deployment.

## Confirmed defect family1 — Medium, fixed

Location: Chat UsageReportService query scope/model filtering.

Mongo query equality/in predicates match array elements. A malformed legacy model
array containing model-a was counted in an exact model-a report; scalar tenant
and course selectors also admitted legacy array fields containing an allowed ID.
This produced incorrect totals and could attribute malformed multi-scope data to
the selected scope. Canonical writer IDs are scalar, but the report must not
reinterpret malformed legacy rows as authoritative scalar scope.

Native Mongo/API tests reproduced requestCount2 instead of1 for a scalar model
filter and for tenant/course array cases. Filtering now additionally checks BSON
types through aggregation expressions: scalar tenant/course strings and BSON date
are required; a named-model filter additionally requires a scalar string model.
Invalid model arrays remain in the unfiltered unknown-model group when scope is
valid. Invalid scope/date arrays are excluded. Current Chat quota count_since
semantics and all write/enforcement paths remain unchanged.

## Confirmed defect family2 — Low, fixed

Location: Chat usage_scope upstream role validation.

A list/dictionary role in a malformed Tenant success response reached set
membership before a string type check. It raised unhandled TypeError/HTTP500
instead of the contracted sanitized502 DEPENDENCY_RESPONSE_INVALID. No successful
authorization or data-release bypass was reproduced. An explicit string guard
now runs before the role allowlist. Both object and array role regressions pass.

## Evidence and final re-review

- First focused reproduction:3 failures (model array and two malformed roles).
- Expanded source-scope reproduction:2 failures (tenant/course arrays).
- Final full native Mongo Chat regression after all guards:
  `node .test-data/ai-usage-native.cjs tests/unit tests/contract tests/integration`
  — **580 passed, 2 existing skips**, one existing deprecation warning,48.93s.
- Final feature suite has22 native cases, plus the existing dedicated contract
  test included in the full count. New date-array regression is included.
- Ruff on changed Python files passed; whitespace/scope/secret gates checked.
- Node/Tenant/build/typecheck and Java source were not changed by these fixes;
  earlier verified131 Node tests,7 Operations checks and88 Java tests (1 skip)
  remain the implementation baseline. Remote CI must verify the final pushed head.

Re-read actual fix diff and base-to-head report/data/authorization contract,
transaction/quota sources, gateway and additive migration. No additional
confirmed feature defect identified in this self-review. Frontend and other
authors' branches remain unchanged. No independent human approval claimed.

**APPROVE WITH CONDITIONS** for subsequent feature review/publication. The default
off flag, current-only dual-ledger quota semantics, absent historical/course/model
limits, real Gateway/Chat/Tenant acceptance and representative data-size/grant/
index validation remain rollout conditions. No live migration or merge performed.
Exact final-head CI statuses and links are recorded in the PR body.
