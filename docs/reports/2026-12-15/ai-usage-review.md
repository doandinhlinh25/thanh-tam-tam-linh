# AI usage reporting — discovery and self-review

Base fresh main `c33e144`; branch `feat/duy-tam-ai-usage-reporting-20261215`.
Direct implementation request serves as execution plan under current AGENTS.md.
No separate approval, independent reviewer or main push authorization is claimed.

## Discovery and chosen scope

Verified existing model_usage schema/writer in Chat's MongoUsageRepository and
transactional ChatService answer path; existing Chat limiter counts persisted
responses. Tenant QuotaService independently counts explicit reservations and uses
hydrated Tenant model defaults. ReportingAuthorizationService already resolves
management course scope with CourseService.canAccessCourse. These were reused;
no quota enforcement, account/membership engine or conversation privacy rewrite.

Requirement coverage: aggregate recorded questions/token counts with UTC date,
course/model filters and all four groupings; totals plus bounded pagination;
manager-only current remaining quota with explicit dual-ledger provenance;
lecturer course isolation, session/role revocation rechecks, default-off flag,
additive index, API/examples/gateway/CI support. No frontend source changes.

Historical limit/per-course/model quota data is absent; no fabricated remaining
values were introduced. Current tenant-wide remaining is returned separately from
the selected report window, with nullable disabled-limiter semantics and explicit
capability flags. Missing/malformed recorded tokens expose quality counts.

## Confirmed implementation defects corrected

1. **Medium — legacy quota defaults**, Tenant currentUsageQuota. A lean raw Tenant
   read skipped schema defaults for legacy documents without a quota object,
   returning503 even though existing QuotaService treats them with default100.
   Real Auth/Tenant/Mongo integration reproduced503 instead of200. The helper now
   uses the same hydrated model semantics as QuotaService. Tests check default100,
   a changed explicit limit42 and consumed7/remaining35; no fixture was altered
   to hide the missing legacy fields.
2. Style gates initially reported Python context/ISO formatting issues. They were
   corrected; Ruff on the six new Python files passes. No runtime behavior was
   weakened to satisfy a test.

## Review result

Reviewed tracked and new-file diff against the planned whitelist. New service
code is limited to Chat aggregation/scope/controller and Tenant's read-only quota
adapter plus action allowlist. Existing APIs, limiter behavior and frontend remain
unchanged. Tests exercise literal model filters, cutoff/UTC grouping, no private
scope/content leakage, no lecturer global quota, overflow/no partial success,
current revocation, scope changes and separate ledger provenance.

No further confirmed feature defect found in this self-review. No independent
review approval is claimed. **APPROVE WITH CONDITIONS** for local feature commit;
remote publication and real production acceptance remain separate. Final test
commands/results and commit evidence are recorded in the handoff/test report.

Remaining limitations: counters reflect recorded persisted course-chat responses,
not provider billing/all HTTP attempts/evaluations; historical missing tokens
cannot be recovered; quota sources are not synchronized by this feature; current
scope can exclude deleted courses from report totals while quotas still count
their prior usage; final checks do not lock cross-service state; large queries can
time out without partial output. Rollout/index/configuration checks remain.
