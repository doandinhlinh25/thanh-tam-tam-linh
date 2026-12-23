# Review report: member names and saved form edits

**Decision: APPROVE** (independent read-only reviewer agent, final pass at `ccab50d`).

## Findings and resolution
| Severity | Finding | Resolution |
| --- | --- | --- |
| Medium | Lecturer rows lost the email another list had sent | fixed `ccab50d` |
| Medium | The super admin's login email reached tenant managers | fixed `ccab50d`: not returned |
| Low | Students could see the start of a lecturer's email used as the default name | fixed `ccab50d` |
| Low | Confirmation dialogs identified people by name only | fixed `ccab50d` |
| Low | Failed lookups were silent and unbounded across batches | fixed `ccab50d` |
| Low | Adding by account id now reveals that account's name and email | open: product decision |

## Notes
- Assigned lecturers can now see the names and emails of their own students.
- A lecturer who never renamed their account shows as an id ending to viewers without email access.
