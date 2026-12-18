# Handoff: 2026-12-15-d03-incremental-main

## Task

- Task ID: `2026-12-15-d03-incremental-main`
- Original request: Continue D03 v5.1 autonomously; integrate each complete, independently safe feature with one commit to freshly fetched main, verify remote and CI, preserve D03 partial status, and update workflow governance to remove per-stage waits.
- Branch / worktree: `integrate/d03-final-20261214` at `acd400bdbd49af19109c9f69d93205cfe7ab6b47` at this update, `C:/Users/User/MyProjects/tttl-workspace/worktrees/tttl-d03-final`.
- Owner(s): Codex.

## Approved decisions

| Date | Decision | Approved by | Source |
|---|---|---|---|
| 2026-12-15 | Automatically complete all authorized workflow stages and push eligible features non-force to main; preserve mandatory test, independent review, security and branch protection gates. | User / Leader | GLOBAL EXECUTION / v5.2 in current conversation |
| 2026-12-15 | D03 acceptance baseline uses reconstructed v5.1 gate definitions while retaining missing historical provenance and stricter approved controls. | User / Leader | GLOBAL EXECUTION / v5.2 in current conversation; `docs/reports/d03-acceptance-baseline-v51.md` |

## Stage log

### Workspace and remote verification — 2026-12-15 — Codex

- Status: `DONE`
- Inputs read: Git worktree/branch/common-dir status; v5.1 acceptance baseline and matrix; D03 evidence report; cook/test/review skills; current GitHub main ref and protection response.
- Completed work and evidence: Correct D03 worktree exists at the requested path, branch `integrate/d03-final-20261214`. Latest `git fetch origin main` and `git ls-remote origin refs/heads/main` both verify main at `163187336fd7d7569cd1d51d1012b31cd0677ce9`. GitHub ruleset `Protect main` requires a PR and one approving review; direct push is disallowed. PR #45 is the isolated governance candidate, not D03 runtime code.
- Existing D03 evidence: reconstructed v5.1 matrix at source HEAD `44fc101` reports 60 PASS, 44 PARTIAL, 4 UNVERIFIED; each PASS row still says independent review pending. Latest full regression located in the evidence report is 246 total, 240 passed, 0 failed, 0 errors, 6 skipped on `a1a575f4cf93815d1556e544109b99a8443ba911`, not the supplied 254 PASS claim. More recent code/tests exist, so rerun is required.
- Files or modules affected: None in this stage.
- Assumptions: None.
- Open questions: Exact full regression outcome on current HEAD; complete independent review; whether repository rulesets or CI impose additional gates.
- Risks and blockers: A separate test file became modified concurrently after initial clean status. Preserve it; it is outside governance scope. Existing `d03/main-candidate` worktree is heavily staged with unrelated changes and is not reusable.
- Remaining work: Policy feature integration; establish clean candidate; classify D03 feature dependencies; current-code regression; independent review of any candidate feature; incremental main push/verification; D03 remains unaccepted.
- Recommended next skill: `$test` for runtime D03 evidence after selecting a concrete feature candidate.

### Governance policy feature — 2026-12-15 — Codex

- Status: `DONE`
- Inputs read: Current `AGENTS.md`, workflow guide and six stage skills; independent review of the exact scoped diff.
- Completed work and evidence: Commit `e67b934d5362c54ab47a2117bcb56a5d986d7c19` (`docs(governance): enable authorized continuous delivery`) changes only `AGENTS.md`, `docs/workflow/README.md`, and the scout/brainstorm/plan/cook/test/review skill docs. `git diff --check` passed. Independent review returned APPROVE after fixes to Plan/Cook authorization wording. Commit is on D03 branch and not yet on remote main.
- Files or modules affected: Eight workflow/governance documents.
- Assumptions: The policy change is a coherent standalone governance feature suitable for an isolated main candidate.
- Open questions: Candidate CI result and remote main after push.
- Risks and blockers: None identified in scoped review. Concurrent modified test files remain unstaged and excluded.
- Remaining work: Cherry-pick this policy commit into a clean candidate from current main, run candidate checks, obtain required integration review, push non-force, verify remote SHA and CI.
- Recommended next skill: Candidate integration, then verify.

### M11 evidence check — 2026-12-15 — Codex

- Status: `DONE — PARTIAL ACCEPTANCE EVIDENCE`
- Inputs read: commit `cbf362407eaa2957e0ea1030d1db87c698a76438` test diff and M11 row in `docs/reports/d03-acceptance-matrix-v51.tsv`.
- Completed work and evidence: Source commit `875bd7a93b407a45cd912100921106e5c16d9cc8` adds reviewed M11 assertions and was tested with `.\mvnw.cmd -Dtest=ExtractionCommitServiceTest test` against isolated MongoDB 7.0 replica set `d03c01`: 14 tests, 0 failures, 0 errors, 0 skipped. Matrix row M11 now maps implementation/tests and remains `PARTIAL` because cumulative transaction-size exhaustion is not covered. Evidence report: `docs/reports/2026-12-15/2026-12-15-d03-m11-test.md`.
- Files or modules affected: M11 acceptance matrix, Mongo integration evidence report, dated M11 test report.
- Independent review: Final strengthened test diff APPROVED; reviewer confirmed M11 must remain PARTIAL pending aggregate transaction-size evidence.
- Risks and blockers: Main baseline lacks D03 Mongo extraction implementation, so this is not independently integrable into main. No current full regression has been run.
- Remaining work: Keep M11 PARTIAL; continue with independent D03 runtime test/evidence gaps.
- Recommended next skill: `$test` for the next bounded recovery / Linux Redis candidates.

### Concurrent D03 test commits — 2026-12-15 — Codex

- Status: `COMMITTED; PARTLY VERIFIED`
- Source commits observed: `597c8f69f9b0ae70492f4b77b9b3669b12a43c74` adds Linux Redis ACL/publication assertions; `93510bfc25ddbcbd1980b52db465f5f13a731830` adds bounded pending-recovery polling assertions; `932cef733e468edcd488cad0f50cb7ce162cf023` adds Linux Redis restart/replay/ACK assertions. They are source-branch commits by the concurrent owner and were not authored or amended here.
- The source worktree does not have `D03_REDIS_LINUX_ROOT`; Linux Redis runtime evidence is recorded in the committed matrix and Mongo integration report against official Linux images. No Windows Redis was substituted. Bounded recovery polling was run here against the isolated D03 MongoDB/Redis fixture and the final test adjustment was independently approved.
- Current classification: Linux persistence evidence is candidate-only and deployment ACL adoption remains partial; bounded recovery poll test passes but the broader D03 runtime dependency is not on main. These commits are not candidates for main integration as isolated runtime features.

### Bounded recovery polling — 2026-12-15 — Codex

- Status: `TESTED; INDEPENDENT REVIEW APPROVED`
- Source fix commit: `336365e6a6742fd9ea4eef4a05a2fdcb186477c2` (`test(data): stabilize bounded recovery polling`), isolated to `RedisExtractionWorkerTest`.
- Targeted test: `RedisExtractionWorkerTest#pendingMissingDocumentIsReconciledAfterBoundedIdleWithoutAckOrEarlyAttempt`; MongoDB `d03c01` plus existing isolated Redis on 16393. Result: **1 test, 0 failures, 0 errors, 0 skipped**.
- Fix awaits scheduler termination before taking the delivery-count snapshot and tolerates 1–5 deliveries over the measured interval while retaining no-attempt-before-document-return and eventual single-attempt recovery assertions.
- Independent review: `APPROVE`; reviewer confirmed the race was removed and assertions still cover bounded polling and safe recovery.
- Disposition: test/evidence only; D03 worker/runtime dependency closure is not present on main, so this is not independently pushable as a runtime feature.

### Linux terminal recovery and fixture cleanup — 2026-12-15 — Codex

- Status: `TARGETED LINUX TEST PASS; INDEPENDENT REVIEW APPROVED`
- Source test commit: `afea8b3103840f3f1c90c640166d066fcd4f034c` adds Linux terminal recovery/safe ACK coverage; `9bdfcf92f4132df960592deff4f6633e2abfa43d` scopes publication response-loss checks to the source attempt. Cleanup commit `f4459c6e820eacd2d786a9e453bc5a66026568a3` drops only the UUID-scoped test Mongo database and destroys the test-owned publication-response consumer group.
- Linux test: `RedisAclPersistenceTest#linuxTerminalRecoveryAndAckRespectDurableQuarantine`, using the official Redis 8.4.4 Linux candidate via WSL and MongoDB `d03c01`: **1 test, 0 failures, 0 errors, 0 skipped**. The test observes an unconfirmed `WAITAOF`, leaves source pending, retries and confirms the deduplicated quarantine publication, then verifies lost `XACK` response handling.
- Publication response-loss class: **2 tests, 0 failures, 0 errors, 0 skipped**. Independent review approved the test scope and cleanup; Linux candidate evidence applies to the tested behavior only, not all Linux ACL gates or deployment configuration.
- A unique AOF/ACL run directory is retained under the existing candidate root. Its path and retention are recorded below; no deletion was performed.

### Linux DLQ lost-response recovery — 2026-12-15 — Codex

- Status: `TARGETED LINUX TEST PASS; INDEPENDENT REVIEW APPROVED`
- Source test commit: `f5894c517e32e2f9639bb81680cf84d39670b725` adds `RedisAclPersistenceTest#linuxDeadLetterRecoveryDeduplicatesLostWaitaofResponse`.
- Evidence: Official Redis 8.4.4 Linux candidate via WSL plus isolated MongoDB `d03c01` at `127.0.0.1:27052`: **1 test, 0 failures, 0 errors, 0 skipped**, BUILD SUCCESS (2026-12-15 13:27:18 ICT). The proxy drops the real `WAITAOF` response after the deduplicating DLQ write. First dispatch leaves the durable intent unresolved and source entry pending; after claim lease expiry, recovery confirms the intent, retains exactly one DLQ record, and leaves source pending.
- Independent review: `APPROVE`; reviewer confirmed loss/recovery, deduplication, source-pending assertions, UUID-scoped Mongo cleanup, and owned process teardown.
- Retention: UUID AOF run directory `C:/Users/User/MyProjects/tttl-workspace/d03-redis-linux-native-v52/data/f2bdb571-5a91-425a-997f-775879cc685f` retained for evidence; no cleanup performed.
- Gate impact: reconstructed T14 changes from PARTIAL to PASS. The matrix now has **102 PASS, 6 PARTIAL**. This does not establish deployment-wide Redis durability and does not make the D03 runtime dependency closure independently pushable.

### Pending recovery fairness bound — 2026-12-15 — Codex

- Status: `IMPLEMENTED; TARGETED AND FULL REGRESSION PASS; INDEPENDENT REVIEW APPROVED`
- Source commit `67ffb949d065922f908e0fedfff6b1839d415efb` freezes a pending-scan end ID so newly arriving pending entries cannot extend the current pass indefinitely; it adds a Redis-backed fairness regression. Evidence mapping commit `acd400bdbd49af19109c9f69d93205cfe7ab6b47` marks reconstructed gate H02 PASS.
- Independent review approved the cursor bounds and fairness test. `RedisExtractionWorkerTest`: **20 tests, 0 failures, 0 errors, 2 skipped**. The test verifies an older pending entry is revisited while new pending messages arrive; it does not claim a quantitative processing-latency guarantee.
- Full Document Service regression on code snapshot `acd400bdbd49af19109c9f69d93205cfe7ab6b47`: **228 tests, 0 failures, 0 errors, 16 skipped**, BUILD SUCCESS (2026-12-15 13:13:50 ICT). Linux-only tests were skipped in this run and separately exercised against the dedicated Linux candidate.
- Disposition: `COMPLETE_BUT_DEPENDENCY_BLOCKED`; D03 worker/recovery runtime dependency closure is absent from main.

### Linux pending recovery fairness — 2026-12-15 — Codex

- Status: `TARGETED LINUX TEST PASS; INDEPENDENT REVIEW APPROVED`
- Test adjustment: `RedisAclPersistenceTest#linuxPendingScanWrapsEvenWhenNewMessagesKeepArriving` now appends and delivers a new pending message on every scan iteration, then confirms the earliest message is redelivered while arrivals are still being added. The six-iteration bound makes a cursor that continually expands its upper boundary fail visibly.
- Evidence: Official Redis 8.4.4 Linux candidate via WSL, isolated ACL/AOF directory: **1 test, 0 failures, 0 errors, 0 skipped**, BUILD SUCCESS (2026-12-15 13:23:57 ICT).
- Independent review: `APPROVE`; reviewer confirmed this sequence demonstrates starvation prevention. Existing scan-bound runtime fix remains source commit `67ffb949d065922f908e0fedfff6b1839d415efb`.
- Retention: UUID AOF run directory `C:/Users/User/MyProjects/tttl-workspace/d03-redis-linux-native-v52/data/a7a776be-6f4a-456d-b643-d9250be22506` retained for evidence. The test-owned Redis process and connections stopped; no cleanup performed.
- Disposition: `COMPLETE_BUT_DEPENDENCY_BLOCKED`; Linux-specific fairness evidence strengthens H02, but D03 worker/recovery runtime dependency closure is absent from main.

### Shared-stream listener isolation — 2026-12-15 — Codex

- Status: `TARGETED TESTS PASS; INDEPENDENT REVIEW APPROVED`
- Source commit `d5319024017fe37ac2d756e0df5f633947bba8a8` filters listener tests by their intended payload; follow-up commit `78e4ebaab58f7f8935cdcea29de405689d1471a` removes unsafe stream-global deletion. Independent review approved the scoped assertions and teardown.
- Targeted evidence on the shared D03 Redis/Mongo fixtures: `listenerReservesThePreparedAttemptIdentityWithoutAck` **1/1**; `listenerReadsRedisGroupAndKeepsMessagePendingWithoutAck` **1/1**; `pendingScanWrapsEvenWhenNewMessagesKeepArriving` **1/1**. Each test destroys only its unique consumer group.
- The fairness test retains its three synthetic `payload={}` messages in the shared stream so cleanup cannot erase entries from other consumer groups. Their IDs are inventoried below.

### Document Service full regression — 2026-12-15 — Codex

- Status: `PASS ON SETTLED SNAPSHOT; EARLIER FLAKE RECORDED`
- Evidence: `docs/reports/2026-12-15/2026-12-15-d03-regression.md`. The latest full run on code snapshot `acd400bdbd49af19109c9f69d93205cfe7ab6b47` passed **228 tests, 0 failures, 0 errors, 16 skipped**. An earlier run's single early-delivery failure passed isolated rerun and did not recur in subsequent full runs.
- Linux-only Redis tests were skipped in the full run because the Linux root variable was unset; the targeted terminal recovery Linux test passed separately on Redis 8.4.4 via WSL.

### Current matrix and integration status — 2026-12-15 — Codex

- Reconstructed v5.1 matrix currently counts **102 PASS, 6 PARTIAL** (108 rows). This is reconstructed evidence, not recovered historical gate definitions or D03 package acceptance.
- Latest full Document Service regression on code snapshot `acd400bdbd49af19109c9f69d93205cfe7ab6b47`: **228 tests, 0 failures, 0 errors, 16 skipped**, BUILD SUCCESS. An earlier run had one intermittent early-delivery failure; its isolated rerun and subsequent full runs passed. Linux-only tests were separately exercised with the official candidate.
- Latest verified `origin/main`: `163187336fd7d7569cd1d51d1012b31cd0677ce9`.
- Governance candidate PR #45 (`353cc1a3c6c34639ebddbe57ecc055ad63e1abd7`) remains OPEN. Checks `auth-features`, `operations`, and `gateway-auth` pass; required GitHub human approval is still outstanding (`REVIEW_REQUIRED`). Branch protection forbids direct main push or bypass.
- No D03 runtime feature has been shown to have its complete dependency closure on main. Do not push the integration branch wholesale or report a runtime feature push. The latest full regression passed on code snapshot `acd400b`; Linux candidate tests were run separately.

| Priority feature | Classification | Evidence / blocker |
|---|---|---|
| PDF extraction | `COMPLETE_BUT_DEPENDENCY_BLOCKED` | T03/T04 PASS; extractor and document-service runtime dependency closure is absent from main. |
| MongoDB extracted pages | `TEST_EVIDENCE_INCOMPLETE` | M11 PARTIAL: BSON rollback tests pass; cumulative transaction-size exhaustion/operational ceiling is not verified. |
| Durable registration | `COMPLETE_BUT_DEPENDENCY_BLOCKED` | T01 and M02/M03 PASS; relies on D03 MongoDB schema/runtime changes not on main. |
| Attempt authority | `COMPLETE_BUT_DEPENDENCY_BLOCKED` | M09 PASS; tied to D03 ingestion ledger and worker runtime. |
| Reservation and fencing | `COMPLETE_BUT_DEPENDENCY_BLOCKED` | M05/M09 and lifecycle race evidence PASS; dependency closure not on main. |
| Redis publication | `TEST_EVIDENCE_INCOMPLETE` | P02/P17 PARTIAL; candidate fix passes Linux persistence checks, but fsync loss window and deployed sandbox adoption remain open. |
| Pending recovery | `COMPLETE_BUT_DEPENDENCY_BLOCKED` | H01–H07 PASS; bounded Redis cursor pass and growing-pending test pass; runtime dependency closure is not on main. |
| Automatic retry | `COMPLETE_BUT_DEPENDENCY_BLOCKED` | T11/T21/T24 PASS; runtime closure depends on D03 worker/publication code. |
| Durable terminal decision | `COMPLETE_BUT_DEPENDENCY_BLOCKED` | T12/P19 PASS; T14 Linux DLQ lost-response recovery and dedup now PASS. |
| Quarantine | `TEST_EVIDENCE_INCOMPLETE` | Linux recovery and safe ACK passed; ACL04/P17 leave worker terminal-role and fsync loss-window evidence open. |
| DLQ | `TEST_EVIDENCE_INCOMPLETE` | T13 PASS but terminal publication uncertainty and actual D03 end-to-end Linux recovery remain incomplete. |
| Safe ACK | `COMPLETE_BUT_DEPENDENCY_BLOCKED` | ACL14/P19 and the Linux targeted test pass for the tested path; D03 runtime dependency closure is absent from main. |
| HTTP upload integration | `IMPLEMENTATION_INCOMPLETE` | M13/M14 PARTIAL; tests use upstream authorization stub; deployed Gateway/OPA integration is missing. |
| Lifecycle reconciliation | `COMPLETE_BUT_DEPENDENCY_BLOCKED` | T20/T22 and M05 PASS; D03 runtime dependencies prevent independent extraction to main. |
| Redis ACL/AOF | `TEST_EVIDENCE_INCOMPLETE` | Linux candidate verifies replay/rewrite and terminal recovery, but P02/P17 are PARTIAL and deployed ACL configuration adoption is unverified. |
| MongoDB multi-node failover | `COMPLETE_BUT_DEPENDENCY_BLOCKED` | M16 PASS on three-node primary stepdown; D03 Mongo runtime closure is not on main. |

These classifications describe feature evidence and integration closure only. They do not constitute D03 acceptance; reconstructed gate IDs retain missing historical provenance.

Upload integration remains blocked on the real Gateway/OPA contract. The implemented controller path is `/api/v1/courses/{courseId}/documents`; Kong currently exposes course-document reads/reprocess and a separate `/api/v1/personal-documents` route, while the Rego policy defaults to deny-all and the OpenAPI common contract has no paths. No allow policy or public route was invented.

## Resource Inventory

| RESOURCE_ID | TASK_ID | RESOURCE_TYPE | OWNER | PURPOSE | PATH | SOURCE | BRANCH | BASELINE_SHA | CREATED_AT | STATUS | SHARED_USAGE | RETENTION | CLEANUP_CONDITION | VERIFICATION | RECOVERY_METHOD |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 2026-12-15-d03-incremental-main-policy-candidate | 2026-12-15-d03-incremental-main | Git worktree + branch | Codex | Isolated, clean main candidate for governance feature review and push | `C:/Users/User/MyProjects/tttl-workspace/worktrees/tttl-2026-12-15-d03-policy-candidate` | `origin/main` at `163187336fd7d7569cd1d51d1012b31cd0677ce9`; policy source commit `e67b934d5362c54ab47a2117bcb56a5d986d7c19` | `2026-12-15/d03-policy-candidate` | `163187336fd7d7569cd1d51d1012b31cd0677ce9` | `2026-12-15T05:13:01Z` | `KEEP` | None | Until remote verification and candidate handoff | Cleanup assessment after verified push; deletion needs separate specific approval | Git status, ancestry, candidate tests and remote SHA to be recorded | Original policy commit remains on D03 integration branch; recreate candidate from verified main if needed |
| 2026-12-15-d03-incremental-main-m11-validation | 2026-12-15-d03-incremental-main | Git worktree + branch | Codex | Isolate and verify newly committed M11 BSON/transaction-boundary tests | `C:/Users/User/MyProjects/tttl-workspace/worktrees/tttl-2026-12-15-d03-m11-review` | D03 branch commit `cbf362407eaa2957e0ea1030d1db87c698a76438` | `2026-12-15/d03-m11-review` | `cbf362407eaa2957e0ea1030d1db87c698a76438` | `2026-12-15T05:20:31Z` | `KEEP` | None | Retain until targeted test and review complete; then cleanup assessment | Git status, test log and test report to be recorded | Recreate from source branch commit `cbf362407eaa2957e0ea1030d1db87c698a76438` |
| 2026-12-15-d03-incremental-main-m11-fixtures | 2026-12-15-d03-incremental-main | Generated test data | Codex | Synthetic UUID MongoDB records created by M11 boundary tests | `d03-c01-mongo / d03_pages_fixture` (loopback only) | `ExtractionCommitServiceTest` on `cbf362407eaa2957e0ea1030d1db87c698a76438` | `2026-12-15/d03-m11-review` | `cbf362407eaa2957e0ea1030d1db87c698a76438` | `2026-12-15T05:21:20Z` | `SHARED_IN_USE` | Existing D03 sandbox tests may use this fixture | Retain synthetic fixture records pending approved cleanup | No deletion authorized; verify by unique UUID scope in test output only | Existing sandbox container is isolated from production; no data recovery needed for synthetic records |
| 2026-12-15-d03-linux-terminal-aof-run | 2026-12-15-d03-incremental-main | Generated Redis AOF/ACL test data | Codex | Preserve the Linux quarantine/recovery test's generated ACL and AOF files for review | `C:/Users/User/MyProjects/tttl-workspace/d03-redis-linux-native-v52/data/723718e5-1639-49c9-bde6-d1eb75e781e5` | `RedisAclPersistenceTest#linuxTerminalRecoveryAndAckRespectDurableQuarantine` on `afea8b3103840f3f1c90c640166d066fcd4f034c` | `integrate/d03-final-20261214` | `163187336fd7d7569cd1d51d1012b31cd0677ce9` | `2026-12-15T06:04:01Z` | `KEEP` | Shared Linux Redis candidate root; one candidate process during test only | Retain pending review and cleanup assessment | Cleanup requires specific approval; test-created ACL contains only ephemeral hashed passwords | `redis.log`, `users.acl`, and `appendonlydir` exist; test process stopped; integrity may be checked without altering files | Recreate using the recorded test and source commit; candidate root manifest retained |
| 2026-12-15-d03-linux-dlq-aof-run | 2026-12-15-d03-incremental-main | Generated Redis AOF/ACL test data | Codex | Preserve the Linux DLQ lost-WAITAOF recovery test's generated ACL and AOF files | `C:/Users/User/MyProjects/tttl-workspace/d03-redis-linux-native-v52/data/f2bdb571-5a91-425a-997f-775879cc685f` | `RedisAclPersistenceTest#linuxDeadLetterRecoveryDeduplicatesLostWaitaofResponse` on `f5894c517e32e2f9639bb81680cf84d39670b725` | `integrate/d03-final-20261214` | `163187336fd7d7569cd1d51d1012b31cd0677ce9` | `2026-12-15T06:27:18Z` | `KEEP` | Shared Linux Redis candidate root; test-owned process stopped | Retain pending review and cleanup assessment | Cleanup requires specific approval; test writes synthetic payload and ephemeral ACL hashes only | `redis.log`, `users.acl`, and `appendonlydir` retained; targeted test passed and process stopped | Recreate with the recorded test and isolated candidate root |
| 2026-12-15-d03-linux-fairness-aof-run | 2026-12-15-d03-incremental-main | Generated Redis AOF/ACL test data | Codex | Preserve the Linux growing-pending fairness test's generated ACL and AOF files | `C:/Users/User/MyProjects/tttl-workspace/d03-redis-linux-native-v52/data/a7a776be-6f4a-456d-b643-d9250be22506` | `RedisAclPersistenceTest#linuxPendingScanWrapsEvenWhenNewMessagesKeepArriving` on the current task source before its test commit | `integrate/d03-final-20261214` | `163187336fd7d7569cd1d51d1012b31cd0677ce9` | `2026-12-15T06:23:57Z` | `KEEP` | Shared Linux Redis candidate root; test-owned process stopped | Retain pending review and cleanup assessment | Cleanup requires specific approval; this test writes synthetic payloads and ephemeral ACL hashes only | `redis.log`, `users.acl`, and `appendonlydir` exist; targeted test passed and process stopped | Recreate with the recorded test and isolated candidate root |
| 2026-12-15-d03-pending-fairness-messages | 2026-12-15-d03-incremental-main | Generated Redis stream entries | Codex | Retain fairness test's synthetic entries after destroying only its unique consumer group | `d03-c01-redis / document-ingestion` on loopback port 16393; message IDs `1797315502775-0`, `1797315502777-0`, `1797315503926-0` | `RedisExtractionWorkerTest#pendingScanWrapsEvenWhenNewMessagesKeepArriving` on `67ffb949d065922f908e0fedfff6b1839d415efb` | `integrate/d03-final-20261214` | `163187336fd7d7569cd1d51d1012b31cd0677ce9` | `2026-12-15T06:18:22Z` | `SHARED_IN_USE` | Shared test stream; entries may be visible to other consumer groups | Retain pending approved cleanup assessment | Do not XDEL; deleting stream entries is global across groups | Read-only `XRANGE` confirmed payload `{}`; test-specific group destroyed | Test is reproducible from source commit; entries remain in fixture for recovery evidence |

## Cleanup record

- CLEANUP status: `CLEANUP_PENDING`
- Assessment and evidence: Candidate and M11 validation paths/branches checked absent before creation; an existing staged candidate worktree was found and preserved as unsuitable.
- Approval reference (exact resources and operations): User authorized clean incremental integration candidates and non-force push under GLOBAL EXECUTION / v5.2; no deletion authorized.
- Execution and verification evidence: Policy candidate branch created from verified `origin/main` and policy commit cherry-picked; PR #45 CI passes all three required checks but required GitHub approving review is outstanding. M11 isolated worktree, Mongo fixture and evidence retained; no cleanup/deletion authorized.
- Retained/shared resources and accepted owner: Original D03 integration worktree remains intact; concurrent test-file edits are outside this task scope.
- Blockers / task closure status: PR #45 awaits required GitHub approval; Gateway/OPA upload allow/deny contract and route remain undefined; M11 transaction-size, T14, ACL04, P02/P17 and historical provenance blockers remain. Linux Redis candidate is available and its targeted terminal test passed. D03 acceptance remains incomplete. Do not mark task CLOSED.
