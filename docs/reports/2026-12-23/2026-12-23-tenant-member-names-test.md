# Test report: member names and saved form edits

**Overall status: PASS** for the required checks and the changed behaviour.

## Scope
`git diff origin/main...HEAD`: Auth internal batch lookup, Tenant list responses, the management contract, two frontend draft fixes and name display.

## Commands
| Command | Result |
| --- | --- |
| `npm run typecheck` (root) | pass |
| `npm test` (root) | pass, no failing suite |
| `npm run test --prefix apps/web -- --run` | pass, 585 tests |
| `npm run test:e2e --prefix apps/web` | pass, 7 tests |
| `npm run build --prefix apps/web` | pass |
| `mvn test` (Document) | not run: no Java change |

## Acceptance checks
| Behaviour | Status | Evidence |
| --- | --- | --- |
| Members, course students and lecturers show name and email instead of id fragments | pass | rebuilt local stack, owner at 1440 px and lecturer at 390 px |
| Lists still load without names when Auth cannot answer | pass | `internal.integration.test.ts` |
| Callers refused a list trigger no account lookup | pass | `internal.integration.test.ts` |
| Course detail carries no lecturer email, nor a name that is only its start | pass | `internal.integration.test.ts` |
| Lookup needs the Tenant credential, returns display fields only, omits deleted accounts | pass | `security.integration.test.ts` |
| A saved organisation name or course edit no longer hides later changes | pass | `management.test.tsx` |

## Coverage gaps
- The super admin branch of the Auth lookup has no direct test.
- The two draft fixes were not repeated in the browser.
