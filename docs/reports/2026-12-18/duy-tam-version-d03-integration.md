# Version workflow after main's D03 authority cutover

Scope: backend integration repair on Duy Tam's PR #50. Main fbde8df rejects a newly created version job without durable authority. The prior feature wrote legacy attempts/outbox rows, so merely implementing the new object-store test method was insufficient. No frontend or main-owned D03 implementation changes are included.

Acceptance now atomically writes the root revision, immutable snapshot, D03 job, registered extraction ledger and pending publication intent. It consumes no execution budget and does not fabricate legacy provenance. The existing nullable receipt attemptId remains null at acceptance. Root status is UPLOADED until publication is confirmed.

The feature dispatcher scans at most 25 pending version operations, delegates publication to main's IngestionIntentPublisher and preserves uncertain-outcome reconciliation. It updates root and job to QUEUED together with tenant/document/version predicates. A stale publication can mark only its own operation superseded; it cannot queue a restored version. Deferred work has a bounded retry delay. Existing feature rollout flags remain in force.

Native tests exercise actual publication claims, D03 reserveWithSource, prepareCommit and commitSourceBound against authenticated Mongo. Redis is an explicit adapter in this local test; live AOF and U1-U7 remain GitHub Docker checks. Downstream embedding completion is an explicit fixture boundary. Tests reject legacy fallback and stale D03 claims/commits, verify uncertain publication never replays or consumes attempts, exercise the publication/restore race, roll back partial registration and preserve current data during retired-version cleanup.

Local verification: authenticated own-database checks 3; cross-read denials 6; cross-write denials 6. Final native rerun including purge assertions reported 191 tests, zero failures/errors and 38 Redis-dependent skips. Full npm test and typecheck passed. GitHub conclusions are recorded in the task evidence folder; CI acceptance is pending until those checks complete. No production deployment or merge approval is claimed.
