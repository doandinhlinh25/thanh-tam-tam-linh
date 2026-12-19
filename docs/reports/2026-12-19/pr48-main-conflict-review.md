# PR48 main conflict repair independent review

Decision: no concrete integration defect or blocking issue found in the staged merge of main ea67fa8528431b824f0acad742da34dfa709dd7f into feature HEAD 5170026c99795b981212e233fc227f99a83eb543. Integrated regression and fresh candidate CI remain required before declaring the PR ready.

Read repair plan and reviewed actual merged index/worktree against both parents and their merge base. No implementation edits, commits or pushes made by reviewer.

All non-conflicting changed source files match their originating parent blobs exactly. Kong preserves every service block from both sources verbatim, including main activity/storage routes and feature notification list/detail routes. Existing exact path, HTTPS, methods and retry behavior are retained. Backend operations triggers contain both notification and activity branches plus all prior patterns. Tenant env retains both disabled feature flags and their existing configuration.

Root npm test preserves every existing suite and runs both activity and notifications sequentially; neither was removed to resolve the conflict. Membership service retains both recordActivity and enqueueInvitationNotification imports. Against main, its only behavior addition is the existing feature's invitation-recipient binding and notification enqueue transaction. Against feature HEAD, differences are main's activity callbacks and acceptance audit in their existing transaction boundaries. No invitation event or activity write was removed or moved out of its transaction by resolution.

Scope script differs from main only by the existing exact notification feature clause, below protected cases. Main's P04, SEC01, pricing and other protected cases/pins remain unchanged. D03 helper and fallback are unchanged. Actual scope hash 7338eb0d16b890897a52e6ba187427e446005e4e matches auth workflow. No broad wildcard or earlier bypass was introduced.

Frontend, D03 helper and pricing implementation/tests compare exactly to main. Index contains no unresolved entries, implementation has no unstaged differences, and staged diff check passes. Targeted results supplied by implementing agent are 16 passed and six local-environment skips; reviewer did not rerun tests. Full npm/typecheck/native operations were starting at review. Recheck final candidate CI and mergeability after normal push, including Docker jobs supplied by CI.

## Invitation/activity regression follow-up

Approved the added test-only integration assertions. The isolated Mongo fixture now clears audit records between tests. The existing actual invitation creation/resend case asserts structured activity tenant/user/version/resource type, both create events, and the resend-requested event, while retaining Auth-recipient binding and notification token-privacy assertions. No production behavior or prior assertion was weakened. The test path is already explicitly permitted by the gate.

Inspected targeted notification log: updated audit-inclusive test title is present and passes; suite reports 12 passed, zero failed. Full integrated npm/native operations and fresh candidate CI remain outstanding until their results are confirmed.
