# Tenant–Chat quota integration

## Scout / approved decisions
User requested completing PR66 Tenant/Chat contract and tenant/user allowance, avoiding duplicate counting. Main 430c205; own PR66 head33d848e. Read existing policy, consumer and contract. Reuse policy in own new branch, keep all other branches/frontend unchanged. Approved plan: ../plans/2026-12-21/duy-tam-tenant-chat-quota.md. Tenant sole production allowance authority; local mode development only; keep inference/answer analytics. No remote merge/push or production migration requested.

## Cook
Dependency integration and runtime/contract tests completed.


## Dependency integration
Local dependency merge b48cde4, main430c205 + own PR66head33d848e. Four conflicts resolved additively; Notification behavior/suite and Gateway test allowance preserved. Independent review approved; build PASS, policy Mongo tests31/31, root62PASS/10 existing platform skips. No remote branches changed.

## Consumer implementation
Settings enforce one deployed Tenant authority; .env.example selects Tenant. Success snapshots/correlation validated, legacy replay supported, context/credential/rollout failures mapped safely. No local fallback. Existing operation IDs, analytics and course authorization reused. Reporting mismatch corrected: Tenant allowance comes from Vietnam-day ledger; UTC answer analytics retained. New real Python->Tenant HTTP->native Mongo fixture covers caps, races, no duplicate count, lost acknowledgement retry and revocation. Synthetic Auth/AI only. Initial fixture cleanup pipe hang fixed by closing owned stdin and verifying child exit; 51 targeted tests including cleanup now PASS. Full regression and independent review completed; see final results below.


## Final completion 2026-12-22
T1–T4 completed. Current main aa2f21a integrated locally as2f162c7, preserving all Retrieval and prior Gateway work. Final npm test/typecheckPASS; Python718PASS/2existingpermission skips; focusedquota/client84PASS; Operations13PASS; Java239total0failures43localDocker skips; Ruffcheck/formatPASS; scopegatePASS. Independent reviewer /root/quota_scope_review APPROVE after fixing timestamp overflow; report ../reports/2026-12-22/duy-tam-tenant-chat-quota-review.md. Test evidence: ../reports/2026-12-22/duy-tam-tenant-chat-quota-test.md.

Gate adds only15 exact old/current/new reviewed regular-file snapshots; all prior protected cases remain unchanged below. Final pin7602d52dfce1f012f9dc66564e61fb356fc472d3, D03 helper unchanged. No frontend, Retrieval, Document runtime or package-lock edits. Native fixtures verify owned-process cleanup; no production migration/secret change. Remote CI and Docker deployment not executed. Local feature commit/parents/files/checks recorded after commit under ignored .test-data/tenant-chat-quota/final-commit.json. No push, new PR, remote PR66 merge or main merge performed for this task.


## Authorized PR delivery follow-up
User explicitly authorized push, PR, review, CI fixes/conflicts and merge after checks. Fresh main4a62035 adds PR92 conversational Chat. Merged it into this feature branch, preserving pipeline/controller exactly; resolved only the Auth workflow gate checksum conflict. All original quota snapshots and latest-main protected checks retained; merged gate pin1ff077291babcc2fdb6accff6d83fb959cd5108c. Independent merge review found no defect and confirmed quota precedes both Chat paths. Fresh local checks:767PythonPASS/2existingpermission skips;31policyMongoPASS;62rootPASS/11existingWindows skips; RuffcheckPASS/232filesformatted; actual BashscopegatePASS; no unmerged paths. Current-head remote CI remains required before main merge. No production migration/deployment is authorized by this PR delivery request.


## PR94 CI repair
First Gateway CI failed before testing because Maven Central returned429 while building Document; cleanup/secret/credential cleanup passed and a normal rerun was requested. Chat CI exposed Mongo binary cold-download progress on stdout, corrupting the fixture JSON control channel. Fix reserves the original bound stdout writer for RPC and redirects diagnostics to stderr before replica startup. A startup diagnostic exercises this path on every run, with a new assertion that diagnostics reach stderr and the synthetic credential does not. JSON parsing and all quota assertions remain strict. Independent review verified FD1/FD2 behavior;85 focused tests and full Ruffcheck PASS. Only the two fixture snapshots and matching gate checksum are updated; production code and other protected checks stay unchanged. Current-head remote CI must rerun before merge.
