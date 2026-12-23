# Review report: platform organisation management (web)

**Decision: APPROVE** (independent read-only reviewer agent; final pass at `7728b7e`).

## Findings and resolution
| Severity | Finding | Resolution |
| --- | --- | --- |
| Medium | Saving settings could restore a value someone else had changed | fixed `7728b7e`, also in the course form |
| Low | The platform panel showed a stored snapshot; late writes could reopen or close a panel | fixed `7728b7e` |
| Low | The status box could keep an old value after the panel was rebuilt | fixed after the final pass, with a unit test |
| Low | Delete did not say it is permanent; a one-character code passed the form | fixed `7728b7e` |
| Low | Creating with a slow mail server can outlast the gateway | a hint only; the server has no SMTP timeout |
| Low | No browser test for gating, filter or pagination | open |
