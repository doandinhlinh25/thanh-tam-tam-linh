# P06 document upload authorization handoff

The Leader approved the scoped contract recorded in
[ADR 0003](../decisions/0003-gateway-document-upload-authorization.md).
This handoff supersedes the blocker in the December 15 checkpoint.
D03 owns M13/M14 acceptance and the upload-to-pages pipeline.

## Integration

Branch `feat/public-tenant-course-gateway`, worktree `tttl-p06-upload-gateway`.
Integrate the following commits in order if the checkpoint is already present.

- `e227031` — scoped Tenant lookup and session/CSRF verification
- `445646e` — Kong integration, OPA policy and configuration
- `628eb11` — real HTTPS fixture and fault tests
- `b9551a4` — credential cleanup

If the checkpoint is absent, include `916d12e` and `5f863ef` first.
Use the handoff commit as well for the documentation. Preserve commit order and
check for overlapping changes before integration.

## Contract and configuration

Tenant exposes only POST /internal/authorization/gateway-document-upload to
GATEWAY_TENANT_TOKEN. The request contains courseId, requestId and the fixed
action document:upload. Tenant resolves course ownership and checks current
membership, active course, Auth session, allowed Origin and session CSRF.
The response binds subjectId, tenantId, courseId, action and verification flags
to requestId. Kong validates these fields and sends structured facts to
OPA /v1/data/saas/upload/decision. Document still checks authorization itself.

Files are under `infrastructure/gateway/kong`, `infrastructure/gateway/opa/policies`
and `services/tenant-service`. The original Document operation remains unchanged.
Configure a unique random GATEWAY_TENANT_TOKEN on Tenant. On Kong, configure
GATEWAY_UPLOAD_CONFIG as base64 of JSON with token and origins fields.
Use exact origins matching Tenant ALLOWED_ORIGINS. Keep both values secret.
The token must have at least 32 characters. Keep upstream and OPA private.
OPTIONS performs preflight only. No authorization results are cached.

## Sandbox and evidence

From the P06 worktree run `npm ci`, `npm run build`, then
`npm run test:gateway-auth`. Docker Compose and OpenSSL are required.
The runner generates isolated credentials, networks and data and removes its
resources after the run. It writes sanitized logs and a report under
`.test-data/duy-tam-gateway-<id>/`. Keep the report and logs for integration review.

The full HTTPS run at code commit `628eb11` passed upload, revocation,
direct network isolation, Tenant/OPA outages, malformed and mismatched facts,
OPA deny/undefined/malformed/timeout, and existing Tenant read regressions.
Evidence is in `.test-data/duy-tam-gateway-d61e3eb32939/` including
`report.json`, `sanitized.log` and `steps.log`. That run preceded the cleanup
commit. Run the same command at the handoff HEAD for final evidence.
The root npm test, build and typecheck also passed. Config tests passed on
Linux Node 22. The Windows Git Bash process returned 3221225794 in one
pipeline test; the Linux run exercised the same test successfully.

## Resource inventory

Task p06-upload, owner Codex. Worktree tttl-p06-upload-gateway and branch
feat/public-tenant-course-gateway remain KEEP for D03 integration.
Baseline 9ca4023fa3835cfc068fdb26ff5d948f6ed48777, created 2026-12-15
in the centralized worktree directory. Retain sanitized test evidence until
the integration owner accepts it. Test containers, networks, volumes and
task image tags are removed by the runner. Generated credentials are removed
after cleanup. No shared Docker resources should be removed.

The full upload-to-pages pipeline and D03 acceptance remain with D03.
No production deployment or remote publication was performed.
