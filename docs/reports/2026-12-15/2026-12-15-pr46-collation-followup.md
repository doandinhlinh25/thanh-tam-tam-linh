# PR46 index collation follow-up

Re-review after2f954f1 found a second readiness defect: index creation inherited
the collection's default collation, but the new verifier correctly required
simple collation. A collection created with locale=en/strength2 reproduced
apply returning ready followed by dry-run rejecting the newly created indexes.

Correction explicitly sets simple collation in both migration createIndex and
all three Mongoose audit index definitions, avoiding startup definition mismatch
as well as migration non-idempotence. No existing production index is modified
or dropped. The disposable Mongo test creates a separate fixture database with
non-simple default collation and verifies apply plus subsequent dry-run succeed.
The hidden/partial-index negative regressions remain in the same test.

After correction:3 unit/contract and3 native Auth/Tenant/Mongo activity tests pass.
Full137-test Node regression had passed before this final collation-only change;
final build/typecheck passed. New-head CI must still be checked separately,
not inferred from that earlier run. Auth/public Tenant-Course boundary source, other services and
frontend remain untouched. No further confirmed feature defect identified in
this re-review; no independent approval, production action or merge claimed.
