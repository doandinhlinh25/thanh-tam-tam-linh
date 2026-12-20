# Linh – Auth scope and Variant A
Status: APPROVED (local implementation requested 2026-12-19). Independent review pending.

## 1. Objective
Resolve #7 first, then #6 on codex/linh-ingestion-retrieval.
## 2. Scope
Local candidates only. Preserve D03 and other owners' rules. No push or merge.
## 3. Current state
adba40e, fetched main 6e077cb1. Existing Scout and handoff apply. Per-file gate rejects 12 paths. Document vector-search remains provisional.
## 4. Design
Use explicit Git blobs and regular file modes, retaining earlier protections. Keep provider closed without trusted capability.
## 5. Files
Auth scope script, workflow pin and test/ci-approved-d03-scope.test.js. Retrieval clients and integration tests as needed.
## 6. Order
Gate regression and negative tests first. Verify the HTTP adapter and readiness independently next.
## 7. Dependencies
Git Bash, Node, locked Python environment. CI01 review and an approved Document API remain external.
## 8. Checks
Run node --test test/ci-approved-d03-scope.test.js, actual diff through Bash, pytest and Ruff.
## 9. Risks
Refuse unrecognized paths, dirty files and content changes. No upload-health proxy for vector availability.
## 10. Acceptance
Local gate accepts intended content only. No cross-request credentials or unverified candidate release. Deployment requires real provider evidence.
## 11. Recovery
Revert individual commits after review. No live database changes.
## 12. Evidence
Record local results, remaining gates and review in handoff.
