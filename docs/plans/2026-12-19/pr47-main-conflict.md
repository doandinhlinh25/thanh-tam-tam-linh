# PR47 main conflict repair

1. Status: APPROVED by user request and standing authorization to fix and push own PRs; no main merge.
2. Goal: restore conflict-free PR47 integration against fresh main, preserving its conversation utilities.
3. Scout: clean own worktree at f2b1160; remote author tamduyngn; fresh main ea67fa8. Five conflicts reproduced by normal non-committing merge.
4. Scope: Kong config, operations route tests, dependency scope gate and two CI workflows; integration reports only otherwise.
5. Decisions: union both public route/test sets and CI branch triggers; preserve exact protected pins and D03 checks. No feature redesign or brainstorm required.
6. Tasks: resolve five conflicts, check exact inherited source equality, run Node/typecheck and native cross-language integration, independent review, normal commit/push to existing PR47 branch.
7. Dependencies: existing local Node/Python/Java toolchains; PR CI supplies Docker.
8. Acceptance: both route sets and tests retained, no unmerged entries, scope/diff checks pass, regression passes, GitHub mergeable, fresh candidate CI passes.
9. Security: no credential, frontend, other-author branch, migration or deployment changes. Protected gate pins must match reviewed blobs.
10. Tests: npm test; npm run typecheck; npm run test:operations; Chat lint/format; fresh PR CI including Docker Gateway/Document.
11. Rollback: retain both parents and normal merge history; no resets, force pushes or main mutation.
12. Delivery: one coherent integration repair commit, evidence and existing PR47 update; no new PR needed.
