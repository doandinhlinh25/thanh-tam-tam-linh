# Project skills workflow

Six Codex skills under [`.agents/skills/`](../../.agents/skills/README.md) split work into stages. For scope the user has authorized, continue through `SCOUT → BRAINSTORM → PLAN → COOK → TEST → REVIEW → COMMIT → INTEGRATE → PUSH → VERIFY` without pausing for another stage approval. Every mandatory test, independent review, security gate, and branch protection rule still applies.

```text
 $scout ──► $brainstorm ──► $plan ──► $cook ──► $test ──► $review ──► commit
    ▲            │              │       ▲          │          │           │
    └── stale ───┘              └─ authorized ─────┘          │           ▼
                                       scope                   │      integrate
                                       FAIL ◄──────────────────┘           │
                                   fix and retest                           ▼
                                                          push → verify → next feature
```

| Skill | Writes code? | Main artifact | Gate before the next stage |
| --- | --- | --- | --- |
| `$scout` | No | `docs/reports/YYYY-MM-DD/<task-id>-scout.md` | Findings are current and scope is clear |
| `$brainstorm` | No | `docs/reports/YYYY-MM-DD/<task-id>-brainstorm.md` | Required decisions are resolved within user authorization |
| `$plan` | No | `docs/plans/YYYY-MM-DD/<short-task-name>.md` | Scope, dependencies and acceptance checks are actionable |
| `$cook` | Yes | Code plus a Cook section in the handoff | Planned work is implemented or explicitly blocked |
| `$test` | Tests only, when authorized | `docs/reports/YYYY-MM-DD/<task-id>-test.md` | Required checks pass; partial results cannot be pushed |
| `$review` | No | `docs/reports/YYYY-MM-DD/<task-id>-review.md` | Required independent review approves the exact candidate |

`task-id` is `YYYY-MM-DD-<short-slug>`, using the date the task starts. All stages share one living handoff at `docs/handoffs/<task-id>.md`. Directories are created on first use.

## Artifacts and templates

- [Handoff](templates/handoff.md): used by every stage once the work spans sessions, agents, or substantial stages. For a trivial task, an inline summary is enough.
- [Plan](templates/plan.md): has the 12 required sections and an approval status.
- [Coordination](templates/coordination.md): needed only when several agents or worktrees share a task.
- Durable architectural decisions go in `docs/decisions/NNNN-<slug>.md`, with context, decision, consequences, and date.

## Invoking in Codex

Type `$` in the composer, or use `/skills`, to pick a skill. Example invocations:

```text
$scout investigate how tenant membership is checked before adding course roles
$brainstorm using docs/reports/2026-10-23/2026-10-23-course-roles-scout.md
$plan for the approved option B in docs/handoffs/2026-10-23-course-roles.md
$cook docs/plans/2026-10-23/course-roles.md
$test docs/plans/2026-10-23/course-roles.md
$review the current branch against docs/plans/2026-10-23/course-roles.md
```

Manual mode: invoke each skill yourself. Guided mode: each stage records its work, artifacts, blockers and next action, then continues automatically when the request authorizes the remaining stages. Stop only for an out-of-scope decision, an actual blocker with no independent work, or a required external approval such as PR review.

## Choosing a path

| Work type | Path |
| --- | --- |
| **New feature** | Run the full workflow. Frontend features follow [`frontend-feature-workflow`](../../.agents/skills/frontend-feature-workflow/SKILL.md) for stage content and branching, then add `$review`. |
| **Bug fix** | `$scout` reproduces and locates the bug. Then run a short `$plan` with a regression test as an acceptance criterion, followed by `$cook`, `$test`, and `$review`. Skip `$brainstorm` unless the fix involves a real design choice. |
| **Refactor** | `$scout` records the current behavior and tests. In `$brainstorm`, only if the target structure is debatable, set the acceptance criterion "no behavior change". Then `$plan` with small steps, `$cook`, `$test` (the same tests pass before and after), and `$review` (look for scope creep). |
| **Technical investigation** | `$scout`, plus `$brainstorm` if options must be compared. Stop there and record any decision in `docs/decisions/`. |

## Multi-agent rules

- One owner per plan task. Exclusive file ownership is recorded in the coordination record.
- Use a separate Git worktree or branch per agent. A change in another worktree is not visible here until it is integrated.
- Integrate in the declared order with a fresh diff, then run `$test` and `$review` again on the combined result. Never auto-merge.

## Approval gates

The following always require explicit user authorization:

- Destructive file or data operations
- Migrations on real data
- Deploys or publishing
- Push or merge unless authorized by the task or the standing `ONE FEATURE — ONE COMMIT — PUSH TO MAIN` policy. Such authorization never permits force push or history rewrite.
- Auth, security, or secrets changes beyond the approved scope
- New paid services or operationally significant dependencies
- Substantial scope expansion

For each eligible feature, create one coherent commit, integrate only that feature and verified dependencies onto the freshly fetched `main`, rerun required candidate checks, and push non-force. If branch protection requires a pull request, use the protected process and wait for its required approvals and CI. Verify the remote main SHA and CI before advancing to a dependent feature. A partial feature, failed mandatory check, unresolved security finding, or incomplete required review is not pushable. Feature delivery does not imply package acceptance.

Never put secrets in reports or handoffs.

## CLEANUP lifecycle stage

The six work stages above and their user approval gates remain unchanged. After REVIEW, perform integration, merge, push, and VERIFY only when required by the task and explicitly authorized. REVIEW PASS grants none of those permissions. Then run CLEANUP before marking the task CLOSED.

CLEANUP has three steps:

1. **CLEANUP-ASSESS:** inventory task-owned resources; verify ownership, Git state (including staged, unstaged, untracked and ignored files, unintegrated commits and ancestry), shared usage, recovery options, and relevant remote evidence. Classify each resource and propose handling.
2. **CLEANUP-APPROVAL:** present exact resource identifiers/paths, owner, evidence, proposed operation and recovery method. Destructive operations require explicit approval for the specific resource and operation. No earlier stage approval grants deletion permission.
3. **CLEANUP-EXECUTE-VERIFY:** recheck state immediately before acting; perform only the approved operation; stop and reassess if the resource changed; verify the result and update the task handoff.

Resource states: `KEEP`, `ARCHIVE`, `DELETE_CANDIDATE`, `DELETE_APPROVED`, `DELETED_VERIFIED`, `SHARED_IN_USE`, `OWNERSHIP_UNVERIFIED`, `BLOCKED`. Cleanup states: `CLEANUP_PENDING`, `CLEANUP_PLAN_DRAFT`, `CLEANUP_AWAITING_APPROVAL`, `CLEANUP_APPROVED`, `CLEANUP_PARTIAL`, `CLEANUP_BLOCKED`, `CLEANUP_PASS`. Retention expiry triggers review, never automatic deletion. A task with no created resources records that assessment in its handoff. Tasks without merge/push use their approved task-specific end condition; canceled tasks require a separate approved preservation/handling decision.

Mark `CLOSED` only after the work is accepted, required authorized integration/verification is complete, resources are inventoried and assessed, retained resources have an owner/purpose/retention condition, approved deletions are verified, handoffs are accepted, and no in-scope blocker remains. Do not report `CLOSED` while CLEANUP is blocked.

New worktrees, backups, generated test data, test artifacts, and temporary directories must use the approved centralized workspace root. Do not create them if that root is not configured/approved; request an approved location or exception. Existing resources are not moved or deleted retroactively; G02 owns their inventory and handling proposal.
