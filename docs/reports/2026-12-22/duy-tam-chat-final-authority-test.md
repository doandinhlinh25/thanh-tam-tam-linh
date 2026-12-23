# Test: runtime final source authority

Branch `feat/duy-tam-chat-final-authority-20261222`, clean isolated baseline main `2f9c59f`. Scope: Chat runtime adapter/config/lifecycle/pipeline, new internal Document exact-source API, contracts and reviewed CI snapshot pins. No frontend, Auth, Tenant membership or Retrieval ranking runtime changes.

## Results

| Command/check | Result |
| --- | --- |
| Python targeted adapter/pipeline/lifecycle | PASS90 before final deadline/contract corrections |
| Final adapter/delegation/contract targeted pytest | PASS67 after corrections |
| Independent adapter+contract rerun | PASS35 |
| Full Chat `python -m pytest -q` with rs0 and native Tenant fixture | PASS951, SKIP2; final added JSON contract test also passes in targeted run |
| Full Chat Ruff0.17.1 check and format --check app tests scripts | PASS;244 files formatted |
| Maven targeted SourceVerificationControllerTest,CurrentSourceVerifierIntegrationTest | PASS15, no skips |
| Full Maven Document regression with fresh d03c01 replica | PASS;276 total,239 executed,37 skipped, zero failures/errors |
| npm ci --no-audit --no-fund / npm run build | PASS; package/lockfile unchanged |
| Root ci-approved-d03-scope and ci-candidate Node tests | PASS7, SKIP12 on Windows |
| Actual Git Bash scope gate on staged final feature files | PASS |
| Unknown path, wrong index blob, dirty worktree rejection | PASS; no source mutation needed |
| Independent review | APPROVE, no unresolved confirmed defects |

Logs: ignored `.test-data/final-authority/`. Full corrected Python log precedes only the additive contract test/format-only changes; runtime deadline reservation was present. Final targeted run covers that contract test. Java native tests run real extraction/publication and snapshot reads, with deterministic embedding and Tenant gateway identity. Chat adapter tests use actual HTTPX behavior over MockTransport and deterministic Auth/LLM, including a real pipeline call proving inference -> usage -> verification ordering. Existing native Chat persistence/tenant/quota integration runs against Mongo rs0 and Node HTTP fixtures. This does not claim deployed Auth+Tenant+Document+Gateway E2E or production rollout.

## Acceptance

AC1 PASS: enabled config is validated before startup, real adapter is installed/closed, other owned resources close even if verifier cleanup fails. AC2 PASS: every candidate supplied to the LLM carries exact document/version/chunk/pages/index/request-bound evidence and text hash; current actor/course/tenant authorization is reused. AC3 PASS: after-snapshot deletion, replacement, owner/scope/profile/chunk/page/text mutation and revoked actor all deny. AC4 PASS: redirects, malformed/oversized/unbound responses, service credential errors, stalled body/revoke and cancellation fail closed; fresh proof issue/use/revoke uses one hard budget with cleanup reservation. AC5 PASS: scoped sources and reviewed snapshot pins only, frontend unchanged, no secrets or raw source text in verification requests.

## Initial failures and corrections

First Java targeted run failed only new test setup: read chunk before publication (post-publication extraction reads are intentionally rejected), and use Mockito doThrow to override an existing answer. Corrected15/15 passed. First broad runs had environment failures: missing root Node install/build; Chat handshake expected a different member; Document fault proxy required replica d03c01 instead of rs0. Separated disposable replicas and set the expected member. New Java fixture now removes its own published document/vector rows so it cannot contaminate existing global readiness tests. Corrected full suites pass. Review found cleanup could extend deadline and an allOf/additionalProperties conflict; both fixed, regression-tested and re-reviewed. Initial scope invocation used Windows text CRLF; actual Bash byte-LF gate and negative checks pass.

## Limits and rollout

No Docker/live multi-service deployment or remote CI was run for this unpushed branch. Optional environment-specific skips remain recorded rather than represented as passes. Default CHAT_REQUIRE_FINAL_AUTHORITY remains false for coordinated rollout. Deploy enabled Document verifier and distinct matching Chat->Document credentials, then enable Chat. Verification is point-in-time. Reserved cleanup cannot guarantee a remote revoke during an Auth outage or ambiguous issue; unused short-lived proofs expire under existing Auth TTL, and no answer is released. Existing completed idempotency replay policy remains fail-closed. No schema migration or new index.


## Authorized PR integration follow-up
User requested push, PR, review, CI fixes and merge after all checks pass. Rebased cleanly onto fresh main `2babb357fda2198b33a76da18d900f7b1e832adc` (incoming go/no-go docs and sandbox Mongo key initialization only); all feature runtime content unchanged. Post-rebase targeted Python124PASS, sandbox/candidate config9PASS, pinned Ruff0.17.1 check/format all244filesPASS. Actual Git Bash scope gate and diff whitespace checks PASS. Frontend/Auth/Tenant/Retrieval/sandbox runtime diffs against new main are empty. Windows local gate bytes normalized LF without changing Git content; CI canonical blob pin remains unchanged. Independent re-review completed; remote CI on the published head remains required before merge. Preserve default-off rollout flag; merge is not production activation.
