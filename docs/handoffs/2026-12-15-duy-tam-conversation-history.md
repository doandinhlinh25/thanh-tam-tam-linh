# Duy Tâm — conversation history utilities

Branch `feat/duy-tam-conversation-history-tools-20261215`, based on main `1631873`.
Implementation remains uncommitted and unpushed, with frontend unchanged.

Worktree:
`C:\Users\ASUS\.codex\worktrees\duy-tam-conversation-20261215\thanh-tam-tam-linh`.
Desktop attachment tool rejected the worktree attachment request; Git checkout
exists at that path and all changes remain there.

- [Plan/scope](../plans/2026-12-15-duy-tam-conversation-history.md)
- [API, runtime and rollout](../architecture/conversation-library-v1.md)
- [Test evidence](../reports/2026-12-15/conversation-history-test.md)
- [Self-review](../reports/2026-12-15/conversation-history-review.md)

Backend includes title rename/search, pin/archive/restore and bounded JSON/TXT
export with current owner/tenant/course checks. No new service credential.
Enable CONVERSATION_LIBRARY_ENABLED only after additive index migration and
environment validation. API read/delete compatibility preserved; archived
threads are hidden in normal history and retain ID access/restore.

## Review

Self-review: APPROVE WITH CONDITIONS for publication/review, deployment gates
remain. No independent approval or GitHub CI result claimed. Local Chat native
Mongo regression, Node/build, typecheck and gateway config checks passed.
No migration was run against real data, no branch of another author was edited,
and no merge or push was performed.
