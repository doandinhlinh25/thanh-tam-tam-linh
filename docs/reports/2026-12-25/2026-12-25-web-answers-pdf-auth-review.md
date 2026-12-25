# Answer rendering, phone PDFs and sign-in screens - test and review report

## Independent read-only reviews

| Round | Scope | Verdict |
|---|---|---|
| 1 | Answers, PDF viewer, font, personal document texts | REQUEST CHANGES |
| 2 | Sign-in and sign-up screens | APPROVE WITH CONDITIONS |
| 3 | The fixes made after rounds 1 and 2 | APPROVE WITH CONDITIONS |

| # | Severity | Finding | Resolution |
|---|---|---|---|
| 1 | Major | Text between two formulas could end up inside one formula | A formula stops at its own closing mark or a blank line; tests added |
| 2 | Major | Scanned pages could stay blank on phones because the image decoders were not served | The site serves the pdf.js decoders, character maps and fonts; a JPEG 2000 file was drawn correctly in Chrome |
| 3 | Minor | Closing a PDF left its embedded fonts registered | The worker is stopped after pdf.js finishes, or after 2 seconds |
| 4 | Medium | The password rule turned green for a password over 72 bytes | It now says that the password is too long; test added |
| 5 | Low | Passwords stayed visible after sending; met rules were not announced | Hidden on submit; described to screen readers |
| 6 | Medium | A `\begin{cases}` block inside a `$$` opened mid-line was wrapped twice | Existing formulas are left alone; tests added |

The fix for finding 6 was checked by tests only, not by another review round.

## Tests
- Unit tests: 639 passed. Type check and production build pass.
- Default browser suite: 7 passed (installed Chrome).
- Sign-in browser suite: 13 of 14 passed. The 200% zoom test of the account page also fails on `main`.
- Workspace and personal document browser suite: 24 tests seen failing on `main` before the run timed out; it is not part of CI.
- Phone checks used Chrome's phone emulation. No real phone was used.

## Accepted
- Nobody can reset a forgotten password by themselves until the server can send email.
- Personal files are stored, but the AI cannot read them until the backend processes them.
- The same LaTeX environment nested in itself, and a formula with a blank line inside, are shown as source.
