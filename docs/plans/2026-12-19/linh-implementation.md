# Linh implementation
Task ID 2026-12-19-linh-implementation
Status: APPROVED (by user authorization, 2026-12-19)

## 1. Objective and background
Implement available stages from CODEX_LINH_IMPLEMENTATION.md §§1–7. See [handoff](../../handoffs/2026-12-19-linh-implementation.md) and linked brainstorm.

## 2. Scope and non-goals
Document and Retrieval only, no remote changes, Chat edits, real migrations or new paid calls.

## 3. Current-state findings
Baseline cbfc1fff. ExtractionCommitService records EXTRACTED, ChunkingService is opt-in. Document v1 is pending, document-operations v1 has no course delete. Retrieval main.py blocks implicit provider activation.

## 4. Proposed design
Use current snapshot, chunker and authorization boundaries. Fail closed at unapproved contracts. Keep evaluation drafts separate from pinned data.

## 5. Files and components affected
Document services/extraction/impl, services/business/IngestionLifecycleService, matching tests, DurableUploadExtractionIntegrationTest, README and env example. Retrieval app/main.py, clients/document_provider.py, health and retrieval routes, tests, evaluation and service docs. Existing core/config.py already validates the necessary settings. D05 migration 002 and worker only with original source.

## 6. Ordered implementation tasks
1. Check D05 refs and profile, port only if available. Verify named Maven tests from the backlog.
2. Bind committed pages to D04 in a read-only snapshot. Verify deterministic retry and invalid evidence via Maven.
3. Test and prevent stale lifecycle writes. Gate delete API on Document/Tenant approval.
4. Check provider OpenAPI before any controller work.
5. Exercise existing HTTP client through startup and cleanup in isolated tests. Keep default closed. Verify pytest and Ruff.
6. Run validator, synthetic runner, test ACL and split boundaries. Prepare review examples without modifying approved data.
7. Record checks and blockers in handoff. Serial work on codex/linh-ingestion-retrieval with project cook, test and review skills.

## 7. Dependencies and prerequisites
Java 21, local replica set, locked Python dependencies. D05 branch, approved index profile, contract decisions and live stack required for full E2E.

## 8. Testing and verification strategy
AC1 Maven D05 tests and live provider evidence. AC2 Maven replica-set page-to-chunk and regression tests. AC3 lifecycle race and scoped delete tests. AC4 approved provider contract and ACL E2E. AC5 pytest HTTP lifecycle, revocation, invalid data, timeouts and readiness. AC6 evaluation.dataset.validator, evaluation.cli and pytest. AC7 Git whitelist, secret scan, diff check and evidence.

## 9. Risks and mitigations
Do CPU work outside transactions, preserve recovery, require revalidation at activation. Keep test HTTP traffic local and credentials synthetic.

## 10. Acceptance criteria
AC1 complete index only. AC2 no mixed pages. AC3 no resurrection. AC4 filtered authorized candidates. AC5 closed on errors. AC6 isolated labels and ACL checks. AC7 report limitations.

## 11. Rollback or recovery
Leave disabled flags off. Revert individual commits through normal review if needed. No data migration planned without source.

## 12. Completion checklist
Record implemented and blocked items, test evidence, review conditions and handoff before delivery.
