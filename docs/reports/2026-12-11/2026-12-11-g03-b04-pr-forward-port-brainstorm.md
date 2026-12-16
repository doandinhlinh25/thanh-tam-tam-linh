# Brainstorm: G03-B04 PR15/17/18 target-specific integration

## Problem statement

The requested Linh baseline is behind current `main`; three merged PRs have features absent from the target tree. Their commit histories and file scopes are not interchangeable. In particular, `integrate/pr18-20261203` is a 14-commit, 102-file mixed branch. The task is to identify and plan selective ports without changing source or Git state.

## Goals and non-goals

**Goals**

- Reconcile PR15 demo course-chat UX with Linh's existing student workspace.
- Review and target-specifically evaluate PR17 Auth capabilities and PR18 scoped Actor Delegation.
- Keep each PR's commits/files isolated, with explicit tests, security regression coverage where applicable, independent review, push/PR gates and cleanup assessment.

**Non-goals**

- Merge all of `main`, merge the mixed PR18 branch, modify any PR, create a PR, commit, push, cherry-pick, deploy or migrate production data.
- Implement live chat/backend features from PR15; the PR states it is fixture-only.
- Treat inherited dependency audit advisories as resolved or expand scope to upgrade dependencies.

## Requirements

### Confirmed

- User request: compare PR15/17/18 to `Linh` at `c902d28b68252f1c4b77e2f508df9759bb22a3f8`, verify actual remote, produce PR-specific plans and exact allowlists; do not perform integration actions or create repository/worktree/backup resources.
- User request: do not use `integrate/pr18-20261203` as an atomic integration unit.
- Root governance: preserve local changes and do not automatically commit/push/merge/PR; G01 requires explicit authorization before destructive cleanup.
- PR descriptions: PR15 is demo-only; PR17 has six Auth security/account capabilities; PR18 has Auth-issued scope-bound delegation, Tenant live authorization and a Java Document adapter.

### Proposed

- Treat product/source/test files as the forward-port allowlist; retain PR-specific docs only when a later review finds them necessary to operate or verify the feature.
- Require independent review and target-specific checks before any push/PR request.
- Recheck Linh SHA, remote state and dirty work before implementation. Keep existing user changes untouched.
- Apply PR15 first, then reconcile PR17, then PR18, because #17/#18 share Auth service seams. This order is a risk-control proposal, not a claimed feature dependency.

### Assumptions

- G03 Coordinator will assign a target integration owner and independent reviewer for each PR; neither is inferred from PR authorship.
- The eventual authorized Cook stage will have an approved isolated location or a safe method to work without disturbing existing user changes. No new resource is assumed available today.

## Options and trade-offs

| Option | Complexity / compatibility | Security and risk | Assessment |
|---|---|---|---|
| A. Port each PR's allowlisted product/test files onto Linh, one scope at a time, reconciling existing target implementations | Moderate; preserves target architecture and makes conflicts visible | Strongest auditability; permits security review and rollback per feature | Recommended |
| B. Merge current `main` into Linh | Low initial effort; imports many unrelated changes since baseline | Very high scope, compatibility and review risk; expressly outside request | Reject |
| C. Merge `integrate/pr18-20261203` | Superficially convenient | Imports 14 commits/102 files, including PR15, PR17, docs and CI alongside PR18; cannot isolate actor delegation | Reject |

## Recommendation

Option A. Keep three separate candidate integrations. Use the PR metadata/commit and exact changed-file lists, then manually reconcile against Linh. Do not assume commit ancestry equals feature parity or that a main-branch merge makes a feature ready for Linh. Target classifications: PR15 `NEEDS_RECONCILIATION`; PR17 `NEEDS_REVIEW`; PR18 `NEEDS_REVIEW`.

## Edge cases and failure modes

- Linh has a student workspace, so PR15 needs behavior-level comparison: course switching, drafts/history, retry/error distinction, feedback, citation modal accessibility and responsive states.
- PR17 Auth changes overlap existing Linh Auth behavior; verify old session/cookie/CSRF compatibility, account state transitions, migration/index behavior and MFA recovery/secret configuration.
- PR18 must fail closed for invalid/expired/revoked/wrong-scope delegation, bad service credentials, Auth/Tenant dependency errors and malformed responses. Never forward browser cookies to Tenant/Auth downstream. Recheck course access live; do not cache an allow decision.
- Do not infer a PR18 dependency on PR17; PR18 description explicitly says it does not silently import PR17. Still reconcile shared Auth source files in a target-specific integration.
- Current `main` and remote `Linh` may advance before Cook. Recompute baseline and allowlist applicability before writing.
- Existing dirty and untracked user files must not be overwritten, stashed, cleaned or included by broad staging.

## Acceptance criteria

1. Each PR has a verified author, base/head/merge SHA, feature summary, changed-file allowlist, available review/CI/test evidence and Linh comparison.
2. The plan never includes a whole-main merge or a merge of `integrate/pr18-20261203`.
3. PR15, PR17 and PR18 have separate ordered tasks, owner assignment gate, conflicts/dependencies, test matrix and independent review gate.
4. PR18 plan includes security regression checks for scope isolation, token lifecycle, live authorization, downstream credentials/cookies and fail-closed dependency handling.
5. Push/PR occurs only after test, independent review, coordinator approval and a later explicit push/PR authorization.
6. Cleanup is assessed after any future authorized work; deletion requires explicit approval for each exact resource.

## Unresolved decisions

- Who is the target implementation owner and independent reviewer for each PR? Recommend assignment by G03 Coordinator before Cook.
- Whether the PR15 fixture-only UX is still product-required on Linh? Recommend keep it as a separately reviewable candidate because the request explicitly names PR15; coordinator may mark it `NOT_REQUIRED` before Cook if priorities changed.
- The approved centralized resource root is not configured in the available instructions. No new worktree, backup, temporary test data or generated resource may be planned until configured/approved. Recommend configure it before Cook or use an already authorized resource after checking ownership.

**Direction in this record:** proposed separate target-specific ports. This is a draft recommendation; the plan remains `DRAFT` and does not authorize implementation or external writes.
