# Coordination: <task-id>

<!-- Only for work split across several agents/worktrees. Save beside the handoff as docs/handoffs/<task-id>-coordination.md. Every agent updates only its own row, and re-reads this file before editing shared paths. -->

- Integration owner: <agent/person>
- Integration branch: <branch>
- Base commit: <commit>

| Plan task | Owner | Branch / worktree | Files owned (exclusive) | Status | Depends on |
| --- | --- | --- | --- | --- | --- |
| T1 | | | | `todo` | |

## Shared resource inventory and writing coordination

The integration owner coordinates edits to this shared record. Contributors must not write concurrently: request an edit window or send the owner the exact row update. The owner re-reads the latest file before saving and confirms the update to contributors. If concurrent edits or ownership conflicts appear, stop and reconcile; separate rows do not make simultaneous writes safe.

| RESOURCE_ID | Task / owner | Resource type and purpose | Path | Branch / baseline SHA | Usage scope | Handoff reference | Handoff status |
|---|---|---|---|---|---|---|---|
| | | | | | | | |

Keep the full Resource Inventory in the owning task handoff and reference it by `RESOURCE_ID` here. Do not include credentials, secrets, or sensitive data. Mark unknown ownership `OWNERSHIP_UNVERIFIED`; do not alter that resource until ownership is resolved.

### Resource handover acceptance

Use this record when responsibility for a shared or task resource is proposed for transfer. Keep the resource state and CLEANUP state in their existing fields; handover status is separate. Reference the task handoff Resource Inventory by `RESOURCE_ID` rather than copying its full metadata.

| RESOURCE_ID | CURRENT_OWNER | PROPOSED_RECEIVING_OWNER | HANDOVER_SCOPE | RESOURCE_STATE | HANDOVER_EVIDENCE | ACCEPTANCE_STATUS | ACCEPTED_BY | ACCEPTED_AT | ACCEPTANCE_REFERENCE | Source handoff | Receiving handoff | Accountable owner while pending |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| | | | | | | `HANDOVER_PROPOSED` | | | | | | |

Handover status is one of `HANDOVER_PROPOSED`, `HANDOVER_AWAITING_ACCEPTANCE`, `HANDOVER_ACCEPTED`, `HANDOVER_REJECTED`, or `HANDOVER_BLOCKED`. Do not fill `ACCEPTED_BY`, `ACCEPTED_AT`, or `ACCEPTANCE_REFERENCE` before receiving-owner acceptance. A proposal is not a completed transfer. The current owner remains responsible for safeguarding the resource until the receiving owner independently confirms the exact `RESOURCE_ID`, current resource state, and `HANDOVER_SCOPE` with traceable evidence. The current owner cannot accept on the receiver's behalf.

If the receiver rejects or does not respond, retain the current owner as accountable, unless the project manager records an alternate accountable owner and scope. Do not mark the task `CLOSED` while responsibility is unresolved. If the resource changes materially before transfer completes, verify its state again and obtain acceptance for the updated scope. Handover does not authorize deletion, movement, or modification. For multi-task resources, coordinate all affected owners and record relevant source/receiving handoffs. Update this shared record only through the writing coordination above.

## Shared files

<!-- Paths more than one task must touch, and the order or owner that resolves them. -->

## Integration steps

1. Each owner reports a fresh diff and its `$test` evidence on its own branch.
2. Integration owner merges in the declared order (no auto-merge; conflicts resolved by the file owner).
3. Re-run `$test` on the integrated result, then `$review` against the full diff.
