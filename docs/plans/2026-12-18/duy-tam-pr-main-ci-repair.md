# Duy Tam PR conflict and required-CI repair

Status: APPROVED by the user's explicit request to repair own conflicted PRs and make CI pass.

Scope: PRs #44, #46, #47, #48, #49 and #50 only. Merge verified main fbde8df254f3022419dcf58229f1c5e47f6f3b5c into each existing feature branch without rewriting history. Preserve each feature, main authorization/transaction/publication safeguards, and the complete frontend tree from main. Do not merge any PR, deploy, modify another author's branch, relax rules, or manufacture check results.

Scout found 233+ upstream commits and conflicts in workflow scope, upload, properties and conversation contracts/persistence. Preserve both sides' backend behavior; use current main scope architecture and keep D03 helper, ancestry restrictions, unrelated exact blob pins and default-deny intact. Update only reviewed feature blob pins and exact new feature/CI paths. A normal merge plus its tightly coupled resolutions and required-CI integration is atomic to avoid an incomplete merge checkpoint.

CI: use only frontend.yml, ci-required.yml and verify-ci-candidate.mjs from CI01 PR #58 (404ec05e0cbbaf8aab39d95695efeca35cfc7dd3) as reviewed reference, without importing the PR. These jobs execute actual tests, preserve required context names and test the actual GitHub merge candidate. Add main to Document PR triggers and validate candidate identity in all six jobs. Keep failures fatal. Test candidate validation against valid, incomplete, stale and head-only fixture checkouts.

Acceptance: no unresolved conflicts; frontend has zero delta from verified main; own feature behavior and main guards preserved; scoped independent review; root regression/typecheck, affected Python/Java/native checks, unchanged frontend verification; diff/secret checks; normal push to each original branch; verify six required contexts on current pushed heads. Record PASS/FAIL/SKIP without overstating Docker evidence. Local commit is not CI acceptance or human merge approval.
