# Document versioning — test evidence

Branch: `feat/duy-tam-document-versioning-20261215`, base `c33e144`.
Environment: Windows, JDK21, Maven3.9.16, Node22, native ephemeral Mongo7.0.24
replica set. No production data, Docker stack or remote CI execution.

| Check | Result | Evidence |
| --- | --- | --- |
| `npm test` (includes workspace build) | PASS131 | `.test-data/document-version-node.log`; all suites exit0 |
| `npm run typecheck` | PASS | `.test-data/document-version-typecheck.log` |
| `npm run test:operations` with JDK/Maven on PATH, OPERATIONS_PYTHON set | PASS 7/7 | `.test-data/document-version-operations.log` |
| Python native regression invoked by operations | PASS 557, SKIP2 | `.test-data/operations-python-native.log` |
| Java regression invoked by operations | PASS100, SKIP1 | `.test-data/operations-java-native.log`, before final 3 native cases were added |
| Final Java/Mongo run through `.test-data/version-java.cjs` | PASS103, SKIP1 | `.test-data/notification-java-native.log`, 104 total, 0 failures/errors |
| Gateway/flags/OpenAPI examples | PASS6 | `node --test test/operations-config.test.js` (also included by npm test) |
| Scope workflow test | PASS4 | `node --test test/tenant-course-contract.test.js` (also included by npm test) |
| Diff/secret scan | Recorded in local commit evidence | No frontend or real .env files staged |

Acceptance mapping:

- Stable identity, monotonic replace/restore, retained PDF checksum, safe DTO and
  pageSize1/beyond-page boundaries: native Mongo tests PASS.
- Same accepted key replay does not roll back newer root; conflicting payload,
  stale/busy input, wrong scope/PDF/readiness fail closed: PASS.
- Concurrent different-key replacement: one CAS winner; loser is compensated
  without deleting retained/current source: PASS.
- Mongo acceptance failure rolls root/history/attempt/outbox back together: PASS.
- Authorization before file.getBytes, current action/actor recheck, rejected
  spoof fields/cookie duplicates/CSRF missing: HTTP tests PASS.
- Real Auth/Tenant Document-only delete authority, student/hidden-course denial,
  lecturer permission, Origin/CSRF checks: operations API test PASS.
- Actual worker lifecycle claim/COMPLETED of new revision (fake manifest), then
  old claim and callback fencing after restore: native Mongo PASS.
- Purge current protection, blocked restore of PURGING, storage failure pending,
  exact metadata cleanup only after live vector lease ACK, bad/expired lease,
  idempotent completed ACK and late orphan reconciliation: PASS.
- Additive migration dry-run/apply/dry-run on disposable DB, startup missing
  index rejection and credential collision rejection: PASS.

During development the first HTTP assertion used Tenant's reasonCode instead of
Document's existing error.errorCode; corrected the assertion and OpenAPI/example
envelopes to the real Document contract. The first full npm run exposed Windows
command-line truncation after extending the already long CI case statement;
shortened only the new DocumentVersion filename pattern, retained the default
deny branch, then re-ran its executable allow/deny test and full npm test PASS.
No existing test was weakened. No recurrence of the unrelated Tenant timeout
assertion occurred in the final full run.

Verification boundary: real Mongo transactions + mocked S3/vector owner, HTTP
controller tests and real Auth/Tenant APIs. These are not real queue/PDF/vector
E2E. Redis test skip is the pre-existing environment-conditional container test.
External vector owner, current-generation search fence, stale-writer fencing,
quota integration if enabled later, independent review and real infrastructure
E2E remain rollout gates. Scoped backend checks PASS; system rollout PARTIAL.

## PR #50 corrective regression

After initial push, new HTTP test reproduced missing/wrong-name multipart file
as500 (expected400): `.test-data/document-version-missing-part-before.log`.
The controller-local missing-part handler fixes this validation path without
changing global exception handling. Final full Java/native Mongo regression:
105 total, 104pass, 1 existing environment skip, 0 failures/errors, BUILD SUCCESS
at21:53:53 local time. Evidence: `.test-data/notification-java-native.log` from
`node .test-data/version-java.cjs`. No Node source changed in this follow-up;
previous Node131/typecheck/operations7/Python557pass2skip evidence remains valid.
Remote CI is separately verified on the new PR head; no production deployment.
