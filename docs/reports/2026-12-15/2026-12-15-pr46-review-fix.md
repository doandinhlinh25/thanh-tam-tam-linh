# PR46 review and index readiness fix

User authorized push/PR, review and fixes on the same feature branch; no merge.
Initial PR46 head92619ff, base main1631873. Same-session self-review, not an
independent approval. Frontend and unrelated branches unchanged.

## Confirmed defect: Medium

scripts/activity-audit-migrate.mjs checked only index name/key/unique. A named
index could be hidden (unavailable to the query planner) or partial (not covering
all activity rows) while migration still reported ready. That contradicted the
index readiness contract and could cause avoidable bounded-query timeouts.

Reproduction on disposable Mongo: hide activity_actor_time, expect migration to
reject. Before fix the test failed with Missing expected rejection. Correction
rejects hidden, sparse, partial, TTL and non-simple collation variants as well as
key/uniqueness mismatch. Migration does not drop, modify or unhide existing
production indexes. Native regression covers both hidden and partial variants,
restoring the test fixture index after each case. No real database was changed.

## Validation

After correction, npm run test:activity passes3 unit/contract plus3 native
Auth/Tenant/Mongo tests. npm run typecheck passes. Full npm test/build rerun
completed:137 passed, zero failures. Evidence:.test-data/activity-pr-review-node.log.
Java/Python service source remains unchanged.

Review also rechecked current tenant/actor boundaries, source projections,
time/literal filters, export bounds and CSV safety, transactional writers,
post-read revocation and CORS startup ordering. No further confirmed feature
defect identified after the index fix. Operational conditions and Tenant-only
source coverage remain explicit; this is not universal activity federation.

## Initial-head remote CI observations

- Gateway success: Actions49492051074.
- Auth: Node/build/typecheck phases passed; Java dependency resolution failed
  with Maven Central HTTP429 fetching Spring Boot parent3.5.16 (Actions49492051013).
  Java tests did not run in that failed dependency phase.
- Operations: unchanged test/tenant-course.integration.ts:386-391 failed the
  slow-body/timeout reason-code assertion: AUTH_RESPONSE_INVALID vs expected
  AUTH_SERVICE_UNAVAILABLE (Actions49492051041). Source blame attributes this
  test to Thanh-xyz509dc738; the test and its public Tenant/Course service/helper
  files have no PR diff from1631873. Same-head Auth Node regression passed.
  This is reported as an existing test/boundary concern, not an audit authorization
  bypass or a fixed issue. No unrelated source or tests were changed/bypassed.

New-head CI must be checked independently after pushing this correction. Do not
claim overall CI green from local checks or the initial Gateway result. Keep
reads disabled pending indexes/DB grants/real Gateway acceptance and independent
review. No production migration, deployment or merge.
