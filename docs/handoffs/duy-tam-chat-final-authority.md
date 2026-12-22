# Runtime final authority handoff
Scout: inspected fresh main2f9c59f, Chat Protocol/pipeline and Document search/current publication state. No exact-source endpoint. Brainstorm: direct exact check selected over repeat search (cannot guarantee same sources) or Chat DB access (violates service ownership). User implementation request approves this backend direction. Plan: ../plans/2026-12-22/duy-tam-chat-final-authority.md. Frontend unchanged; no push/merge this task. Implementation in progress.


## Cook/Test/Review completion
Implemented DocumentFinalAuthorityVerifier and an internal Document exact-source endpoint. Reuse current Tenant delegated course authorization; no cookie-to-Document, no repeat search, no new membership code. Pipeline supplies exact source metadata/hash for every exposed candidate. Runtime owns adapter and validates enabled config; default flag remains off until coordinated deployment. Review findings about cleanup deadline and response schema resolved. Optional lifecycle deadlines preserve existing Retrieval defaults; final verification reserves part of its hard budget for cleanup.

Full Chat951PASS2SKIP; final targeted67PASS including new JSON contract; independent adapter/contract35PASS. Full Document276total,239executed,37SKIP,zeroerrors; new native15PASS. Node build and pinned Ruff0.17.1 pass. Root scope tests7PASS12SKIP(Windows), actual Bash gate and three rejection checks pass. No package/lock changes. Reports: ../reports/2026-12-22/duy-tam-chat-final-authority-test.md and -review.md. Necessary CI change pins only17 exact feature file snapshots and updates gate hash; old reviewed fallback remains unchanged.

No frontend, Tenant/Auth or Retrieval runtime changes. No push, merge or production deployment. Evidence with final feature commit/parent/files and remaining fixture limits recorded after commit in ignored .test-data/final-authority/evidence.json.


## Authorized PR integration follow-up
User requested push, PR, review, CI fixes and merge after all checks pass. Rebased cleanly onto fresh main `2babb357fda2198b33a76da18d900f7b1e832adc` (incoming go/no-go docs and sandbox Mongo key initialization only); all feature runtime content unchanged. Post-rebase targeted Python124PASS, sandbox/candidate config9PASS, pinned Ruff0.17.1 check/format all244filesPASS. Actual Git Bash scope gate and diff whitespace checks PASS. Frontend/Auth/Tenant/Retrieval/sandbox runtime diffs against new main are empty. Windows local gate bytes normalized LF without changing Git content; CI canonical blob pin remains unchanged. Independent re-review completed; remote CI on the published head remains required before merge. Preserve default-off rollout flag; merge is not production activation.
