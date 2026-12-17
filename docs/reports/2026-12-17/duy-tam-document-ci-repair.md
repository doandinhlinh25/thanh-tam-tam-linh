# Duy Tâm Document CI repair

User authorized checking own open PRs, fixing failures and pushing each own
branch. Scope: the shared isolated sandbox/Document CI prerequisites, not app or
frontend behavior. No merge, deployment, protection changes or other authors'
branches. No CI01 changes imported wholesale from PR #58.

## Confirmed failures and fix

Manual Document workflow on the old feature heads exposed two issues. Auth
startup always validates getMfaConfig(), but the sandbox generated no MFA key,
key ID or issuer and passed none to the Auth container. Docker marked Auth
unhealthy, so smoke/fixtures failed and U1-U7 could not run. Separately, the
Document workflow used an unspecified shell; failed commands piped through tee
could report success. Its evidence collector correctly rejected the missing
U1-U7 markers. Never weaken that collector or invent passing results.

The sandbox now creates an independent random 32-byte base64 MFA key and valid
key ID/issuer, preserves existing values, validates malformed configuration,
passes the three variables to Auth, and documents names only in .env.example.
Document CI explicitly uses bash with GitHub's fail-fast/pipefail behavior.
Failure-only bounded sandbox logs are written privately and sanitized by the
existing collector before artifact upload, without raw log output to the console.
Auth's existing scope guard adds only the exact sandbox/Document-CI files needed
for this repair; the default rejection remains unchanged.

## Verification and review

Regression tests reproduced missing MFA (0 bytes instead of32) and absent
container configuration before the fix. Tests cover generation/preservation,
invalid MFA key/key ID/issuer rejection, Compose wiring and failed pipeline exit
propagation. Local targeted suites and scope checks must pass before each push;
exact-head Auth/Gateway/Operations/Document CI outcomes are captured in the
task's ignored evidence directory after pushing. No new dependency or actual
.env/secret value is committed. Local Docker is unavailable; runtime proof comes
from the real GitHub-hosted Docker/U1-U7 workflow, not a fake local pass.

This is a local implementation review, not independent human approval. Branch
protection additionally requires frontend and ci-required contexts; those
workflows are currently additions in owner PR #58, not available on main. Do not
relax required checks or modify that owner's branch. Integrating CI01 and
updating feature branches against the reviewed baseline remain separate gates.

Cross-platform scope-test follow-up: the extended exact-file allowlist exceeded
Windows command-line limits in a feature branch's existing bash -c invocation.
The test now supplies the unchanged real workflow script through bash stdin
(-s), retaining pipefail, every allow/deny assertion and the same file fixture.
No guard assertion or production policy is weakened. This narrowly coupled
test-transport fix is included when porting the CI repair to the other branches.

## Native-verifier follow-up

Once pipefail exposed the actual native verification failure, its independently
spawned Auth process also needed the same generated MFA settings. The verifier
now passes those only to Auth and removes inherited MFA settings from other
child environments. Java schema fault injection uses a separate disposable
document_sandbox dbAdmin fixture account; application tests retain readWrite
credentials and cross-database denial checks. Only the collMod setup/reset in
the rollback test uses the fixture connection, preserving all rollback assertions.
The Maven subprocess is awaited asynchronously so MongoMemoryServer output is
drained; output capture remains bounded and fixture credentials are redacted.
Runtime app privileges are not broadened and the evidence gate is unchanged.

The revised native verifier ran locally with real authenticated Mongo and real
Auth/Tenant processes:3 own-database probes,6 cross-read denials,6 cross-write
denials, Auth login200 and Tenant transaction200. Maven completed88 tests,
87pass/1 existing live-Redis environment skip,0 failures/errors. CI must still
run the live Redis and Docker/U1-U7 stages on the final pushed head.
