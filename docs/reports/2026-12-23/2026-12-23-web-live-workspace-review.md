# Review report: web live workspace (PR #98)

**Decision: APPROVE** (independent read-only reviewer agents, final pass at commit `ce89f01`).

## Scope
`git diff origin/main...HEAD -- apps/web`. Pass 1 covered the diff with the new management, document content and deletion code first. Passes 2 to 4 covered the fix commits, the gateway and nginx routes and the Document content handler. The approval rests on these passes, not on a fresh line-by-line read of every file in the branch.

## Findings and resolution
| Severity | Finding | Resolution |
| --- | --- | --- |
| High | Closing the delete-course confirmation also closed the course panel and hid errors | fixed `1634163` |
| High | A role change applied without confirmation, dropping assignments and enrollments | fixed `1634163` |
| High | Saving organisation settings brought the old name back (regression from a fix) | fixed `ce89f01` |
| Medium | Refused invitation was a dead end; only 100 members loaded; empty last page; forms lost on session recheck; document list stale after closing the delete panel | fixed `1634163`, `20fab0e` |
| Medium | Delete panel stuck under React StrictMode | fixed `20fab0e` |
| Low | Organisation creation feedback and entry point; restored draft outliving its submit | fixed `1634163`, `20fab0e` |

## Open low-severity follow-ups
- An organisation name saved with leading or trailing spaces keeps the local edit, which hides a later rename made elsewhere.
- A saved course draft can hide another administrator's change until the panel closes.

## Test evidence
See `2026-12-23-web-live-workspace-test.md`. The reviewer re-ran the management and delete-panel tests (24 passed).

## Remaining risks
- Invitations for people without an account cannot be completed until the gateway publishes the password reset routes.
- Deletion cleanup progress stays unreadable from browsers until Document accepts the GET without `Origin`.
