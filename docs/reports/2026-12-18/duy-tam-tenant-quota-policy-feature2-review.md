# Independent review: Tenant quota policy feature 2

Decision: no blocking issue remains in the reviewed implementation and final scope update. Approved for the coherent local feature 2 commit after required running checks pass. Current-main integration and fresh remote candidate CI remain separate acceptance checks.

Reviewed atomic Vietnam-day tenant/user consumption, preserved service/session/course authorization before replay, canonical UUID identity and seven-day receipt replay, UTC reporting projection, legacy receipt reconstruction, migration readiness, contracts, native tests and final gate diff. No implementation edits made by reviewer.

The review identified extra receipt TTL, alternate-index-name DDL and collation issues. All are corrected: runtime and migration reject unexpected expiry indexes; equivalent indexes are adopted without DDL; collections and identity indexes require simple semantics; schema autoIndex is disabled for all three quota models. Migration validates and owns the UTC identity index as well. A new-connection schema initialization test covers adopted alternate names. Explicit writer-stop acknowledgment and coordinated cutover remain required before migration; no production database was touched.

Consume uses the existing tenant revision transaction for both counters, receipt, UTC projection and audit. Authorization precedes replay. Failed consumption rolls back initialization and increments. First-use reconstruction proves both overlapping UTC buckets, and legacy receipt casing is normalized only after collision checks. Snapshot replay projects validated contract fields. Chat/Document consumer rollout, zero-storage reason mapping and token/file-cap enforcement remain documented dependencies; frontend and their runtime implementations are unchanged.

Validation inspected: targeted regression log records 31 passed, zero failed/skipped; parent confirmed typecheck exit 0. Native tests cover concurrent consumes/replays, tenant/user/zero caps, rollback, six-day replay with live revocation, history mismatch, dry-run immutability, wrong/extra TTL, alternate names and collation. Full npm regression and native operations checks were running at final gate review. Reviewer did not independently rerun these suites.

Final gate adds exactly seven feature filenames below protected cases. It changes only the independently reviewed tenant-chat-quota contract pin in its original P04 exact-blob case; all unrelated protected pins/checks and D03 fallback/helper remain unchanged.

- Contract blob: 2110ad4db4e0a68a47d409c04af1a1bfb8e5fbd2
- Scope script blob: e9939396a06c7cf656a923b320e103bca935884a
- Auth workflow matches the scope hash.

Frontend and D03 helper compare unchanged against the feature 1 HEAD. The final merge with fresh main must preserve main's newer protected pricing pins and retain this task's exact allowances without shadowing protected cases. Recalculate and review the merged scope hash before pushing.
