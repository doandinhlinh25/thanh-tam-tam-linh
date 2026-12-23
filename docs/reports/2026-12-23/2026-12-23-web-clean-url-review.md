# Organisation out of the address - review report

Independent read-only review. First verdict: APPROVE WITH CONDITIONS.

| # | Severity | Finding | Resolution |
|---|---|---|---|
| 1 | Low | An unavailable organisation from a link clicked inside the workspace stayed selected | The check now waits until the link is taken over; the test failed before the fix and passes after |

Verdict after the fix: APPROVE.

## Accepted
- A selection seen only on the account or notifications page can carry over to another account in the
  same tab, as the address parameter did before. The workspace drops it if that account is not a
  member, and sign out clears it.
