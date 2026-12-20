# Approved PR48 → PR49 → PR50 dependency integration

Status APPROVED: user explicitly selected stacking all three own PRs, keeping main as their target and not merging.
Baseline main cbfc1ff; PR48 6a77668, PR49 cb054c6, PR50 969dd84. Initial worktrees clean.
Keep PR48 unchanged if already current. Merge reviewed PR48 into PR49, resolve additive Kong/CI/config/router/test conflicts, preserve exact protected pins and D03. Test/review/commit PR49 independently; then merge that head into PR50, preserve both storage/notification/version behavior, test/review/commit. Push normal existing branches only; verify fresh CI and main mergeability. All preceding own dependencies remain visible until merged in order 48,49,50. No frontend, other-author branch edits, force push, main merge, deployment or production migration.
Acceptance: ancestry 48⊂49⊂50, zero conflicts, all public routes/tests preserved, exact protected scope checks retained, Node/typecheck/native Python+Java pass, independent review, fresh head/base CI evidence.
Recovery: retain initial heads and two-parent merge commits. No reset or destructive cleanup. Docker verification supplied by CI.
