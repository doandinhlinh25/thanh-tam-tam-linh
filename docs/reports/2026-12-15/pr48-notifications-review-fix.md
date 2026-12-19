# PR #48 — review, confirmed fixes and re-review

PR: https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/48 into main.
Original head: `8479275c4ecfaa858a3f1a2f2b91882ef9046507`, base main `1631873`.
User authorized push, PR, review, same-branch fixes; no merge.

## Confirmed findings, fixed

1. **Medium — migration target preflight**, `scripts/notification-migrate.mjs`.
   URI without a database silently uses Mongo's default database. The CLI accepted
   the last source's origin-only URI with --apply, exited 0 and could write earlier
   target indexes before noticing any configuration problem. All three database
   names are now required and checked before the first connection/DDL. Native CLI
   regression verifies invalid last URI returns failure, no first-target indexes
   are created and the default database is untouched.
2. **Medium — migration readiness exit status**, same script. A dry-run printed
   migration-required but exited 0 for missing required indexes. Automation could
   mistake this for a successful readiness gate. CLI now exits 2 for required
   migration, 1 for configuration/storage errors, 0 only when all targets are
   ready. Real subprocess/Mongo tests verify missing, apply and ready states.
3. **Low — cursor ID type**, Notification repository. Regex validation coerced
   an array containing a valid ID into a string and accepted it as a BSON cursor
   comparison value. Owner scope remained enforced; no authorization bypass was
   reproduced. An explicit string check now rejects the malformed cursor with
   HTTP 400. The existing real API pagination test includes the regression.

All three assertions failed on the published original implementation before the
fix: 9 passed/3 failed in the expanded Notification suite. No test expectation
was weakened. After fixes:12 passed/0 failed.

## Validation after fix

- `npm run test:notifications`:12 passed with actual Mongo replica set, real
  Notification/Tenant HTTP and migration subprocesses.
- `npm test`:144 passed, includes full workspace build and existing Node suites.
- `npm run typecheck`:passed.
- Whitespace and frontend path checks:passed.
- Java source is unchanged by these fixes; previous native run:92 tests, 0
  failures/errors, 1 existing Redis-dependent skip. Initial-head Operations CI
  also passed its native API/Python/Java suite; final-head checks are tracked on PR.

## Initial-head unrelated CI failure

Auth job 152406855741, run49505606654, failed at the existing
`test/tenant-course.integration.ts:386-391` dependency fault test. Expected
AUTH_SERVICE_UNAVAILABLE, actual AUTH_RESPONSE_INVALID on the fault loop. Blame
attributes the assertion to Thanh-xyz, commit509dc738; the test and related public
Tenant/Course source are unchanged by this PR. Another full Node suite on the
same head in Operations passed. No claim of a proven timing root cause is made.
The owner should inspect slow-body/disconnect reason mapping and timing; neither
the assertion nor the unrelated helper was changed/bypassed for this feature.

Initial-head gateway-auth and Operations succeeded; Auth failed as above. New
head results must be checked independently, not inherited or inferred.

## Final self-review

Re-read actual diff, source transaction hooks, dedicated credentials, owner and
current-scope checks, DTOs, bounded delivery/cursors, additive indexes, gateway,
contracts and CI integration. No additional confirmed feature defect identified.
Frontend and other authors' branches remain unchanged. No independent human
reviewer approval is claimed.

**APPROVE WITH CONDITIONS** for feature publication/review. Deployment still
requires explicit configuration/index setup and real Notification-specific
gateway/Auth/SMTP/worker validation. SMTP-to-outbox interruption and poison-event
operational limits remain documented. Unrelated CI findings are reported to the
owner rather than silently fixed outside the requested scope. No merge/deployment.
