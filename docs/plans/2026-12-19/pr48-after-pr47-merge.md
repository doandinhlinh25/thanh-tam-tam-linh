# PR48 refresh after PR47 merged

1. Status: APPROVED by user's renewed PR48 conflict report and standing own-branch repair authorization.
2. Goal: repair new conflicts caused by PR47 entering main after the previously verified PR48 head.
3. Scout: clean own head 7eeff52, remote identical; fresh main cbfc1fffd7d09bec8c4e8b8a83217eac044f51b7; GitHub mergeable=false; normal merge reproduces four conflicts.
4. Scope: Kong config, scope gate, Auth gate pin and operations CI triggers; reports only otherwise.
5. Decisions: preserve complete conversation and notification services, exact reviewed scopes/pins and all branch triggers. No functional redesign.
6. Tasks: resolve four files, compare both parents, targeted/full regression, independent review, normal commit/push to existing PR48, fresh CI/current-main verification.
7. Dependencies: existing Node/Python/JDK toolchains and Docker-capable CI.
8. Acceptance: both feature sets retained, no unmerged entries, frontend unchanged, checks/review pass, remote conflict-free with fresh head/base CI evidence.
9. Security: preserve protected pricing/P04/SEC01/D03 checks and service authorization; no secrets, deployment or real migration.
10. Tests: route/config and notification cases, npm test/typecheck, native operations and fresh CI Docker Gateway/Document.
11. Recovery: normal two-parent integration commit only; no reset, force push or edits to other authors' branches.
12. Delivery: update PR48 in place, no main merge. Previous verification remains valid only for its earlier main revision.
