# P01-auth — SAFE MERGE PREFLIGHT (2026-11-01)

**Result: `MERGE_BLOCKED` for merging into the current local `Linh` checkout.** This was read-only Git and filesystem inspection. No fetch-and-merge, merge trial, index edit, source edit, deletion, move, stash, commit, push, reset, rebase or cherry-pick occurred in this stage.

## Git provenance

| Ref / check | Observed result |
| --- | --- |
| Target local `Linh` | `066baea8592f6f45e538272b947a3a2473c77305`, unchanged from P01 base |
| Local tracking ref `origin/Linh` | `63065d4339a1941f39519eb668239b95dd2ec2b6` |
| `git rev-list --left-right --count Linh...origin/Linh` | `1 0`: local `Linh` is one commit ahead of the cached remote-tracking ref; not behind it |
| `git merge-base Linh origin/Linh` | `63065d4339a1941f39519eb668239b95dd2ec2b6`; `origin/Linh` is an ancestor of local `Linh` according to local refs |
| Source commit `ai/linh/p01-auth-cook` | `077e3cebeda4aabdc68b523edfa6b6268421130e` |
| Integration branch/commit | `integrate/p01-auth-20261101` at `a3ae98fe2ec9e0564d104dbae34c3cae4fdab4f2` |
| `git merge-base Linh integrate/p01-auth-20261101` | `066baea8592f6f45e538272b947a3a2473c77305`: integration commit is a direct descendant of the unchanged target |
| Source and integration commit tree SHA | Both `a032c9f70928807f5879ebe4e44af8df32263e17`: committed content is equivalent |

The `origin/Linh` value is the current **local remote-tracking ref**, not a live assertion about GitHub at this moment. No fetch was performed in this preflight, and no local branch was synchronized to it.

## P01 commit contents and target-path classification

`git show --format= --name-only a3ae98f` and `git diff --name-status Linh..integrate/p01-auth-20261101` show exactly seven P01 files:

| Path in integration commit | Target checkout state | Collision / content result |
| --- | --- | --- |
| `docs/handoffs/2026-10-31-p01-auth.md` | Untracked | **Collision.** Same normalized Git blob `82b0e3368aab8ee0afd93eec4b3f160613ad5504`; raw bytes differ by LF (root) versus CRLF (integration). |
| `docs/plans/2026-10-31/p01-auth.md` | Untracked | **Collision.** Same normalized Git blob `8340c81d1f8761356e3b59480fb66957dfefd52e`; LF versus CRLF. |
| `docs/reports/2026-10-31/2026-10-31-p01-auth-cook.md` | Untracked | **Collision.** Same normalized Git blob `11100846b1ab5878493a81b4c043f28c11e63861`; LF versus CRLF. |
| `docs/reports/2026-10-31/2026-10-31-p01-auth-review.md` | Untracked | **Collision.** Same normalized Git blob `6cc006b6ae1e6051a07da38b732a48991810d57f`; LF versus CRLF. |
| `docs/reports/2026-10-31/2026-10-31-p01-auth-test.md` | Untracked | **Collision.** Same normalized Git blob `2c08d2ed47519060c06488489f88008e47f465eb`; LF versus CRLF. |
| `services/auth-service/routes/admin/account.route.ts` | Tracked, clean at base | Expected tracked route edit only; no target local edit or file conflict. |
| `services/auth-service/test/security.integration.test.ts` | Absent | New test path is free; no untracked collision. |

**Classification:** Five untracked target files have the same Git-normalized text as the commit but are **not byte-for-byte identical**. Raw SHA-256 differs on all five; examination of line endings found LF only in the root copies and CRLF only in the integration worktree copies. `core.autocrlf=true`; `git hash-object --path=<path> <root-file>` matched the committed blob ID for each file. No substantive content difference or unverified P01 collision remains, but the five untracked paths still block a safe merge because Git must not overwrite them. The remaining two paths have no collision.

## Worktrees and changes to preserve

- Original checkout `Linh` at `066baea` has unstaged tracked modification `docs/documents/assignments/02-platform-saas-Duy-Tam.md`, the five untracked P01 artifacts above, P01 scout and local-integration reports, a V4 prompt/reference directory, `docs/architecture/document.pdf`, `output/`, and other untracked P02–P04 artifacts. These are user work. None was moved, deleted or stashed.
- P01 COOK worktree `ai/linh/p01-auth-cook` is clean at `077e3ce`; P01 integration worktree `integrate/p01-auth-20261101` is clean at `a3ae98f`.
- Other worktree states were read only: P02 worktree has staged Tenant/doc changes; P03 worktree has a modified Document test; P04 worktree has modified/untracked Chat and workflow files. P07 integration and detached Codex worktrees are clean. These changes are not in local `Linh` or the P01 integration commit and must be protected and integrated separately by their owners.
- The current P01 commit's seven paths do not overlap the tracked unstaged assignment file or P02–P07 service code, but target checkout dirt and untracked collisions prevent claiming the merge action is safe now.

## Merge assessment and safe next step

- **Tracked merge topology:** since target `Linh` still equals the base and integration is a direct descendant, a fast-forward is possible in Git history; there is no tracked-file content conflict in the seven P01 paths at this moment.
- **Actual checkout blocker:** five untracked P01 documentation paths occupy paths that the fast-forward would add. Even though normalized content matches, a merge into the current checkout can refuse to overwrite untracked files. It must not be forced or worked around by deleting them without owner authorization. The unrelated tracked edit and other untracked user work add a preservation requirement.
- **Safe preparation for a later authorized merge:** first coordinate with the owner to preserve/resolve the five untracked files (for example, archive exact copies in a verified location, recheck hashes and confirm they match the committed blobs), and verify the remaining user work is preserved. Re-run `git status`, the seven-path collision comparison, local `Linh` HEAD and ancestry immediately before acting. If `Linh` changes or another task integrates first, redo this preflight rather than assuming fast-forward eligibility.
- **Proposed later command, not executed:** from the `Linh` checkout **only after** the owner separately authorizes merge and the untracked collisions are safely resolved: `git merge --ff-only integrate/p01-auth-20261101`. Do not run it while those five paths exist as untracked files. No command to delete, move or stash files is authorized by this preflight.

## Decision

`MERGE_BLOCKED`. The integration branch is ready for a merge proposal on code/test evidence, but the present local `Linh` checkout is not safe to merge into. Await an explicit owner decision on preservation of the five colliding untracked artifacts and a separate merge authorization.
