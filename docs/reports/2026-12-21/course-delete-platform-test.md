# L04 Platform verification

Branch feat/duy-tam-course-document-deletion-20261221. Main fetched and rebased before editing; baseline9dc0fd86a13832e483b938e5a79d9ed23ff4001f. User clarified Platform-only scope in screenshot. Runtime change is ten additive Kong lines, no service runtime/frontend changes.

## Actual commands/results

- npm ci: PASS; locked dependencies installed, audit0 vulnerabilities, lockfile unchanged.
- npm run build: PASS, exit0 (course-delete-build.log).
- npm run typecheck: PASS, exit0 (course-delete-typecheck.log).
- node --test test/operations-config.test.js test/gateway-auth-config.test.js test/gateway-tenant-course-config.test.js: PASS28/28 (course-delete-gateway-tests.log).
- node --test test/*.test.js: PASS58, SKIP10 environment-dependent cases, FAIL0 (course-delete-root-tests.log).
- node --import tsx --test --test-concurrency=1 --test-name-pattern='course deletion authorization|version purge' test/operations.integration.ts: PASS2/2 with real Auth/Tenant HTTP and disposable MongoDB (course-delete-authorization.log).
- git diff --check; added-line private-key/credential-pattern scan; frontend and service-runtime equality to baseline: PASS.
- Independent review: APPROVED, no blocker, course-delete-platform-review.md.

New route tests cover method separation, schema-valid regex, bounds, invalid scopes/suffixes, existing paths and private endpoint isolation. Native authorization covers assigned lecturer vs student, manager/lecturer archived behavior, foreign scope, missing session, service spoofing, Origin/CSRF, actor-delegation rejection and membership revocation. Existing policy/runtime is reused.

Initial test run caught unsupported ~^ route syntax; fixed to existing Kong ~/...$ format without weakening the schema test. Initial sandboxed Git Bash child failed with Windows loader exit status; final elevated runs passed the unchanged fail-fast test. No new guards were removed.

Docker is unavailable locally. These checks do not prove live Kong/Document DELETE, S3 deletion, vector cleanup, ledger release or deletion notifications. Document handlers are absent on baseline and must be supplied by Document owner per handoff. No production migration/deployment, push or main merge. No new dependency or real .env file changed.
