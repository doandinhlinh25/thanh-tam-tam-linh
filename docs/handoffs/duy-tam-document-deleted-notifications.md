# Document deleted notifications

Implemented on `feat/duy-tam-document-deleted-notifications-20261222`, based on main `31ac1a5`. Notification accepts and durably stores/acks `document.deleted`; Tenant reuses existing live membership/course authorization without fetching the deleted document. Public message: “Tài liệu đã được xóa”. Replay, ownership and read-state behavior remain protected.

Frontend unchanged. `NOTIFICATION_DOCUMENT_DELETED_ENABLED=false` hides deleted alerts from public list/detail/read-state while ingestion continues. Enable only after frontend supports the canonical kind. Pause old workers, upgrade Tenant and replace all old Notification readers/workers before resuming ingestion; the flag does not retrofit old binaries. Compose forwards the flag. No migration or new service credential.

Build, full npm test and typecheck PASS; native Notification–Tenant–Mongo tests 18/18; config/contract tests 3/3. Independent review APPROVE with no unresolved findings. See [test report](../reports/2026-12-22/duy-tam-document-deleted-notifications-test.md) and [review report](../reports/2026-12-22/duy-tam-document-deleted-notifications-review.md). Native tests use Auth/source fixtures; Docker/deployed Document/Gateway E2E and remote CI were not run. No push, main merge or production deployment.

Plan: [approved scope and acceptance](../plans/2026-12-22/duy-tam-document-deleted-notifications.md). Feature commit and final scope/secret/whitespace results are recorded in ignored `.test-data/document-deleted-notifications/evidence.json` after local commit.

## Authorized integration follow-up

User requested push, PR, independent review, CI verification/fixes and merge to main. Rebased onto main `31ac1a5`, preserving PR #97: document.deleted requires a non-null courseId; private deletion events are rejected and even pre-existing null-course inbox rows remain inaccessible. Tenant and source validation match main unchanged. The invalid private deletion example was removed. The earlier local 18-test evidence belongs to the original baseline; fresh regression and remote CI are being verified on the rebased head. Frontend remains unchanged and visibility defaults off.

Fresh rebased verification: `npm run test:notifications` PASS 19/19; `npm test` PASS exit0; `npm run typecheck` PASS exit0. Actual Bash scope gate, scope inspection and `git diff --check` PASS. No frontend, source DTO, Tenant context or Document runtime diff against main. Remote CI remains required before merge; attach exact head/check/merge evidence externally.
