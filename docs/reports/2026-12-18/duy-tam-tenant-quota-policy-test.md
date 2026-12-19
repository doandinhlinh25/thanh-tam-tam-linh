# Tenant quota policy verification

Branch: `feat/duy-tam-tenant-quota-policy-20261218`.
Original baseline: `b9139efc7221188be0aab52ab59ae45be1d2732e`.
All database runs below use disposable local MongoDB replica sets, not production.

## Feature acceptance

| Criterion | Verification |
| --- | --- |
| Free/Pro/Enterprise defaults, explicit zero, missing-field inheritance | Native plan/validation cases |
| Active plus unexpired pending user seats; zero course allowance | Native capacity, invitation acceptance and concurrent last-seat cases |
| Audited overrides, preserved legacy policy, explicit reset, downgrade fences | Native update/audit rollback cases |
| Vietnam midnight and both tenant/user caps | Period, legacy reconstruction, zero and concurrent consumption cases |
| Stable 429 metadata / Retry-After; distinct identity 409 | Existing HTTP API regression and native conflict cases |
| Retry charged once, case normalization, six-day replay, live revocation | Native receipt cases and existing HTTP identity/session boundaries |
| Counters, receipt, UTC projection and revision commit atomically | Injected receipt failure and audit failure rollback cases |
| Seven-day TTL without startup DDL; explicit dry-run/apply | Native migration, CLI empty-database, readiness and collision cases |
| Index option integrity, alternate names, startup adoption | Extra/wrong TTL, collation and new-connection initialization cases |
| Frontend preserved, no second storage ledger | Scope review; Document PR44 runtime handoff retained |

## Commands and evidence

- `npm run test:tenant-quota-policy`: PASS, 31/31 tests, zero failures/skips.
  Evidence: task-local `tenant-quota-index-regression.log`.
- `npm run typecheck`: PASS, exit 0.
  Evidence: task-local `tenant-quota-index-typecheck.log`.
- `git diff --check`: PASS.
- Full `npm test`: PASS, exit 0 (`tenant-quota-final-feature-regression.log`).
- Added-line credential/private-key/credential-bearing Mongo URI pattern scan: PASS.
- `npm run test:operations`: PASS, 10/10, exit 0 (`tenant-quota-operations-regression.log`). Python native sub-suite: 585 passed, 2 skipped (existing configuration). Java surefire: {'tests': 181, 'failures': 0, 'errors': 0, 'skipped': 38}.

Independent feature reviews are in the adjacent feature1/feature2 review reports.
Docker is not installed locally; Kong and Docker Document E2E must run in PR CI.
No production migration/deployment, main merge, frontend change or other-author branch write is performed.
Chat consumer reason mapping and duplicate-counter disablement, Document zero-storage mapping,
plan-specific file/output-token caps and a storage reservation fence are explicit owner handoffs.
Monthly budget/cost reservation is phase 2, outside this implementation.

## Fresh-main integration

Integrated main `ea67fa8528431b824f0acad742da34dfa709dd7f` without changing frontend,
Chat/Document runtime or other authors' branch refs. Only the Auth CI scope-hash
pin needed conflict resolution; both source sets of protected pins remain intact.

- `npm test`: PASS, exit 0 (`tenant-quota-main-integration-regression.log`).
- `npm run typecheck`: PASS, exit 0 (`tenant-quota-main-integration-typecheck.log`).
- `npm run test:operations`: PASS, 10/10, exit 0 (`tenant-quota-main-integration-operations.log`).
- Integrated Python native suite: 609 passed, 2 existing skips.
- Integrated Java: 181 total, 0 failures/errors, 38 Docker-dependent/local skips.
- Bash dependency scope gate: PASS; combined script hash `63a9e876d4c20c34ab216c2d8639270e6b0fb94b`.
- Independent main integration review: no blocker; adjacent main-review report.
- Frontend/Chat/Document tree equality to main and unmerged-entry/diff checks: PASS.

Remote PR CI remains to be verified on the pushed candidate. CI approval does not
imply production rollout acceptance or approval to merge main.
