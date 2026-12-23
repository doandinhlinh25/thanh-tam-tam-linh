# Independent review: runtime exact-source final authority

Decision: APPROVE for the scoped backend implementation, with default-off coordinated rollout. This is an independent agent review, not deployed end-to-end acceptance or production approval.

Reviewer: independent read-only agent. Worktree D:/SoftwareEngeering/duy-tam-chat-final-authority; branch feat/duy-tam-chat-final-authority-20261222; baseline main 2f9c59f. Reviewed tracked changes and new source/tests/contract against AGENTS.md, review skill and approved plan. No implementation files changed by reviewer.

## Findings

No unresolved confirmed defects.

Two findings were identified during review and corrected by the implementation owner:

- Medium, confirmed defect, resolved: the adapter's outer timeout originally allowed the shared shielded proof cleanup to consume a separate five seconds beyond the final-authority deadline. The final code passes an absolute cleanup deadline through the shared lifecycle helper, reserves part of the same budget for revocation, and bounds issue/use to the earlier operation deadline. Existing callers retain their prior default behavior. Slow-revoke, stalled-response and cancellation regressions pass.
- Low, confirmed contract defect, resolved: success data originally combined the closed Request schema with an additional allowed field via allOf, making valid runtime responses fail schema validation. The final explicit closed response schema declares all correlated request fields plus allowed.

## Acceptance coverage

| Criterion | Assessment |
| --- | --- |
| AC1 runtime wiring/configuration | PASS: enabled flag constructs/owns/closes actual adapter; enabled URL/token validation rejects invalid configuration; disabled default preserved. |
| AC2 exact all-source binding/live authorization | PASS: pipeline supplies every selected candidate's document/version/evidence/chunk/pages/index and exact UTF8 text SHA256. Chat verifies request-bound canonical evidence identity and exact ordered success echo. Document reuses existing delegated Tenant gateway and compares verified actor/scope/expiry. |
| AC3 revoked/deleted/stale sources | PASS: two delegated checks and two current Mongo snapshots; filters cover tenant/course/current version, COURSE visibility, COMPLETED/READY state, active publication generation/profile, exact chunk pages/text hash. Native tests mutate/delete sources between checks and reject them. |
| AC4 dependency/protocol/cancellation | PASS within bounded best-effort cleanup: malformed/duplicate/oversized/mismatched replies and dependency faults cannot allow release; redirects disabled; cancellation propagated. Known proof cleanup has reserved time and one hard deadline. Failed remote cleanup or issue without a returned reference relies on existing Auth TTL; no guaranteed revocation during an Auth outage is claimed. |
| AC5 scope/evidence | PASS: additive backend endpoint/adapter/lifecycle helper, tests, contract and documentation. No frontend, ranking, membership implementation, schema/index migration or production action. |

## Evidence assessed

- Reviewer independently ran final adapter, actor-delegation unit/integration and final-authority setting tests: 68 passed in 7.68s. Interpreter: D:/SoftwareEngeering/duy-tam-gateway-auth-audit/.test-data/operations-venv/Scripts/python.exe; command from services/chat-service: `python -m pytest tests/unit/test_document_final_authority.py tests/unit/test_actor_delegation.py tests/integration/test_actor_delegation_client.py tests/unit/test_final_authority_setting.py -q --disable-warnings`.
- After the contract-example regression was added, reviewer reran `python -m pytest tests/unit/test_document_final_authority.py -q --disable-warnings`: 35 passed in 1.42s. Reviewed the final JSON example, explicit response schema and rollout documentation.
- Owner native targeted Java evidence, inspected: .test-data/final-authority/java-targeted.log, 15 total, zero failures/errors/skips, including real Mongo publication/snapshot tests.
- Corrected complete Chat regression, inspected: .test-data/final-authority/python-full-corrected.log, 951 passed, 2 skipped, one warning.
- Corrected complete Document regression, inspected: .test-data/final-authority/java-full-corrected.log, 276 total, zero failures/errors, 37 skipped (239 executed), BUILD SUCCESS.
- Initial full-suite failures were fixture prerequisites/configuration, not silently reported as success: Python expected replica member mismatch and missing root npm dependencies; Java replica-set name mismatch. Corrected runs above supersede those attempts.
- `git diff --check` passed during review. New implementation files remain untracked until the owner stages the isolated feature; reviewer did not stage or commit.

## CI scope integration

Reviewed the necessary .github/scripts/check-auth-scope.sh extension and matching auth-features.yml implementation pin. The prelude accepts exactly 17 named feature paths only when their indexed regular-file blobs match the reviewed hashes and their working trees are clean; existing gate cases are preserved as fallback. There is no new wildcard acceptance. Independently computed all 17 current feature blob hashes and the no-filters gate implementation hash: all match the declared snapshots and workflow pin. Positive/negative staged gate execution and root gate regression remain owner pre-commit checks; no staging was done by reviewer.

The native new-source fixture cleanup is limited to its generated document ID and associated vector rows. This avoids polluting unrelated global readiness fixtures and does not remove assertions.

## Remaining operational limits

Authority is a point-in-time decision, not a transaction spanning Tenant, Mongo and final answer delivery. Changes after the final check remain an unavoidable cross-service window. Live deployed Auth/Tenant/Chat/Document rollout E2E is not claimed by HTTP mocks and native Mongo tests. Keep the flag off until both services and their dedicated credential are coordinated; run deployment validation before enabling. No cached allow decision, browser cookie forwarding to Document, new membership authority or frontend change was found.

The 37 Java and two Python skips remain disclosed; the newly added Java verifier/controller coverage was executed without skips. No push, merge, deployment or independent human acceptance is performed by this review.

## Post-rebase independent review

Decision remains APPROVE for the feature diff at 6e290b0, rebased onto main 2babb357fda2198b33a76da18d900f7b1e832adc. The user's subsequent authorization includes PR/push, CI remediation and merge; this review performs none of those actions. Remote required CI must succeed for the final candidate before merge.

Compared 6896ef2 (previously reviewed feature) with rebased HEAD: the only tree differences are the six incoming baseline files (five governance/staging/runbook documents and infrastructure/sandbox/compose.yaml). Compared old main 2f9c59f with new main: exactly the same six files changed. The sandbox change removes the stale temporary Mongo key before recreating it. Feature runtime, tests, contract, existing other-author changes and frontend are preserved; the feature diff against new main does not touch frontend or sandbox configuration.

All 17 exact feature content hashes and indexed regular-file hashes were independently rechecked and match the scope gate. The committed LF gate blob eb596fa2c1fd3a3997fc9307782e0d1ea41cc2fb matches the workflow pin; existing fallback gate paths remain unchanged. Windows rebase checked this shell file out as CRLF, so its local raw --no-filters worktree hash differs. The index/commit retains LF and Ubuntu CI checks that committed form. This is a local line-ending verification distinction, not a relaxed gate or changed implementation.

Reviewer reran after rebase, using the same interpreter and four targeted test paths listed above: 69 passed in 6.66s, including the new contract example regression, final adapter, shared delegation unit/integration and final-authority configuration coverage. git diff --check against the new main passed. The 951-pass Python and 276-total Java full-suite results above are pre-rebase evidence; they were not independently rerun in full after rebase. Owner's sandbox configuration rerun and remote candidate CI are separate integration evidence and must be recorded with their actual results. No new source defect or scope issue was found.

Subsequent local evidence inspected: rebased-python-targeted.log records 124 passes in 7.34s; rebased-config-tests.log records zero failures/skips for the sandbox configuration rerun (owner reports nine tests); ruff-check.log reports all checks passed; ruff-format.log reports 244 files already formatted. The owner reports actual Bash scope gate PASS. The owner restored the local shell file to LF, and reviewer rechecked its raw worktree hash now also equals eb596fa2c1fd3a3997fc9307782e0d1ea41cc2fb; normalized git diff for the gate remains empty. Local APPROVE stands, subject to required remote CI before merge.
