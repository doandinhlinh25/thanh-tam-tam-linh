# Repository agent guidance

- This repository currently implements a Node/TypeScript service skeleton and shared packages. `apps/web/` is empty. Read [frontend discovery](docs/engineering/frontend-skill-discovery.md) for verified versus planned capabilities, then inspect the live tree before work.
- For a new frontend feature, integration, or substantial change, use [frontend-feature-workflow](.agents/skills/frontend-feature-workflow/SKILL.md) in its `Scout → BA → Analyze → Plan → Cook → Test` order. Invoke the specialist skills selected during Plan by opening and following their `SKILL.md` files. Use [frontend-git-flow](.agents/skills/frontend-git-flow/SKILL.md) for substantial work's branch preflight.
- Preserve tracked and untracked user work. Do not assume the cached `origin/main` is current when the remote cannot be reached. Local commits for features already approved by the Leader are authorized as specified below; do not push, merge, or open a PR without separate authorization.
- Treat handbook endpoint examples and React/Vite/TypeScript as plans until code and contracts verify them. `contracts/openapi/common.yaml` currently has no API paths. Do not invent endpoint or LMS/streaming support.
- Root `npm run build`, `npm run typecheck`, and `npm test` cover Node workspaces, not a frontend. Discover `apps/web` commands after it is scaffolded, and report checks that could not run.
- For other non-trivial work (backend, infrastructure, bug fixes, refactors, investigations), use the stage skills `scout → brainstorm → plan → cook → test → review` described in the [workflow guide](docs/workflow/README.md). Run one stage per user request and do not start the next stage without the user's go-ahead. `cook` requires an approved plan.
- The [skill index](.agents/skills/README.md) maps tasks to project skills and explains Codex discovery. Existing coding conventions under `docs/development/` govern Node services.

## One Feature — One Commit

This policy applies to subsequent work across project branches, worktrees, Platform, DATA, Model AI, Retrieval, and participating agents. Implement, verify, and locally commit each independent feature separately without waiting for the entire task to finish. A local commit is not independent review or acceptance.

For each feature, define its scope and inspect Git status and baseline; implement it with appropriate tests; run targeted tests and applicable regression; review the diff and approved whitelist; scan for secrets and run `git diff --check`; stage only the relevant files or hunks; then create the local commit and record its evidence before proceeding to the next feature. Existing task-specific mandatory checks remain in force. Do not stage other people's work, use uncontrolled `git add .`, create empty commits, or commit credentials, secrets, database dumps, build artifacts, or sandbox volumes.

Each commit must contain one coherent business or technical change. Its directly related source, tests, and documentation may be committed together; do not split mechanically by file. Closely dependent changes that cannot safely be separated may use one atomic commit with the reason recorded. Use the message format `type(scope): short description`, accurately describing the change.

After each commit, record the feature, branch, commit and parent SHAs, changed files, test PASS/FAIL/ERROR/SKIP, affected scope, remaining limitations, and acceptance status. Leader approval of the feature authorizes its local commit; it does not authorize pushing, force pushing, merging into main, rewriting history, expanding scope, bypassing security review or mandatory tests, or self-acceptance.

For D03, preserve existing checkpoints and any in-progress merge trial. Do not create a partial merge commit to split features. Resolve or safely isolate integration conflicts before ending the merge; if trial implementation must be separated, preserve the complete snapshot and use a safe separate integration path. Once the integration baseline is consistent, commit each independent D03 feature under this policy.
