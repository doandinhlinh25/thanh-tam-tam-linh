# SEC01 dependency remediation

- Task ID 2026-12-16-sec01
- Status APPROVED (Leader full execution authorization, 2026-12-16)
- Baseline a4006a60e4aa650abc5db10f54a1a8d6686f210b
- Inputs CI01 SEC01 advisory handoff and root/frontend audits

## 1. Objective
Remove confirmed dependency findings and unblock CI01 publication after independent review.

## 2. Scope
Target dependency manifests, lockfiles, necessary compatibility changes and evidence. Preserve business logic, CI01 and other tasks.

## 3. Current state
Root audit reports 12 package findings. Frontend has a separate lockfile. Node 22 is used in CI.

## 4. Design
Prefer compatible patches and targeted parent upgrades. Use a scoped driver override where necessary. Upgrade majors only where no compatible fix exists.

## 5. Files
Root and affected workspace manifests and lockfile, apps/web manifests and lockfile, necessary compatibility tests, SEC01 documentation.

## 6. Tasks
1. Remediate MongoDB and verify full backend regression.
2. Remediate remaining backend advisories and verify.
3. Remediate frontend independently and verify build, typecheck, tests and E2E.
4. Audit both trees, independently review, commit and publish through protection.

## 7. Prerequisites
Verified origin/main, one isolated worktree, existing Node and npm, network access.

## 8. Verification
Use clean npm ci, npm test, npm run typecheck, frontend build/typecheck/unit/E2E, audits and diff/secret checks. Exercise Mongo transactions, tenant isolation and recovery through the relevant integration suites.

## 9. Risks
Driver and mail major changes may affect runtime behavior. Verify installed versions and regression results; retain security gates.

## 10. Acceptance
All required audits clean or valid independently authorized residual decisions, tests pass, review approves, protected remote CI passes.

## 11. Recovery
Retain each coherent local checkpoint. Revert a defective checkpoint through a new reviewed commit when necessary.

## 12. Completion
Record commits, tests, advisory mapping, independent review, remote verification and cleanup assessment in the handoff.
