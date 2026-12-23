# Web password forgot/reset - review report

Independent read-only review of the password pages. First verdict: REQUEST CHANGES.

| # | Severity | Finding | Resolution |
|---|---|---|---|
| 1 | Critical | Reset request lacked `confirmPassword`, so every attempt failed and was reported as an expired link | Sent; contract test added; verified against the real backend |
| 2 | Low | Opening the same link twice in one tab left the token in the address bar | Effect follows every navigation; test added |
| 3 | Low | Result messages could go unannounced and focus was lost | Focus moves to the result; tests assert it |

Verdict after fixes: APPROVE. The overview card removal came after the review; it only deletes markup,
styles and an unused prop, and is covered by the type check, tests and the live run.

## Accepted
- A 400, 404 or 409 from reset is shown as an expired or used link. The form enforces the password
  rules first, so the server has no other reason to refuse.
- Token lives in memory only; reloading the page asks the user to open the email link again.
