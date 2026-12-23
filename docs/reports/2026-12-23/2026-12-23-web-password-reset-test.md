# Web password forgot/reset and overview cleanup - test report

Branch `feat/web-password-reset`, based on main with PR #118.

## Scope
- `/forgot-password`, `/reset-password#token=`, "Quên mật khẩu?" on sign in.
- Shortcut cards removed from the overview (every destination stays in the side menu).

## Automated
| Check | Result |
|---|---|
| `npm test -- --run` (apps/web) | 602 passed, 52 files |
| `npm run test:e2e` | 7 passed |
| `npm run build` | passed |
| Web image build (no root `node_modules`) | passed after removing Node APIs from the new test |

A test compares the request bodies with the `required` lists of the published contract. It fails on
the request without `confirmPassword`.

## Live, local stack (Kong, real auth-service, local mail sink)
10/10 passed: sign up a throwaway account; email carried to the forgot page; neutral confirmation;
reset link received; token removed from the address bar; new password accepted; old password refused;
new password signs in; used link refused; overview without shortcut cards. No page errors.
The mail settings were restored afterwards and the throwaway account was soft-deleted.

## Not verified
- The invitation "set password" email was not sent; it uses the same page and token format.
- Rate limiting (429) is covered by unit test only.
