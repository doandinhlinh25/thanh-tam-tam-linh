# Activity audit implementation, test and self-review

Base main1631873; new local feat/duy-tam-activity-audit-20261215. User directly
requested backend implementation. Frontend and unrelated branches preserved.

## Acceptance and evidence

| Requirement | Evidence |
| --- | --- |
| Read/list/detail by current tenant manager | Native real Auth/Tenant tests, role/member checks before and after query |
| Filter actor/course/action/time, literal search and pagination | Native equal-time ordering/literal search tests; strict query/date unit tests |
| Safe CSV/JSON export | No-store/nosniff, ID-only metadata, native formula-prefix and5001-row limit tests |
| Tenant isolation and no private data leakage | Native foreign-tenant row excluded; raw cookie/email/details fields excluded |
| Revocation during work | Unit HTTP tests deny result after membership or identity changes; no result/attachment leaked |
| Atomic audit writes | Native audit collection validator rejects insert; attempted course creation is rolled back |
| Historical logs retained | Version1 generic rows have null course metadata; no guessed backfill; deleted-course history passes |
| Contract/Gateway/CORS | Exact registered paths/action enums/local refs/examples tested; configured CORS after import works |
| Frontend preserved | No apps/web diff; no other-service source changes |

New writes cover structured Tenant/course/member/invitation operations within the
owning Mongo transaction. Metadata explicitly describes committed DB work; resend
is a requested step, not proof of successful SMTP delivery. Global Auth audit has
no reliable tenant binding and is deliberately not joined by current membership.
Document/Chat logs stay in their owners. Coverage is explicit in the API.

## Actual validation

1. `npm test`:final137 passed,zero failures; root build included. Raw ignored
   evidence:.test-data/activity-node-final.log. Earlier full run also passed,
   but final count includes the new OpenAPI regression after review fixes.
2. `npm run typecheck`:passed, .test-data/activity-typecheck.log.
3. `npm run test:activity`:3 unit/contract and3 native Auth/Tenant/Mongo tests,
   all pass. Evidence:.test-data/activity-final-focused.log.
4. Explicit operations-name selection (`reporting policy|personal library|dashboard
   composes|management reference|evaluation management|activity`):8 passed on
   actual HTTP services and isolated Mongo7 replica set. Evidence:
   .test-data/activity-operations-final.log. Includes already-counted activity
   cases; not8 additional unique tests.
5. Git whitespace, actual changed/untracked-file CI scope, OpenAPI/JSON parse and
   untouched frontend/Auth/Chat/Document/Retrieval source:passed.

Exploratory check failure: a negative-lookahead Node test-name pattern unexpectedly
selected the existing cross-language test, invoking system Python without pytest.
That run failed for missing pytest and was not reported as a pass. The corrected
explicit selection verified all8 relevant Node API tests. No Python/Java source
was changed; no unrelated service test result is inferred from this selection.

## Review findings and fixes

- Confirmed Medium: import-time CORS options were built before index.ts calls
  dotenv.config. Fixed router factory accepting origins after config; regression
  verifies configuration supplied after module import.
- Confirmed Medium: generic CORS would terminate X-Tenant-Id preflight before
  the activity router. The isolated router now mounts before it, matching the
  repository's public-read pattern; no generic CORS policy was relaxed.
- Confirmed Low: JavaScript Date normalizes invalid calendar dates/hours. Added
  explicit calendar/time checks with regressions for February30 and24:00:00.
- Test-only TypeScript issue: Express IRoute typings omit runtime methods field.
  Narrow internal shape annotation used for route-contract inspection; final
  typecheck passes without weakening production types or authorization.

After fixes and re-review, no remaining confirmed defect identified in the
implemented scope. This does not prove absence of undiscovered bugs.

## Decision and limitations

APPROVE WITH CONDITIONS for rollout: explicit DB index/principal configuration,
real Gateway acceptance and independent review before enabling reads. This is
same-session self-review. Feature defaults off. No paid dependency, production
migration, publish, commit, push or merge performed. Not a global service audit
federation, failed-attempt audit or cryptographic ledger. Legacy course/target
attribution remains unknown rather than reconstructed. See architecture and
handoff for the exact API, bounded export and enablement contract.
