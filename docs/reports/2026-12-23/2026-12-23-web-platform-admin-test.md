# Test report: platform organisation management (web)

**Overall status: PASS** for the required checks and the listed behaviour.

## Scope
`git diff origin/main...HEAD`: `apps/web` only, on top of #116.

## Commands
| Command | Result |
| --- | --- |
| `npm run test --prefix apps/web -- --run` | pass, 591 tests |
| `npm run test:e2e --prefix apps/web` | pass, 7 tests |
| `npm run build --prefix apps/web` | pass |
| `npx tsc -b` (apps/web) | pass |

## Acceptance checks on a rebuilt local stack
| Behaviour | Status |
| --- | --- |
| Platform list and the numbers of an existing organisation | pass |
| Create with an owner email; the new organisation shows no owner | pass |
| Resend the owner invitation (new link) and accept it at 390 px; the invitee becomes owner | pass |
| The owner sees plan and quota, saves domain and description, and has no platform menu | pass |
| The owner invitation is offered only while there is no owner | pass |
| Suspend, reactivate, and delete by typing the code | pass |

Mail was captured by a temporary local sink; the throwaway account and organisation were deleted afterwards.
The browser run was at commit `7728b7e`; the status box fix after it is covered by a unit test.

## Coverage gaps
- A new owner without an account cannot set a password: the gateway publishes no password route.
- Platform page gating for non-administrators is enforced by the server and was not exercised in the browser beyond the missing menu.
