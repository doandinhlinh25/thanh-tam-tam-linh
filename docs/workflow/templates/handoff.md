# Handoff: <task-id>

<!-- One living file per task at docs/handoffs/<task-id>.md. Each stage appends its own section; never rewrite an earlier stage's section except to mark it superseded. task-id = YYYY-MM-DD-<short-slug>. -->

## Task

- Task ID: `<task-id>`
- Original request: <verbatim or faithful quote>
- Branch / worktree: <branch> at <commit>, <worktree path if not the main checkout>
- Owner(s): <agent or person per stage>

## Approved decisions

| Date | Decision | Approved by | Source |
| --- | --- | --- | --- |
| | | | |

## Stage log

### <Stage> — <YYYY-MM-DD> — <agent/tool>

- Status: `DONE` | `BLOCKED` | `NEEDS DECISION` (Test: `PASS` | `FAIL` | `PARTIAL` | `BLOCKED`; Review: `APPROVE` | `APPROVE WITH CONDITIONS` | `REQUEST CHANGES`)
- Inputs read: <relative paths, commits, diffs>
- Completed work and evidence: <what was done; commands with exit results; artifact paths>
- Files or modules affected: <paths>
- Assumptions (unverified): <list>
- Open questions / decisions needed: <list, each with who must answer>
- Risks and blockers: <list>
- Remaining work: <list>
- Recommended next skill: `$<skill>` — <why>

## Resource Inventory

The task owner maintains this inventory. If no task resources were created, record that explicitly; do not create a resource or separate artifact just to prove the assessment.

| RESOURCE_ID | TASK_ID | RESOURCE_TYPE | OWNER | PURPOSE | PATH | SOURCE | BRANCH | BASELINE_SHA | CREATED_AT | STATUS | SHARED_USAGE | RETENTION | CLEANUP_CONDITION | VERIFICATION | RECOVERY_METHOD |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| | | | | | | | | | | | | | | | |

Use relative paths from the approved workspace root in tracked handoffs. Do not include secrets or sensitive content. Coordination records may reference a row by `RESOURCE_ID` instead of duplicating its metadata. Resource states: `KEEP`, `ARCHIVE`, `DELETE_CANDIDATE`, `DELETE_APPROVED`, `DELETED_VERIFIED`, `SHARED_IN_USE`, `OWNERSHIP_UNVERIFIED`, `BLOCKED`.

## Cleanup record

- CLEANUP status: `CLEANUP_PENDING` | `CLEANUP_PLAN_DRAFT` | `CLEANUP_AWAITING_APPROVAL` | `CLEANUP_APPROVED` | `CLEANUP_PARTIAL` | `CLEANUP_BLOCKED` | `CLEANUP_PASS`
- Assessment and evidence:
- Approval reference (exact resources and operations):
- Execution and verification evidence:
- Retained/shared resources and accepted owner:
- Blockers / task closure status:

`CLEANUP_PASS` means all in-scope resources have a valid disposition and required verification is complete; it does not mean everything was deleted. Append stage results; do not rewrite prior history. Record who approved and when before any destructive execution.
