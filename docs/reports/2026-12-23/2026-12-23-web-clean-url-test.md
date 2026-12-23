# Organisation out of the address, and a tab icon - test report

Branch `feat/web-clean-url`, based on main with PR #119.

## Scope
- The selected organisation is kept per browser tab instead of in `?tenantId=`.
- A `tenantId` in a link (notification, invitation, old bookmark) is taken over and removed.
- `/favicon.svg`, the same mark as the side menu.

## Automated
| Check | Result |
|---|---|
| `npm test -- --run` (apps/web) | 605 passed, 53 files |
| `npm run test:e2e` | 7 passed |
| `npm run build`, type check, web image build | passed |

## Live, local stack (admin and teacher accounts)
12/12 passed: no `tenantId` after sign in and navigation; selection kept after reload; old link
accepted and cleaned; unknown organisation not kept; tab icon declared; selection cleared at sign
out. No page errors.

## Behaviour changes
- A pasted or newly typed address starts without a selection (a single organisation is chosen
  automatically).
- Switching organisation no longer adds a history entry.
