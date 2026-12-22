# Test report: document.deleted notifications

Baseline: main `31ac1a539e6d35df92e0a4119590750bffebb399`.
Branch: `feat/duy-tam-document-deleted-notifications-20261222`.

| Check | Result |
| --- | --- |
| npm ci --no-audit --no-fund | PASS; lockfile unchanged |
| npm run build | PASS |
| npm run test:notifications | PASS, 18/18 |
| npm test | PASS, exit 0 |
| npm run typecheck | PASS, exit 0 |
| node --test test/notifications-config.test.js | PASS, 3/3; rerun after final compose wiring |
| Independent review | APPROVE; no unresolved findings |
| Actual Bash scope gate | PASS on all 17 changed paths, LF-delimited input |
| Scope whitelist / credential-marker scan / git diff --check | PASS |

The native Mongo replica fixture exercises actual Notification and Tenant HTTP routes, with deterministic Auth identity and Document event/ack sources. Coverage includes strict Document-only event validation; disabled visibility with durable ingestion/ack; enabled course notifications and rejection of personal deletion rows; safe Vietnamese message; owner and tenant isolation; membership/course/session revocation; Origin/CSRF; replay/concurrent drains; durable read/unread state; and visibility-bound pagination including legacy cursors. Existing notification behavior remains covered. The config suite verifies producer mapping, contract/examples and default-off runtime/compose configuration.

No Docker deployment or real Document-to-Gateway E2E was run locally. Document producer mapping is checked statically; this is not deployed producer evidence. Remote CI has not been run for this unpushed branch. Logs are ignored under `.test-data/document-deleted-notifications/`.

Frontend and Document producer runtime remain unchanged. Keep `NOTIFICATION_DOCUMENT_DELETED_ENABLED=false` until clients support the new kind. Pause old workers, upgrade Tenant and replace old Notification readers/workers before resuming ingestion. No schema migration, secret change, push, main merge or production deployment is included.

## Authorized integration follow-up

User requested push, PR, independent review, CI verification/fixes and merge to main. Rebased onto main `31ac1a5`, preserving PR #97: document.deleted requires a non-null courseId; private deletion events are rejected and even pre-existing null-course inbox rows remain inaccessible. Tenant and source validation match main unchanged. The invalid private deletion example was removed. The earlier local 18-test evidence belongs to the original baseline; fresh regression and remote CI are being verified on the rebased head. Frontend remains unchanged and visibility defaults off.

Fresh rebased verification: `npm run test:notifications` PASS 19/19; `npm test` PASS exit0; `npm run typecheck` PASS exit0. Actual Bash scope gate, scope inspection and `git diff --check` PASS. No frontend, source DTO, Tenant context or Document runtime diff against main. Remote CI remains required before merge; attach exact head/check/merge evidence externally.
