# Test report: web live workspace (PR #98)

**Overall status: PARTIAL.** Every required automated check passed; some live paths were not exercised (see Coverage gaps).

## Scope and environment
- Diff: `origin/main...HEAD`, `apps/web` only (plus CI pins), up to commit `ce89f01`.
- Local Docker stack with tenant, document, chat, gateway and web images rebuilt from this branch; Node 24; headless Chrome.

## Commands
| Command | Result |
| --- | --- |
| `npm run typecheck --prefix apps/web` | pass |
| `npm run build --prefix apps/web` | pass |
| `npm run test --prefix apps/web -- --run` | pass, 581 tests in 51 files |
| `npm run test:e2e --prefix apps/web` (CI=true) | pass, 7 tests |

## Acceptance checks against the live stack
| Behaviour | Status | Evidence |
| --- | --- | --- |
| Owner lists members; a role change asks first and Cancel keeps the role | pass | browser run |
| Create, edit and delete a course; assign a lecturer; enroll a student | pass | browser run on a throwaway course |
| Lecturer sees courses read-only and no member menu; member and invitation APIs answer 403 | pass | browser run and API calls |
| Invite by email, open the link signed out, sign in, accept, then revoke | pass | browser run at 390 px with a local mail sink |
| View and download an original course PDF | pass | browser run |
| Upload a course PDF, then delete it | pass | browser run; panel closes and the list updates |
| Answer rating is restored after a reload | pass | browser run |

## Failures found during testing
- `GET .../deletion` still answers 403 `ACCESS_DENIED` without an `Origin` header (200 with it), so browsers cannot read cleanup progress. Pre-existing backend behaviour (#108 covers only Document's own check). The panel now closes on that answer.
- "Course deleted" notice was lost with the closed panel: introduced by this change, fixed in `b6e5ed4`.
- After a gateway container recreate, Kong could not read `kong.yml` because the local checkout had mode 0600. Local environment only; the tracked mode is 0644.

## Regression analysis
The defects raised by the reviews were introduced by this branch and are fixed with tests (see the review report).

## Coverage gaps
- Invitation for an email without an account: the set-password link points to `/reset-password`, and the gateway publishes no password route, so this cannot work yet.
- Organisation settings save and platform organisation creation: unit tests only.
- Chat source re-verification (`CHAT_REQUIRE_FINAL_AUTHORITY`) stays at its default (off) and was not tested.
- Root `npm test`, `npm run typecheck` and the Document Maven suite were not run locally; CI runs them.
