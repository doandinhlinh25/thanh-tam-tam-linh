# Plan: runtime exact-source final authority
Status: APPROVED by direct user implementation request. Baseline main2f9c59f; branch feat/duy-tam-chat-final-authority-20261222.

## 1. Objective
Recheck every source exposed to the LLM immediately before releasing a grounded answer.
## 2. Scope
Chat adapter/lifecycle/config/pipeline source identity; additive internal Document verification endpoint/service; tests, contract/examples/docs. Frontend, Tenant membership/CourseService, Retrieval ranking and Auth contracts unchanged. Local commit only; no new push/merge request for this feature.
## 3. Verified findings
Chat final_authority.py defines Protocol only; main.py installs None. Pipeline gates after inference/usage recording. Retrieval emits request-bound ev1 identities and chunk metadata. Document CourseVectorSearch already owns Mongo publication state and IDelegatedCourseAuthorizationGateway; no exact-source endpoint exists. Fresh worktree clean.
## 4. Design
Add bounded Document POST /internal/v1/documents/verify-sources with dedicated CHAT_TO_DOCUMENT_SERVICE_TOKEN and opaque actor proof. Chat obtains a fresh request-local proof with existing issue/use/revoke lifecycle, forwards no browser cookie to Document, and validates exact correlated response. Request includes document/version/chunk/pages/index/evidence and SHA256 of source text (no raw content). Document checks live Tenant authorization before and after snapshot reads, current published course document/generation and exact vector payload text hash/pages. Deny any missing/stale/private source; dependency failure never permits release. Enable through existing CHAT_REQUIRE_FINAL_AUTHORITY flag with startup config validation; default remains off for coordinated rollout.
## 5. Files
Chat integrations/final_authority.py, new document_final_authority.py, auth_actor_delegation/lifecycle.py (optional cleanup deadline, default unchanged), ai/pipeline.py, main.py, core/config.py, .env.example, README; new unit/component tests. Document new CurrentSourceVerifier.java in services/extraction/impl and SourceVerificationController.java in controller, .env.example, README, tests. New contracts/openapi/document-source-verification.v1.yaml and examples JSON. Plan/handoff/test/review reports.
## 6. Tasks
T1 contract and Document authority+snapshot verifier, native Mongo/HTTP tests. T2 bounded Chat adapter with fresh delegation, canonical identity/strict response verification, unit fault/cancellation tests. T3 runtime ownership/config/pipeline wiring and component/lifecycle regression. T4 docs/test/review/scope/secret/whitespace checks; one atomic local feature commit as both sides depend on this contract. No parallel implementation; independent read-only review.
## 7. Prerequisites
Reuse installed Java21/Maven, Python pytest and native Mongo fixture. No new libraries/schema/index migrations. Dedicated service credential supplied outside Git, never actual secret in source.
## 8. Verification
Run relevant Python tests and full Chat suite (pytest), lint for changed Python, Java verifier/controller/native Mongo tests and Maven regression as feasible. Unit tests cover current/missing/modified versions/chunks/text, actor/tenant/course/session revocation, proof cleanup, correlation, malformed/oversized/redirect/timeout, cancellation. ACs map to these tests. Docker/deployed E2E not claimed when unavailable.
## 9. Risks
Bounded check is a point-in-time authority decision, not a cross-service transaction with final network delivery. No cached allow or cookie forwarding. Same-version reprocessing covered by text hash+active generation. Deadline includes issue/use/revoke; cleanup remains bounded. Default-off avoids breaking existing environment before Document rollout.
## 10. Acceptance
AC1 runtime flag creates/closes actual adapter; invalid enabled config fails startup. AC2 exact all-source binding and live authorization, no new membership implementation. AC3 revoked/deleted/stale source never releases answer. AC4 dependency/credential/response faults fail closed, cancellation preserved and proof revoked. AC5 no frontend or unrelated runtime edits; tests/review/evidence recorded.
## 11. Recovery
Disable flag only as explicit operator rollback to former behavior; keep fail-closed enabled during healthy rollout. Revert isolated feature commit if needed. No data migration.
## 12. Completion
Record tests, independent review, fixture limits, feature commit/parent/files in reports and ignored external evidence. No production deployment, push or merge.

Necessary CI integration: existing Auth dependency scope pins reject changed Chat files and new Document/contract files. Add exact reviewed snapshots (17 file hashes) with fallback preserving all previously approved baselines, and update the reviewed workflow gate pin. No wildcard extension or test suppression. Independent review and actual positive/negative scope gate checks required.

Complete: AC1–AC5 verified locally; independent review APPROVE; tests/limits recorded in matching reports and handoff. One local atomic commit only; no push/merge.


## Authorized PR integration follow-up
User requested push, PR, review, CI fixes and merge after all checks pass. Rebased cleanly onto fresh main `2babb357fda2198b33a76da18d900f7b1e832adc` (incoming go/no-go docs and sandbox Mongo key initialization only); all feature runtime content unchanged. Post-rebase targeted Python124PASS, sandbox/candidate config9PASS, pinned Ruff0.17.1 check/format all244filesPASS. Actual Git Bash scope gate and diff whitespace checks PASS. Frontend/Auth/Tenant/Retrieval/sandbox runtime diffs against new main are empty. Windows local gate bytes normalized LF without changing Git content; CI canonical blob pin remains unchanged. Independent re-review completed; remote CI on the published head remains required before merge. Preserve default-off rollout flag; merge is not production activation.
