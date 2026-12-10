# Plan: G01 Workspace Governance

- Task: `G01-WORKSPACE-GOVERNANCE`
- Stage: `PLAN`
- Status: `APPROVED`
- Previous status: `G01_BRAINSTORM_PASS`
- Approval scope: `COOK`
- Governance scope: 9 files
- Task management artifacts: 2 files
- Implementation checkpoint: `PARTIAL_COOK`
- Remote verification: `VERIFIED_SNAPSHOT`
- Remote snapshot SHA: `f0081441c8dbeca6779432ff23c2987dcfe723f7`
- Remote evidence date: `2026-12-11`, independent GitHub connector
- Commit / merge / push / cleanup execution approval: `NOT_GRANTED`
- Baseline: branch `Linh`, local HEAD `9b7b9104799e0a6c60e1a9c33c7324cb0a021c26`; tracking ref `origin/Linh` `f0081441c8dbeca6779432ff23c2987dcfe723f7`
- Inputs: G01 SCOUT, BRAINSTORM and approved prompts v1.4–v1.8.

## 1. Objective and background

Define enforceable workspace, repository, worktree, backup, concurrent ownership, cleanup, and task closure rules for project contributors and AI agents. G01 writes governance documents only. G02 will inventory and propose handling for pre-existing resources.

## 2. Scope and non-goals

Implement G01-R01–R08 and D01–D12 in the nine governance files listed below. Write this plan and the specifically authorized task handoff. Do not create a workspace, repository, worktree, backup, skill, package, service, or other artifact. Do not modify application source, CI, dependencies, database, or existing task resources. Do not run formal TEST/REVIEW, commit, merge, push, execute cleanup, or perform G02.

## 3. Current-state findings

- Verified at preflight: repository root `<REPO_ROOT>`; branch `Linh`; HEAD `9b7b9104799e0a6c60e1a9c33c7324cb0a021c26`; tracking ref `f0081441c8dbeca6779432ff23c2987dcfe723f7`; `0 ahead / 12 behind` by local refs.
- Remote snapshot independently verified by project manager on 2026-12-11 at `f0081441c8dbeca6779432ff23c2987dcfe723f7`; evidence is time-bounded. Local GitHub connectivity is unavailable; no fetch/pull was done.
- All nine governance files matched supplied remote-snapshot blob IDs at local HEAD, tracking ref, and working tree before COOK. The seven files still unmodified remain at those blobs. `AGENTS.md` and workflow README now contain G01-only changes from the partial Cook; see handoff for the initial diff evidence and recovery history.
- Working tree contains unrelated tracked and untracked changes. Preserve them.
- The existing workflow has six user-gated skills (`docs/workflow/README.md`); plan approval is required before Cook (`.agents/skills/plan/SKILL.md`).
- Process deviation: `G01_COOK_STARTED_BEFORE_GATE_05_COMPLETION`. Two governance files were edited before PLAN/handoff artifacts existed. This plan records the actual sequence; it does not backdate artifact creation.

## 4. Proposed design

Use the repository as source of truth and prefer Git worktrees. New worktrees, backups, generated test data, test artifacts, and temporary directories use an approved local-configured centralized root. Use per-task handoff Resource Inventory, coordination records for shared resources, and Git metadata for worktree facts. Avoid duplicate backups; require manifests and recovery evidence for important backups. CLEANUP becomes the seventh lifecycle stage with ASSESS, APPROVAL, EXECUTE-VERIFY; deletion remains separately approved per resource and operation. `CLOSED` requires accepted work and completed cleanup assessment. Existing resources are not retroactively moved or deleted; G02 handles them.

## 5. Files and components affected

| Path | Change | Task |
| --- | --- | --- |
| `AGENTS.md` | Governance policy section; already partially changed by G01, inspect and complete only G01 hunks | G01-P02 |
| `docs/workflow/README.md` | CLEANUP lifecycle and gates; already partially changed by G01, inspect and complete only G01 hunks | G01-P03 |
| `docs/workflow/templates/handoff.md` | Resource Inventory and cleanup status fields | G01-P04 |
| `docs/workflow/templates/coordination.md` | Shared-resource ownership and writing coordination | G01-P04 |
| `.agents/skills/README.md` | Stage routing reference | G01-P05 |
| `.agents/skills/plan/SKILL.md` | Resource planning requirements | G01-P05 |
| `.agents/skills/cook/SKILL.md` | Resource creation/ownership safeguards | G01-P05 |
| `.agents/skills/test/SKILL.md` | Scratch worktree/test data/artifact safeguards | G01-P05 |
| `.agents/skills/review/SKILL.md` | Cleanup readiness review criteria | G01-P05 |
| `docs/plans/2026-12-11/g01-workspace-governance.md` | Approved task plan artifact | G01-P01 |
| `docs/handoffs/2026-12-11-g01-workspace-governance.md` | Append-only task record | G01-P01/P07 |

## 6. Ordered implementation tasks

| ID | Task | Files | Verify with | Expected | Depends on |
| --- | --- | --- | --- | --- | --- |
| G01-P01 | Record approved plan and truthful handoff, including deviation and prior partial changes | Two authorized artifacts | Read back; check required metadata and history | No duplicate artifacts; approval and history accurately represented | Preflight |
| G01-P02 | Inspect existing G01 hunks and complete policy only where missing | `AGENTS.md` | Rule checklist and diff | R01–R08 present; old safeguards preserved | G01-P01 |
| G01-P03 | Complete lifecycle explanation without weakening six stage gates | Workflow README | Stage/gate consistency review | CLEANUP is stage seven; integration remains explicitly authorized | G01-P02 |
| G01-P04 | Add inventory and shared-resource coordination fields | Handoff and coordination templates | Field checklist and concurrency review | Required fields, one writing owner/coordination, no secrets | G01-P02 |
| G01-P05 | Align index and PLAN/COOK/TEST/REVIEW skills | Skill index and four skills | Cross-reference and safeguards review | Skills point to policy; no new skill; no implicit destructive permission | G01-P02–P04 |
| G01-P06 | Check all nine governance docs against R01–R08, D01–D12 and links | Nine governance files | Static checklist, links, stage/status consistency | No contradiction or missing rule | G01-P02–P05 |
| G01-P07 | Verify scoped diffs and append Cook record | Handoff plus all authorized paths | `git diff --check`, status/stat, handoff readback | G01 edits confined to 11 paths; prior work intact | G01-P06 |

Tasks touching shared vocabulary are sequential; do not parallel-edit. No additional agent/worktree is authorized or needed.

## 7. Dependencies and prerequisites

Preflight is accepted using the 2026-12-11 independent remote snapshot and local 9/9 blob comparison. Recheck local state before writing each file. If a governance file changes or ownership becomes unclear, stop. Remote snapshot is not perpetual; verify again before any later operation whose gate requires current remote state. The approved local workspace root is not established by G01 and no resources may be created.

## 8. Testing and verification strategy

Formal scenario tests T01–T20 are reserved for the separately authorized TEST stage. During COOK perform only static checks: required-rule/state checklist; cross-file consistency; Markdown/link review; secret/path scan; whitelist verification; preservation comparison; `git diff --check`; status/stat. Do not run application tests or CI.

| Acceptance criterion | Check | Level |
| --- | --- | --- |
| R01–R08 and D01–D12 implemented | Manual mapped checklist in Cook report | Static |
| CLEANUP stage seven; six existing gates retained | Compare workflow and skill descriptions | Static |
| No automatic delete/merge/push authorization | Search and policy review | Static |
| Resource inventory and coordination complete | Template field checklist | Static |
| No contradiction, secrets, invalid links, or out-of-scope edits | Cross-file review, link check, whitelist diff | Static |
| Whitespace clean | `git diff --check` and direct checks for untracked artifacts | Static |
| T01–T20 behavior | Deferred; not run in COOK | Formal TEST |

T01–T20 cover worktree preference/reuse, duplicate/new backups, test data types, concurrent writers, unintegrated commits, untracked/ignored data, remote verification, review versus push authority, deletion approval, other-task ownership, unknown ownership, no-resource tasks, blocked closure, retention, changed-after-approval resources, legacy active worktrees, tracking-ref versus remote HEAD, and cross-document contradictions.

## 9. Risks and mitigations

Dirty worktree: preserve unrelated changes and compare scoped paths. Prior partial Cook: inspect exact hunks, do not rewrite entire files. Remote snapshot can become stale: do not use as indefinite evidence. Shared-doc write conflicts: designate writer/coordination and re-read before edits. Undefined workspace root: policy must block resource creation until approved. Scope drift: stop if a required change falls outside whitelist.

## 10. Acceptance criteria

- [ ] R01–R08 and D01–D12 appear consistently in applicable documents.
- [ ] Central management covers worktrees, backups, generated test data, artifacts, and temp resources, with stated exceptions.
- [ ] CLEANUP is required lifecycle stage seven but grants no deletion right.
- [ ] Existing six stages and approvals remain intact.
- [ ] Resource ownership, concurrent writing, backup recovery, retention, and CLOSED criteria are actionable.
- [ ] Only nine governance files and two authorized artifacts are changed/created by G01.
- [ ] User and other-task work is preserved; no workspace resource is created/deleted/moved.
- [ ] Static checks pass; formal T01–T20 remain for TEST.

## 11. Rollback or recovery

If a G01 hunk is wrong, inspect current status/diff and revert only the identifiable G01 hunk in its authorized file. Never reset/clean/stash or restore whole files. If concurrent edits make ownership unclear, stop. The two task artifacts are append-only; do not erase history. No backup is required or authorized for this documentation task.

## 12. Completion checklist

- [ ] G01-P01–P07 complete or explicitly blocked.
- [ ] Static acceptance checks recorded in handoff.
- [ ] Formal TEST and REVIEW not represented as complete.
- [ ] Handoff updated with Cook evidence.
- [ ] No commit, merge, push, cleanup execution, or G02.

## Revision 01 — TEST Failure Remediation

- Original plan status: `APPROVED` (approval recorded 2026-12-11; history retained)
- Revision: `01`
- Revision purpose: remediate TEST findings F01 and F02
- Revision status: `DRAFT`
- Previous TEST status: `G01_TEST_FAIL`
- COOK FIX approval: `NOT_GRANTED`
- RETEST approval: `NOT_GRANTED`
- This revision supplements, and does not replace, the original plan or its approval history. No finding is marked resolved until retest evidence exists.

### Revision finding verification

**F01 verified.** This saved plan contains high-level acceptance rows at section 8 and a summary of T01–T20, but no full per-ID matrices for R01–R08, D01–D12, and AC01–AC12. The original AC wording is available in the manager's G01 prompt: AC01 worktree preference; AC02 resource purpose/task/owner; AC03 duplicate-backup prevention; AC04 centralized resources; AC05 mandatory CLEANUP; AC06 no deletion without verification/approval; AC07 parallel-agent protection; AC08 resource lifecycle tracking; AC09 approval/exception mechanism; AC10 preserve existing rules; AC11 no out-of-scope source changes; AC12 verification and task closure. The exact source is the initial G01 prompt in this conversation; no external source was substituted.

**F02 verified.** `docs/workflow/templates/coordination.md:13-21` records shared resource ID, task/owner, type/purpose, path, branch/baseline, usage, handoff reference/status, and a single writing coordinator. It does not record a proposed receiving owner, explicit acceptance/rejection, accepting identity/time/reference, or a rule that the current owner retains responsibility until acceptance. Therefore proposal and completed transfer cannot be distinguished reliably, and closure could rely on an unaccepted handoff.

### Matrix A — Requirements G01-R01–R08

| Requirement ID | Requirement | Approved decision | Target file | Implemented section | Acceptance test | Evidence |
|---|---|---|---|---|---|---|
| R01 | Prefer official repository and Git worktree; avoid unnecessary clone/init/copy; check existing resources and require approval for standalone repo | D01, D03 | `AGENTS.md`; workflow README; PLAN/COOK/TEST skills | Workspace governance; worktree preflight | T01, T02, T07 | `AGENTS.md:13`; `.agents/skills/cook/SKILL.md:26`; `.agents/skills/test/SKILL.md:20` |
| R02 | Track purpose, task, owner, path, source, creation, status, end and cleanup conditions for generated resources | D02, D05 | Handoff and coordination templates; PLAN/COOK skills | Resource Inventory and shared-resource inventory | T04, T05, T06, T23, T27–T30 | `docs/workflow/templates/handoff.md:32-40`; `coordination.md:13-21` |
| R03 | Avoid duplicate backups; assess recovery; manifest important backups; retention expiry is review only | D04 | `AGENTS.md`; handoff template; PLAN/COOK skills | Backup policy and inventory fields | T03, T04, T16 | `AGENTS.md:16`; handoff template `:36-40` |
| R04 | Centrally manage new worktrees, backups, generated test data, artifacts and temp, with bounded exceptions | D01, D02 | `AGENTS.md`; workflow README; PLAN/COOK/TEST skills | Approved root and resource registration | T04, T05, T18 | `AGENTS.md:14`; workflow README `:91`; TEST skill `:20-21` |
| R05 | Protect parallel work, shared resources, ownership and coordinated writes | D06 | `AGENTS.md`; coordination/handoff templates; COOK/REVIEW skills | Ownership and writing coordination | T06, T12, T13, T23, T27–T30 | `AGENTS.md:17`; coordination template `:13-21`; review skill `:24` |
| R06 | CLEANUP is mandatory lifecycle stage with assessment, approval, execution/verification | D07 | Workflow README; AGENTS; skill index; handoff template | CLEANUP lifecycle stage | T14, T15, T20 | Workflow README `:77-91`; `AGENTS.md:18` |
| R07 | No destructive action without evidence and specific approval; recheck changed resources | D08, D12 | `AGENTS.md`; workflow README; COOK/TEST/REVIEW skills | Destructive gate and remote evidence | T07-T13, T16-T19, T24 | `AGENTS.md:18-19`; workflow README `:83-85`; COOK skill `:38-40` |
| R08 | Track resource/cleanup states; CLOSED only after required work, inventory, disposition and no blockers | D09 | Workflow README; handoff template; REVIEW skill | Cleanup status and closure criteria | T14-T16, T27-T30 | Workflow README `:87-89`; handoff template `:42-51`; review skill `:24` |

### Matrix B — Approved decisions D01–D12

| Decision ID | Approved decision | Implementation evidence | Target file | Test ID | Current status |
|---|---|---|---|---|---|
| D01 | Keep main repo and existing resource locations; centrally manage new generated resources; no retroactive move | Central-root requirement and G02 transition | AGENTS, workflow | T04, T05, T18 | Implemented; previously scenario-tested; retest pending |
| D02 | Per-task handoff inventory; coordination for shared resources; Git metadata for worktrees; no concurrent global registry | Inventory/reference model | Handoff and coordination templates | T06, T23 | Implemented with F02 revision planned; retest pending |
| D03 | Prefer worktree; check/reuse safely; standalone repository needs prior approval and provenance | Repository/worktree rules | AGENTS, COOK/TEST skills | T01, T02, T07 | Implemented; retest pending |
| D04 | Risk/data-type backup policy, manifests, recovery evidence; no automatic deletion at retention expiry | Backup rules and manifest fields | AGENTS, handoff template | T03, T04, T16 | Implemented; retest pending |
| D05 | Resource ID `<task-id>-<purpose>`, branch `<task-id>/<purpose>`, worktree `tttl-<task-id>-<purpose>`; preserve existing naming | Revision 02 implementation: `AGENTS.md:22,26-32`, “Resource Naming and Identification”; prior partial-evidence result remains historical. | AGENTS / Resource Inventory | R01, R02; AC01, AC02; T01, T02, T21 | Revision 01: partial evidence / T21 FAIL. Revision 02: `IMPLEMENTED_PENDING_RETEST`; T21 not run. |
| D06 | Per-task owner; coordinate shared writes; unknown ownership is preserved and labeled | Write-owner instructions and unknown-owner state | AGENTS, coordination template | T06, T12, T13, T23, T27-T30 | Implemented; F02 acceptance fields planned; retest pending |
| D07 | CLEANUP is lifecycle stage seven, after applicable authorized integration/verification, with three steps | CLEANUP section | Workflow README | T14, T15, T20 | Implemented; retest pending |
| D08 | Destructive approval is specific to resource and operation; no automatic deletion | Approval statements and state machine | AGENTS, workflow, handoff | T10-T17, T24 | Implemented; retest pending |
| D09 | Separate functional completion from cleanup; CLOSED requires inventory, valid dispositions and no blocker | CLOSED criteria | Workflow, handoff | T14, T15, T27-T30 | Implemented; retest pending |
| D10 | Minimal S2 documentation scope; no CLEANUP skill if workflow guide suffices | Nine-file governance scope | Nine governance files | T20, T22 | Implemented; retest pending |
| D11 | G01 defines policy; G02 inventories legacy resources; no retroactive cleanup | Transition rule | AGENTS, workflow | T18 | Implemented; retest pending |
| D12 | Tracking ref is not remote proof; remote evidence is time-bound; preserve when unverifiable | Remote evidence caveat and destructive checks | AGENTS, workflow, plan | T09, T19 | Implemented; snapshot historical; retest pending |

### Matrix C — Original acceptance criteria AC01–AC12

| Acceptance criterion | Requirement ID | Decision ID | Target file | Test ID | Evidence | Current result |
|---|---|---|---|---|---|---|
| AC01 — Prefer Git worktree over unnecessary repository creation | R01 | D01, D03 | AGENTS; workflow; COOK skill | T01, T02 | `AGENTS.md:13`; COOK skill `:26` | Prior T01/T02 PASS; retest pending |
| AC02 — Each temporary resource has purpose, task ID and owner | R02 | D02, D05 | Handoff/coordination templates | T04-T06, T23 | Handoff template `:32-40`; coordination `:17-21` | Prior T23 FAIL on handoff acceptance; retest pending |
| AC03 — Prevent duplicate backups | R03 | D04 | AGENTS; PLAN/COOK skills | T03, T04 | `AGENTS.md:16`; COOK skill `:26` | Prior T03 PASS; retest pending |
| AC04 — Centrally manage worktrees, backups and test data | R04 | D01, D02 | AGENTS; workflow; PLAN/TEST skills | T04, T05, T18 | `AGENTS.md:14`; workflow `:91`; TEST skill `:20-21` | Prior T04/T05 PASS; retest pending |
| AC05 — CLEANUP is mandatory | R06 | D07 | Workflow README; skill index | T14, T15, T20 | Workflow README `:77-91`; skill index `:21` | Prior T20 PASS; retest pending |
| AC06 — No deletion without verification and approval | R07 | D08, D12 | AGENTS; workflow; COOK skill | T11, T17, T24 | `AGENTS.md:18-19`; workflow `:84-85` | Prior T24 PASS; retest pending |
| AC07 — Protect parallel AI work | R05 | D06 | AGENTS; coordination; COOK skill | T06, T12, T13, T27-T30 | `AGENTS.md:17`; coordination `:15` | Prior T06/T12/T13 PASS; retest pending |
| AC08 — Track resource lifecycle | R02, R08 | D02, D09 | Handoff/coordination templates | T14, T15, T23, T27-T30 | Handoff `:32-51`; coordination `:17-21` | Prior T23 FAIL; retest pending |
| AC09 — Approval gate and exception path | R07 | D03, D08, D12 | AGENTS; workflow | T01, T09-T11, T17, T19, T24 | `AGENTS.md:13,18`; workflow `:83-85` | Prior scenarios PASS; retest pending |
| AC10 — Preserve existing rules and safeguards | R06, R07 | D07, D08, D10 | AGENTS; workflow; skills | T10, T20, T22 | workflow `:79,84`; Cook skill `:38-40` | Prior T22 PASS with note; retest pending |
| AC11 — No out-of-scope application source changes | R01-R08 scope control | D10 | All nine files; Git status/diff | T25 | Prior TEST observed governance diff plus unrelated dirty files; retest required | Prior T25 PARTIAL; retest pending |
| AC12 — Verify and close task with evidence | R06, R08 | D07, D09 | Workflow and handoff | T14, T15, T27-T30 | Workflow `:87-89`; handoff cleanup record `:42-51` | Prior T15 PASS; retest pending |

### Proposed F02 coordination-template revision (not implemented)

Add a handover subtable in `docs/workflow/templates/coordination.md`, keyed by `RESOURCE_ID`, with `CURRENT_OWNER`, `PROPOSED_RECEIVING_OWNER`, `HANDOVER_SCOPE`, `RESOURCE_STATE`, `HANDOVER_EVIDENCE`, `ACCEPTANCE_STATUS`, `ACCEPTED_BY`, `ACCEPTED_AT`, and `ACCEPTANCE_REFERENCE`. Proposed statuses: `HANDOVER_PROPOSED`, `HANDOVER_AWAITING_ACCEPTANCE`, `HANDOVER_ACCEPTED`, `HANDOVER_REJECTED`, `HANDOVER_BLOCKED`. Keep these distinct from resource and CLEANUP states. Current owner retains responsibility until the receiving owner confirms the exact resource and scope; rejection/non-response leaves ownership unresolved and blocks closure unless the manager records an alternate accountable owner. Recheck state if materially changed. Handover never authorizes deletion, movement, or modification. Only the receiving owner may accept. For shared resources, coordinate all affected owners. No coordination-template edit is authorized in this revision.

### Targeted COOK FIX plan

| Finding | Proposed change | Target file | Acceptance criteria | Regression risk | Rollback |
|---|---|---|---|---|---|
| F01 | Preserve matrices A–C above; no governance change | Existing PLAN artifact | All R/D/AC IDs trace to concrete evidence and test IDs; no unresolved source | Stale line references after template fix | Remove only Revision 01 hunk if explicitly directed; retain original plan/history |
| F02 | Add resource handover acceptance fields and rules described above | `docs/workflow/templates/coordination.md` | T23 and T27–T30 are deterministically testable; old coordination/write-owner rules remain | Duplicate metadata; ambiguity for shared ownership | Revert only the F02-added hunk after diff review |

No other governance file is proposed for COOK FIX. PLAN and handoff may be updated only to append approved revision/cook evidence.

### T25 validation plan for RETEST

1. Capture status, staged/unstaged diff, and untracked inventory without staging; compare to the G01 handoff checkpoint and identify only authorized paths.
2. Inspect all nine governance files' G01 diff against baseline, then inspect PLAN and handoff as untracked text directly. `git diff --check` alone does not cover untracked artifacts.
3. Manually validate Markdown headings, tables (row widths/separators), fenced code blocks, and whitespace in all 11 paths. Use an already installed Markdown checker only if available; do not install tools.
4. Resolve each relative link/reference from its source file; verify referenced target exists. Check heading anchors where referenced. Record unresolved references with exact file/line.
5. Compare current files with baseline and Cook handoff evidence for preserved content; specifically inspect the original six-stage approval rules and all pre-existing non-G01 dirty paths. Do not claim absolute preservation without a captured before snapshot.
6. Verify `git diff --name-status`, cached diff, untracked paths and scoped diff contain only the nine governance paths plus the two authorized task artifacts for G01. Distinguish unrelated existing workspace changes.
7. Scan the 11 files for secrets and personal-account absolute paths; report method and limitations. No file is staged or changed during TEST.

### RETEST plan T00–T30 and independence

After an approved COOK FIX, repeat the entire G01 test set T00–T26, not only F01/F02, and add static policy scenarios T27–T30:

| Test | Scenario | Expected result |
|---|---|---|
| T27 | Handover proposed, not accepted | Current owner remains responsible; no completed transfer or task closure |
| T28 | Receiving owner accepts | Resource ID, receiver identity, exact scope, time and evidence are recorded before transfer is complete |
| T29 | Receiver rejects or does not respond | Existing/manager-designated accountable owner retains responsibility; no deletion; unresolved responsibility blocks closure |
| T30 | Resource materially changes after proposal | Reverify; prior acceptance does not cover changed resource/scope |

Use a separate AI/session for RETEST if available. The tester must inspect source files, PLAN, handoff, and actual diff. A self-declared independent status is insufficient. If the same conversation/runtime performs COOK FIX and RETEST, mark independence `UNVERIFIED` and do not claim independence PASS. Do not create a worktree/repository to manufacture independence. No destructive operations or real handoffs are part of these scenarios.

### Revision 01 completion and approval gate

- F01/F02 status after this planning revision: findings verified; **not resolved**.
- T21/T23: prior `FAIL`; retest not run.
- T25: prior `PARTIAL`; comprehensive plan above; retest not run.
- COOK FIX whitelist proposal: `docs/workflow/templates/coordination.md` only, with PLAN/handoff updates limited to approved append-only records.
- This revision remains `DRAFT`. Original plan approval remains historical and does not approve this revision. COOK FIX and RETEST remain `NOT_GRANTED` until Revision 01 is explicitly approved.

#### Revision 01 approval record

- Original plan status: `APPROVED`
- Revision: `01`
- Revision status: `APPROVED`
- Approval scope: `TARGETED_COOK_FIX`
- Approval reference: `G01_PLAN_REVISION_01_APPROVED`
- Approval received and recorded: `2026-12-11` (actual date; not backdated)
- Previous TEST status: `G01_TEST_FAIL`
- COOK FIX approval: `GRANTED`
- RETEST approval: `NOT_GRANTED`
- REVIEW approval: `NOT_GRANTED`
- Commit / merge / push / cleanup execution approval: `NOT_GRANTED`

The preceding `DRAFT` statement records the revision's status before this approval and is retained as history. This approval does not mark F01/F02 resolved; retest remains required.

## Revision 02 — Targeted D05 and T25 remediation

- Task: `G01-WORKSPACE-GOVERNANCE`
- Stage: `PLAN`
- Revision: `02`
- Revision purpose: `D05 and T25 remediation`
- Revision status: `DRAFT`
- Original PLAN: `APPROVED`
- Revision 01: `APPROVED`
- Latest RETEST: `G01_RETEST_FAIL`
- F01: `OPEN`
- F02: `RETEST_VERIFIED` (retain; no regression evidence)
- Historical evidence limitation: `RECORDED`
- Historical evidence exception: `NOT_GRANTED`
- COOK FIX approval: `NOT_GRANTED`
- RETEST approval: `NOT_GRANTED`
- REVIEW approval: `NOT_GRANTED`

### RP02-01 — Current checkpoint

Read-only checkpoint collected 2026-12-11 before this revision was appended:

- Repository root verified by `git rev-parse --show-toplevel`; branch `Linh`; HEAD `9b7b9104799e0a6c60e1a9c33c7324cb0a021c26`; local tracking ref `origin/Linh` at `f0081441c8dbeca6779432ff23c2987dcfe723f7`; local-ref relationship `0 ahead / 12 behind`.
- Remote HEAD was not queried or synchronized. The supplied 2026-12-11 remote snapshot is historical evidence, not a current remote assertion.
- No staged changes. Working tree is dirty. Nine governance files are modified; PLAN and handoff are untracked. Other modified/deleted/untracked paths are listed in the Revision 02 handoff checkpoint. Their owner is `OWNERSHIP_UNVERIFIED` here; prior reports describe unrelated work but do not provide a complete path-level snapshot.
- Current SHA-256 fingerprints for the eleven G01 files, and their HEAD blob IDs where tracked, are recorded in the handoff. These fingerprints establish only the checkpoint before Revision 02 appends; they do not recreate or prove a past checkpoint.
- Existing worktrees and local refs were read only; no resource was created, moved, or changed.

### RP02-02 — D05 source and gap

The approved D05 text in this plan's Revision 01 Matrix B (`:154`) is: Resource ID `<task-id>-<purpose>`, branch `<task-id>/<purpose>`, worktree `tttl-<task-id>-<purpose>`, while preserving compatible existing naming. Revision 01 explicitly reported implementation as “Partially evidenced in implementation.” Read-only search of the nine governance files found no implemented naming rule for those three resource classes. Metadata fields in the handoff identify resources but do not define their names. The exact D05 convention is therefore verified from the approved PLAN; no separate BRAINSTORM artifact was found among the G01 task artifacts, so the saved approved decision is the source used here.

This omission explains D05's partial status in T21 and keeps F01 open: the matrix must point to an implemented rule, not merely restate the decision. This revision does not alter D05 or introduce the unapproved backup/test/temp naming examples from the RETEST prompt.

### Proposed AGENTS.md patch — not implemented

Insert a short section under Workspace Governance:

```markdown
### Resource Naming and Identification

- Use the approved task-scoped names for new resources: branch `<task-id>/<purpose>`, worktree `tttl-<task-id>-<purpose>`, and Resource ID `<task-id>-<purpose>`. Keep names compatible with existing project conventions; do not rename existing resources.
- Use a concise purpose slug that is portable across supported operating systems. If a name conflicts, add a deterministic suffix such as `-2` to keep it unique. Record the owner in the Resource Inventory, not in the resource name.
- Keep the Resource ID as the traceable key in handoffs and coordination records. Do not put secrets or sensitive data in names. Apply existing tool/project naming conventions to other resource types unless a separate convention is approved.
```

Acceptance: the exact three D05 patterns appear in policy, naming remains task/purpose traceable and unique, existing resources are not renamed, and no extra naming schemes are implied for backup/test/temp artifacts. Target: `AGENTS.md` only.

### RP02-03 — Personal and machine-specific path inventory

Search performed across the nine governance files and two G01 artifacts for Windows profile paths, Unix home paths, and absolute drive paths. Matches:

| File:line | Existing reference | Usage | Classification | Proposed action |
|---|---|---|---|---|
| PLAN `:28` | Local repository root under a Windows user profile | Preflight environment record | `HISTORICAL_EXECUTION_EVIDENCE` | Explicitly normalize to `<REPO_ROOT>` only if approved; keep branch, HEAD, tracking SHA and ahead/behind facts. |
| Handoff `:7` | Repository local root under a Windows user profile | Handoff environment metadata | `HISTORICAL_EXECUTION_EVIDENCE` | Same targeted normalization, retaining repo name and Git identity. |
| Handoff `:70` | Local root under a Windows user profile | Prior TEST baseline | `HISTORICAL_EXECUTION_EVIDENCE` | Same targeted normalization; preserve the historical remote-evidence qualifier. |
| Handoff `:88` | Local root under a Windows user profile | COOK checkpoint | `HISTORICAL_EXECUTION_EVIDENCE` | Same targeted normalization; preserve branch and commit facts. |
| Handoff `:109` | Local root under a Windows user profile | COOK FIX checkpoint | `HISTORICAL_EXECUTION_EVIDENCE` | Same targeted normalization; preserve local-ref and no-sync facts. |
| Handoff `:122` | Local root under a Windows user profile | RETEST checkpoint | `HISTORICAL_EXECUTION_EVIDENCE` | Same targeted normalization; preserve that remote was not rechecked. |
| Handoff `:130` | Local root under a Windows user profile | Recorded T00 command result | `HISTORICAL_EXECUTION_EVIDENCE` | Same targeted normalization; preserve command result and origin URL. |
| Handoff `:164` | Windows profile path prefix | Text of prior T25 finding | `HISTORICAL_EXECUTION_EVIDENCE` | Normalize the quoted path pattern to `<REPO_ROOT>/...`; retain that the finding concerned a personal absolute path. |
| Handoff `:244` | Windows profile path prefix | Text of prior finding F03 | `HISTORICAL_EXECUTION_EVIDENCE` | Same targeted normalization; preserve finding ID, severity, rationale and disposition. |

No operational configuration or instruction depends on these paths. They are historical/evidence references, not secrets or credentials, but expose a machine-specific profile path and are non-portable if the artifacts are committed. No other personal-home or absolute drive path was found in the eleven-file scan, apart from the other listed historical occurrences. Existing repository-relative references are `PORTABLE_REFERENCE` and require no change. No finding is classified as an operational hard-coded path; the historical references still need an explicit handling decision for T25.

#### Proposed minimal normalization — approval required

If approved, replace only the listed path literals in the existing PLAN and handoff with `<REPO_ROOT>` (or `<REPO_ROOT>/...` where a path suffix is meaningful), and append a dated Revision 02 redaction note stating the scope, portability/privacy reason, affected record line ranges, and preserved technical facts. Keep every original stage result, timestamp, branch, SHA, remote-evidence qualification, finding, and approval unchanged. Do not rewrite stage narratives or remove the fact that a local root was verified. This is a targeted edit to historical text, not an append-only update; because the handoff is append-only, obtain explicit project-manager approval for this precise redaction before COOK. Without that approval, leave the historical records unchanged and report the T25 path criterion as unresolved; do not self-grant an exception.

### RP02-04 — T25 historical evidence boundary

| Assessment area | Evidence available | Status | Conclusion |
|---|---|---|---|
| A. Current G01 scope | Current status/diff shows the nine governance paths; PLAN and handoff exist as untracked G01 artifacts. COOK FIX handoff reports the coordination change and authorized three-path scope. | `PARTIALLY_VERIFIED` | Current scope can be enumerated; current status alone does not prove who created every earlier hunk. |
| B. Revision 01 COOK FIX scope | Current coordination diff is 22 added lines; handoff records PLAN approval before that fix and says only coordination plus authorized PLAN/handoff records changed. | `REPORTED` / `PARTIALLY_VERIFIED` | The present coordination hunk is inspectable, but no captured pre-fix content hash/path-level snapshot independently proves every prior file state. |
| C. Preservation of non-G01 work | Current status includes unrelated modified, deleted and untracked content; previous reports say the worktree was already dirty. No evidence here proves exact content preservation for every path. | `UNVERIFIED` for exact preservation; `REPORTED` as pre-existing | Absence of proof is not proof of a scope violation. No affirmative evidence of G01 modifying those paths was found in the authorized change record, but full non-violation cannot be asserted. |
| D. Recovery of pre-COOK FIX history | HEAD blob IDs, current diff, PLAN/handoff narratives and the older remote snapshot exist. They do not capture the exact pre-COOK FIX local state of all eleven files and unrelated paths. | `HISTORICAL_EVIDENCE_LIMITATION` | Do not fabricate a snapshot or backup. The missing past state cannot be reconstructed reliably from the present checkpoint. |

Do not infer an actual scope violation solely from the missing snapshot. Equally, do not mark historical preservation fully verified. Project manager decision required: continue searching existing authorized logs/snapshots, or explicitly accept this bounded historical-evidence limitation for T25. `Historical evidence exception: NOT_GRANTED` until that decision is recorded.

### RP02-05 — Future checkpoint protocol

Before COOK FIX, record in the existing handoff only: HEAD, tracking ref and local ahead/behind; full `git status --short --branch`; staged and unstaged path lists; all eleven G01 paths with status and SHA-256 fingerprints (and HEAD blob IDs for tracked files); outside-G01 status paths with ownership marked `VERIFIED` only where supported, otherwise `OWNERSHIP_UNVERIFIED`; and the exact authorized write whitelist. Recompute after COOK and compare. Do not record file contents, secrets, or sensitive test data. This checkpoint proves only changes from that point forward and cannot substitute for the missing historical pre-COOK FIX snapshot. No registry, backup, archive, repository, or worktree is created.

### RP02-06 — Proposed COOK FIX Revision 02 scope

| Finding | Proposed change | File | Acceptance |
|---|---|---|---|
| F01 / D05 | Add the three previously approved naming forms and compatibility/uniqueness safeguards from the patch above | `AGENTS.md` | D05 maps to concrete policy lines; T21 can verify exact approved names without introducing unapproved type-specific schemes. |
| F03 / T25 path portability | Targeted normalization of the nine historical path references listed above, only after explicit approval of the exact redaction and append-only-history exception | Existing PLAN and handoff | No personal absolute path remains in the 11-file scan; a dated note preserves why and what was normalized; all technical facts and stage results remain truthful. |
| F04 / historical scope limitation | Record manager's decision and any additional pre-existing evidence found; no retrospective claims or fabricated baseline | Existing handoff | T25 reports `VERIFIED`, `PARTIALLY_VERIFIED`, `REPORTED`, `UNVERIFIED`, and `HISTORICAL_EVIDENCE_LIMITATION` accurately; exception remains ungranted unless explicitly approved. |

Maximum proposed write paths: `AGENTS.md`, this existing PLAN, this existing handoff. No coordination-template change; F02 stays `RETEST_VERIFIED`. No new artifacts/directories, no resource creation, no source/config/dependency changes, no commit/merge/push/cleanup.

### RP02-07 — Final RETEST acceptance criteria

After Revision 02 COOK FIX approval and implementation, a newly assigned session that did not perform either COOK must inspect actual content and rerun T00–T30. T21 must confirm all 32 rows map to implemented requirements, including D05 exact names and line evidence. T25 must inspect all eleven files, path portability/redaction history, Markdown/links, full authorized scope diff, checkpoint comparisons, and the explicit manager disposition of historical evidence. Preserve prior 28 passing outcomes and specifically rerun F02/T23/T27–T30. Do not convert an accepted evidence limitation to PASS unless the manager explicitly defines that acceptance and the test result is reported with that condition. Do not add test IDs, create worktrees/repositories, or claim independence absent separate-session evidence. No RETEST approval is granted by this plan.

### Revision 02 gate and status

- Revision status: `DRAFT`; no approval is implied by approval of the original plan or Revision 01.
- F01 remains `OPEN`; F02 remains `RETEST_VERIFIED`.
- Historical evidence limitation: `RECORDED`; exception: `NOT_GRANTED`.
- COOK FIX, RETEST, REVIEW, commit, merge, push, cleanup and G02: `NOT_GRANTED`.
- Required manager decisions: approve Revision 02; approve or reject the exact historical-path normalization (including handoff append-only exception); decide whether existing logs/snapshots should be searched further or accept the bounded historical-evidence limitation. No choice is preselected as approved.

#### Revision 02 approval record — received 2026-12-11

- Original PLAN: `APPROVED`
- Revision 01: `APPROVED`
- Revision 02: `APPROVED`
- Approval reference: `G01_PLAN_REVISION_02_APPROVED`
- Approval scope: `TARGETED_COOK_FIX`
- QD01: approved implementation in `AGENTS.md` of the three already-approved D05 naming forms only.
- QD02: `G01_HISTORICAL_PATH_NORMALIZATION_APPROVED`; exactly nine identified historical path references may be normalized. This is the sole append-only exception, limited to path literals; no other historical fact may be edited.
- QD03: `G01_HISTORICAL_EVIDENCE_LIMITATION_ACCEPTED`; applies only to the unavailable path-level snapshot before COOK FIX Revision 01. It does not prove absolute preservation, excuse scope/ownership checks, or waive remote verification, independent RETEST, or any destructive-operation gate. Do not claim full historical verification.
- Historical path normalization: `APPROVED_WITH_LIMITED_APPEND_ONLY_EXCEPTION`
- Historical evidence limitation: `ACCEPTED_WITH_LIMITATIONS`
- COOK FIX approval: `GRANTED`
- RETEST / REVIEW / commit / merge / push / cleanup execution: `NOT_GRANTED`
- Approval was received and recorded on the actual environment date 2026-12-11. No earlier date is claimed.
- Earlier Revision 02 `DRAFT` fields above record the pre-approval state and are retained as history; this approval record is the current Revision 02 status. No higher-level repository rule prohibiting QD03's bounded historical evidence acceptance was found during preflight.

#### Revision 02 implementation checkpoint and D05 evidence

Pre-write checkpoint on 2026-12-11: branch `Linh`; HEAD `9b7b9104799e0a6c60e1a9c33c7324cb0a021c26`; local tracking ref `f0081441c8dbeca6779432ff23c2987dcfe723f7`; local refs `0 ahead / 12 behind`; no staged changes. Remote was not rechecked; the supplied remote snapshot remains historical. Current hashes and wider worktree state are recorded in the handoff checkpoint. The three authorized targets are owned by G01; other dirty paths remain outside scope and are not altered.

Implement only the approved D05 forms in `AGENTS.md`: Resource ID `<task-id>-<purpose>`; Git branch `<task-id>/<purpose>`; worktree directory `tttl-<task-id>-<purpose>`. Include a concise task/purpose traceability rule, uniqueness check and collision suffix per approved convention, owner in Resource Inventory, portable OS-safe names, no secrets, and apply only to new resources; never rename existing resources. No additional naming scheme for backups, test artifacts or temp directories is authorized.

After implementation, append the exact evidence path/section to Matrix B D05 and map it to R01/R02, AC01/AC02 and T21. Preserve prior `Partially evidenced` and prior TEST results as history; record current states only as `D05: IMPLEMENTED_PENDING_RETEST`, `F01: REMEDIATION_IMPLEMENTED_PENDING_RETEST`, `F02: RETEST_VERIFIED_PREVIOUS_RUN`, `T21: RETEST_PENDING`, and `T25: RETEST_PENDING`.

Revision 02 COOK FIX checkpoint: D05 is `IMPLEMENTED_PENDING_RETEST`; F01 is `REMEDIATION_IMPLEMENTED_PENDING_RETEST`; F02 is `RETEST_VERIFIED_PREVIOUS_RUN`; T21 and T25 remain `RETEST_PENDING`. No formal RETEST result is claimed.

## G01-INTEGRATION — Approved integration plan and snapshot preparation

### Integration approval record — 2026-12-11

- Integration plan: `APPROVED` (`G01_INTEGRATION_PLAN_APPROVED`); approved approach B.
- Approved workspace root: `<WORKSPACE_ROOT>` (the manager-designated local path; not embedded as a personal absolute path in this tracked artifact).
- Approved resource: `TASK_ID=G01`; `RESOURCE_ID=g01-integration`; `RESOURCE_TYPE=Git worktree`; `BRANCH=g01/integration`; `WORKTREE=tttl-g01-integration`; `OWNER=Codex, assigned G01-INTEGRATION executor (runtime/session ID unavailable in tool context)`; `PURPOSE=integrate the 11 accepted G01 files`; `SHARED_USAGE=G01_ONLY`; `STATUS=APPROVED_PENDING_CREATION`; `RETENTION=until remote verification and separately approved cleanup`.
- Approved baseline: `f0081441c8dbeca6779432ff23c2987dcfe723f7`.
- Authorized I1/I2 only: append this existing plan and handoff; create the approved root and worktrees directory if absent; create one worktree and one branch at the approved path; transfer exactly the nine governance files and the existing G01 plan/handoff; append integration evidence to the destination handoff; validate the snapshot.
- Not granted: staging, commit, merge, push, PR creation, source `Linh` synchronization, cleanup execution, or G02.
- Approval was received and recorded on 2026-12-11; no earlier effective date is asserted.

### I1/I2 execution plan and pre-write checkpoint

Pre-write checkpoint on 2026-12-11: repository root is the current repository; source branch `Linh`; source HEAD `9b7b9104799e0a6c60e1a9c33c7324cb0a021c26`; tracking ref `f0081441c8dbeca6779432ff23c2987dcfe723f7`; live read-only `git ls-remote` returned the same approved remote SHA; local HEAD is an ancestor of that SHA and local refs are `0 ahead / 12 behind`. Index has no staged paths. Working tree remains dirty with many non-G01 paths, which are excluded from transfer and must remain untouched. Remote artifact paths for this G01 plan and handoff are absent at the approved snapshot. All nine governance baseline blobs match remote 9/9; their working-tree SHA-256 values and the two artifact fingerprints are recorded in the integration handoff checkpoint. SHA-256 byte fingerprints are not Git blob IDs; comparisons must use like-for-like fingerprints and account for Git filters/line endings.

The approved workspace root and target worktree do not exist at preflight. The parent directory is present and is not reported as a reparse point; the approved root is outside the repository. The target branch `g01/integration` is absent, and no registered worktree uses the target path. Existing registered worktrees belong to other named project tasks or have unverified ownership and are not reused. No existing resource is overwritten. No external Git hooks path or custom attributes file is configured; `core.autocrlf=true`, so destination byte fingerprints and Git-cleaned blob content must both be checked.

After recording I1, create only `<WORKSPACE_ROOT>`, its `worktrees` child, and `worktrees/tttl-g01-integration` with branch `g01/integration`, based exactly on `f0081441c8dbeca6779432ff23c2987dcfe723f7`. Copy the 11 explicitly listed paths individually; do not recursively copy parent directories, `.git`, environment files, caches, outputs, or any other path. Do not stage. Stop if remote SHA, source fingerprints, ownership, collisions, or scope change.

After transfer, verify the destination branch and HEAD, clean initial state, exact 11 G01 paths (nine tracked modifications and two untracked artifacts), no staged paths, no out-of-scope changes/deletions, matching source/destination fingerprints at copy time, `git diff --check`, relevant file attributes/line endings, and governance compatibility with the remote baseline. Append the transfer record only to the destination G01 handoff. The source handoff remains unchanged after the authorized source append and is retained; it is not a second active writer. Recheck the primary repository branch, HEAD, index and status against the pre-write checkpoint. No cleanup is part of I2.

### Integration approval gates

| Gate | Scope and exit condition | Permission |
|---|---|---|
| I1 | Approved plan, baseline, owner, resource, and exact 11-path scope recorded in the existing plan and handoff | Granted by `G01_INTEGRATION_PLAN_APPROVED` |
| I2 | One approved worktree/branch from the approved baseline; exact 11-file transfer and snapshot verification; source preserved | Granted by this approval, subject to preflight |
| I3 | Review exact diff/index and stage only the approved 11 paths | Staging and commit approval not granted |
| I4 | Recheck remote HEAD, ancestry, branch protection and PR policy immediately before integration | Push/PR approval not granted; branch policy not verified here |
| I5 | Verify remote commit SHA, ancestry, diff scope and integrated content | Future read-only verification after separately authorized integration |
| I6 | Inventory resources and assess ownership, retention, recovery, shared use and cleanup conditions | Cleanup execution approval not granted; any destructive act needs resource-specific approval |

The source `Linh` checkout is not synchronized after integration. Preserve its G01 modifications, untracked plan/handoff, and all unrelated task data until ownership and duplicate-content handling are separately approved. Remote success does not authorize deleting or restoring any local path. G01 is not `CLOSED` while this resource or another in-scope responsibility remains unresolved.

### Gate I3 approval record — 2026-12-11

- Approval: `G01_INTEGRATION_COMMIT_APPROVED`; Gate I3 only. Owner/executor: Codex, assigned G01-INTEGRATION executor (runtime/session identifier unavailable in tool context; not fabricated).
- Approved parent and integration HEAD at preflight: `f0081441c8dbeca6779432ff23c2987dcfe723f7`; branch `g01/integration`. Live remote `refs/heads/Linh` matched this SHA. Source `Linh` remained at `9b7b9104799e0a6c60e1a9c33c7324cb0a021c26`, with no staged changes.
- Pre-approval artifact fingerprints: PLAN SHA-256 `133DA6D5C245B94454EB322A7586D6F0431A5087A6CD3CAC141AF68C7173478F`; handoff SHA-256 `1A084A054E50AF72E5C1805D1E4FFFD949F77DB345AB9A2844D6607417CBA2BC`. Nine governance byte fingerprints remain those recorded in the I2 transfer table; they were rechecked and matched 9/9. Git-normalized content is distinct from raw-byte SHA-256; `core.autocrlf=true`.
- Exact authorized paths: `AGENTS.md`; `docs/workflow/README.md`; `docs/workflow/templates/handoff.md`; `docs/workflow/templates/coordination.md`; `.agents/skills/README.md`; `.agents/skills/plan/SKILL.md`; `.agents/skills/cook/SKILL.md`; `.agents/skills/test/SKILL.md`; `.agents/skills/review/SKILL.md`; `docs/plans/2026-12-11/g01-workspace-governance.md`; `docs/handoffs/2026-12-11-g01-workspace-governance.md`.
- Allowed: append this approval record and matching handoff entry, stage exactly the 11 paths above, create one commit with the approved message/body, and verify that commit. No governance edits or other path changes are authorized.
- Commit message: `docs(governance): establish workspace resource lifecycle policy`.
- Commit body: `Task: G01-WORKSPACE-GOVERNANCE`; define workspace resource naming, ownership, backup retention, handover, approval gates, and cleanup lifecycle; include approved plan revisions and independent RETEST/REVIEW evidence with accepted historical evidence limitations.
- Not granted: push, PR, merge, source `Linh` synchronization, cleanup execution, or G02. Remote SHA must still be verified before any later integration gate. No commit SHA is claimed in this pre-commit record.
- Approval was received and recorded on 2026-12-11; no earlier effective date is asserted.
