# Independent merge review — 2026-12-18

Target: six unresolved-to-resolved working trees in pr-merges-20261218.json, compared directly against main fbde8df254f3022419dcf58229f1c5e47f6f3b5c. Read-only implementation review; tests are being run by the parent agent.

## Decision

No blocking issue found in the specifically requested merged safeguards and CI implementation. Final scope-script changes require checking separately once generated. This review does not claim exhaustive review of every feature file.

PR44 UploadServiceImpl retains RegistrationOutcomeUnknownException handling: ambiguous registration keeps both object and reservation. Definite loser cleanup removes the object before releasing quota. Quota commit precedes publishing and is idempotent on reuse. Existing publication lease validation, publisher claim, and markQueued flow are preserved. Non-ambiguous registration failures while quota is enabled conservatively retain accounting; reconciliation remains necessary for this documented tradeoff.

PR47 MongoConversationRepository preserves transaction creation, owner conflict checks, feedbackFence, scoped reads/deletes, and parent writes in the same transaction. Changes hide archived records in the default list and preserve concurrent library metadata/custom titles. CORS retains configured origins, credential behavior, and headers; adds PATCH and exposes Content-Disposition for the library feature.

PR46 tenant.service retains the SEC01 settings field projection, quota-versus-live-resource checks, revision writes, owner/account validation, and transactional writes. Audit additions use the same transaction. Admin controller passes server-derived admin identity. The new helper projects explicit audit fields rather than persisting arbitrary request data.

## Exact reviewed replacement blobs

- PR46 services/tenant-service/services/tenant.service.ts: 0aab093b2e00c05c21a8ae22a929556adc170394
- PR47 services/chat-service/app/main.py: 3bdd3933af9e90554d26b8de6bf17334b3d2342f
- PR47 services/chat-service/app/repositories/mongodb/conversation_repository.py: 8c67d847e5eb29e59120d84d1b78501d8285eb72

Updating these three pins in their original exact-blob branches is appropriate. Preserve the branch structure and index/working-tree checks; do not introduce an earlier general allowance for these paths. Other feature branches must retain the original pins.

## CI review

The candidate helper checks actual checkout against the supplied merge SHA and exactly two parents, in base/head order. Missing identity fails. Push/dispatch requires actual HEAD equal GITHUB_SHA. Existing workflows now use the default merge checkout. Explicit bash defaults in document-r1 propagate pipeline failures.

The frontend workflow runs npm ci, typecheck, build, Vitest run, Chromium install, and Playwright using the unchanged main frontend configuration. Required CI runs root npm test/typecheck and Maven tests. Neither new workflow filters paths or conditionally skips its required job.

Identical across all six working trees:

- verify-ci-candidate.mjs: 4c67dca90e17423a4b20b6cebc1c15d64fc74a16
- frontend.yml: d02160107c3c28d70b2bef4e85813f98e0926faf
- ci-required.yml: 590e2a62f3e5d5c99810fc37dd4ae0ac6089aca5

All six apps/web trees pass git diff --exit-code against main fbde8df. All six git diff --check commands pass.

## Remaining acceptance checks

Preserve D03 helper and its workflow hash byte-for-byte. Preserve its ancestry constraints and default-deny fallback. Add only exact actual feature/CI delta paths without shadowing existing pinned cases. Preserve all unrelated P04, SEC01, reranker and D04 pins/checks. Review the final scope diff, calculate its hash only afterward, and verify all CI conclusions on the final pushed candidate. Main movement requires revalidation of candidate identity and scope.
