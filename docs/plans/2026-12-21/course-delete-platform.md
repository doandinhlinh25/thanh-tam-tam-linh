# L04 course deletion: Tenant/Platform scope

1. Status APPROVED: user approved six decisions, requested implementation, then clarified screenshot assigns Duy Tam the Platform/Kong part and explicitly requested main rebase first.
2. Goal: route exact course DELETE and GET deletion progress through Kong; publish agreed owner handoff. Keep frontend and Document runtime unchanged.
3. Baseline: fetch+rebase completed, HEAD/main 9dc0fd8 on feat/duy-tam-course-document-deletion-20261221; clean new worktree.
4. Scout: CourseService.canAccessCourse already handles document:delete; reporting authorization uses it without excluding archived courses. Existing Document version purge reuses browser session/Origin/CSRF. Actual course DELETE handler is absent and belongs to Document owner.
5. Tasks: add separate method-exact HTTPS Kong routes to existing Document operations upstream (no retry/strip); record six decisions and dependency requirements; regression-check route isolation and existing Tenant permissions through real Auth/Tenant sessions.
6. Files: infrastructure/gateway/kong/kong.yml, its README, test/operations-config.test.js, test/operations.integration.ts, this plan and handoff/test/review documents.
7. Contracts: unchanged existing service credentials and authorization; no new secrets/dependencies. Keep bounded document ID consistent with Document version validation.
8. Acceptance: DELETE root only, GET deletion only, OPTIONS supported, invalid scopes/suffixes and private endpoints excluded; existing routes unchanged; archived owner/admin allowed and lecturer denied; active assigned lecturer permitted, students/foreign scopes denied.
9. Tests: existing gateway/operations config Node suites; native Auth/Tenant operations cases filtered to deletion; diff and frontend checks. No local Docker available; static route checks do not claim Kong/Document deletion E2E.
10. Security: never broaden service caller permissions, skip CSRF or add browser-less delete. Document owner must implement handler/cleanup before end-to-end activation.
11. Exclusions: Document deletion/vector/S3/quota workers, event validator/runtime changes and all-version quota accounting. These are documented Document/Notification-owner dependencies, not implemented on Duy Tam's Platform branch.
12. Delivery/recovery: independent review then one local coherent commit; no push/merge/deploy or production operations. Revert the additive routes if needed before release.
