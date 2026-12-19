# Duy Tâm — conversation history utilities

Branch `feat/duy-tam-conversation-history-tools-20261215`, based on main `1631873`.
Published as [PR #47](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/47)
into main. Initial implementation commit: `b981666`. Frontend unchanged; not merged.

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
remain. No independent approval claimed. Local Chat native
Mongo regression, Node/build, typecheck and gateway config checks passed.
No migration was run against real data, no branch of another author was edited,
and no merge was performed. Push and PR creation were subsequently authorized.

## PR follow-up

Post-publication review reproduced a Low-severity query-contract defect for a
legal conversation ID `export`: detail/PATCH incorrectly accepted the export
`format` query because validation inspected URL suffixes. The fix uses the
registered route template and adds a real Mongo/HTTP regression. See
[PR #47 review](../reports/2026-12-15/pr47-conversation-history-followup.md).
Remote CI states are reported on the PR for the exact checked head.


## Current-main conflict repair (2026-12-19)

User reported PR47 conflicts. Normal merge of current main ea67fa8 into own f2b1160
reproduced five shared Kong/config-test/CI conflicts. Resolution retains both
conversation and activity routes/tests, branch triggers and protected scopes.
No conversation behavior redesign or frontend change. Full Node/typecheck,
631 Python cases, native operations/Java and CI-pinned Ruff passed; independent
review found no blocker. See docs/reports/2026-12-19/pr47-main-conflict-{test,review}.md.
Push updates the existing PR47 only; fresh remote CI remains a separate check.
