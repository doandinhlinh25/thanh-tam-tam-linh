# PR48 main conflict repair

1. Status: APPROVED by current check/fix request and standing own-PR repair authorization; no main merge.
2. Goal: verify/fix PR48 conflicts and CI while preserving notification delivery, activity history and frontend.
3. Scout: clean worktree at 5170026; author tamduyngn; fresh main ea67fa8; normal merge reproduces seven conflicts.
4. Scope: Kong, scope gate, Auth/operations workflows, root test scripts, Tenant env example and membership imports; integration reports/tests as necessary.
5. Decisions: additive union of routes, trigger patterns, protected scopes, test suites and flags; both recordActivity and notification enqueue imports remain. No feature redesign or migrations.
6. Tasks: resolve seven conflicts; inspect both parents; run targeted notification/config tests, full Node/typecheck and cross-language native tests; independent review; normal commit/push to existing PR48 branch.
7. Dependencies: existing local Node/Python/JDK toolchains; fresh PR CI supplies Docker.
8. Acceptance: no unmerged entries, preserved notification and activity behavior, exact protected pins, frontend equality, tests/review pass, GitHub conflict-free and fresh candidate CI passes.
9. Security: no secrets, frontend or other-author branch writes; preserve service/session/CSRF checks and D03 helper/fallback.
10. Checks: npm test, npm run typecheck, npm run test:operations, targeted notifications/config tests, scope/diff/credential checks and fresh PR CI Docker U1–U7/Gateway.
11. Recovery: retain both parents through normal merge commit; no destructive cleanup, reset or force push.
12. Delivery: one coherent conflict-repair commit with evidence; update PR48 in place; no main merge/deployment/production migration.
