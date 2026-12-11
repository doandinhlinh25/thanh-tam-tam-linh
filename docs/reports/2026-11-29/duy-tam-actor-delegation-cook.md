# Actor Delegation implementation evidence — 2026-11-29

Branch `feat/duy-tam-actor-delegation-20261129`; refreshed base main8aaceec. New worktree only;
no modification of main/Linh/other PR branches. Scope: Auth/Tenant backend and a Document HTTP adapter,
contracts/docs/tests. Local implementation commit is supplied in the final handoff, not a remote PR/deployment.

## Delivered behavior

- Auth mints hashed opaque references from verified original JWT/current identity and session-bound CSRF,
  using Chat credential only. Exact tenant/course/chat:ask, fixed retrieval/document audiences and bounded expiry.
- Auth introspects only for Tenant, no browser Cookie: current status/version/email/Super Admin config,
  reference expiry/revocation/scope/audience and original JWT expiry are revalidated.
- Tenant derives audience from separate Retrieval/Document bearer credentials, forwards only its own Auth
  bearer and reference, then invokes the existing CourseService.canAccessCourse. No permission cache or
  recreated membership engine. No platform-admin/Super Admin implicit content privilege.
- Document gateway sends no Cookie; parses only strict trusted actor/scope/action/audience/fresh time,
  maps stable errors, refuses redirects and bounds the complete network exchange/body size. It can recheck
  after search to observe changed authorization; actual vector search/visibility filtering remains its owner.
- Shared error envelopes and parser boundaries apply only to new routes. Existing Auth/Tenant flows retain
  responses/security policy. Defaults off; only environment variable names added, no secret values changed.

## Actual commands and results

| Command/check | Result |
| --- | --- |
| git fetch origin main and new branch from main | Baseline8aaceec confirmed; no merge/rewrite of published branches |
| npm ci | Exit0, existing lockfile only;7 inherited advisories reported, no automatic fix |
| npm run build | Exit0 after correcting trusted binding projection typing; also included in final npm test |
| npm run typecheck | Exit0, Node workspaces |
| strict tsc --noEmit for test/actor-delegation.integration.ts | Exit0 |
| npm run test:actor-delegation |7/7 passed using real Auth/Tenant and isolated Mongo replica set |
| final npm test |31/31 passed,0 failed/skipped/cancelled; root8 + common4 + HTTP1 + platform11 + delegation7 |
| Maven JDK21 Document test |27/27 passed,0 skipped; new delegated adapter10/10 |
| OpenAPI YAML and ref walk |4 paths,26 local/external refs resolved; not a claim of full OpenAPI lint/conformance tool |
| JSON sample validation | Issuance/introspection/revoke bodies pass actual Joi schemas; example reference regex valid; no Cookie or actorId body downstream |
| git diff --check / formatter checks | Passed |
| Scope comparison | No changes to apps/web, CourseService, membership model, root package-lock or service data engine |

Maven executed with JDK21 under workspace tools and a task-local ignored .m2-cache, using:

```powershell
$env:JAVA_HOME = 'D:/SoftwareEngeering/reference-repository/.tools/jdk21/jdk-21.0.12.1+1'
$env:PATH = $env:JAVA_HOME + '/bin;' + $env:PATH
mvn -B -ntp '-Dmaven.repo.local=D:/SoftwareEngeering/duy-tam-actor-delegation/.m2-cache' -f services/document-service/pom.xml test
```

Intermediate failures are not passing evidence: initial TypeScript compilation used an inferred subdocument
toObject method; corrected to the root document projection. The Windows default Java shim did not respond,
was stopped and replaced with the verified workspace JDK21. An unquoted PowerShell Maven property was split
incorrectly; quoted invocation fixed it. Initial Java test map inference failed compilation; wildcard input
types fixed the test data without weakening assertions. All final results above were rerun successfully.

## Meaningful coverage

| Requirement | Evidence |
| --- | --- |
| Trusted actor, no raw session propagation | Real login/CSRF issuance, hash-only reference persistence, no downstream Cookie; response excludes csrfHash/jti |
| Distinct service roles | Auth mint rejects Tenant/Document/Retrieval credentials; Auth introspection rejects Document; Tenant rejects Chat/Auth credentials even with valid browser Cookie |
| Scope binding | Cross-tenant/course rejection, forged actor/user/audience/TTL/action fields rejected; identity headers ignored |
| Existing course policy | Manager/lecturer/student pass in own scope; platform/outsider/Super Admin without membership denied; existing course function source unchanged |
| Live permission changes | Existing proof denied after membership revoke, enrollment drop, assignment removal, suspended tenant, archived/deleted course; no new proof needed to observe denial |
| Live Auth/expiry/revoke | Account inactive/deleted/authVersion mismatch, explicit repeated revoke, expiry checked before TTL cleanup, original JWT-expiry cap, signing-key rotation and in-transit expiry denial |
| Fail closed/protocol | Auth credential401 becomes503; malformed/changed-scope200 denied; Auth outage503; missing original session/CSRF rejected; parser errors retain shared contract |
| Document support | Real local HTTP server tests credential/ref/no Cookie, pre/post denial change, actor/scope/audience/type/expiry mismatch, known error whitelist, no redirect,16KiB size cap,100ms timeout against delayed body and config rejection |
| Legacy regression |11 existing platform tests pass; original cookie-based authorization200 preserved |

## Explicit limits before operational acceptance

No claim of remote CI, Docker stack, real credentials, production SMTP/data migration or independent security
review in this task. Tests use synthetic accounts/keys and temporary service-owned databases, with bounded
worker lifecycle and checked workspace cleanup paths. Java adapter tests use a local HTTP stub; they are not
a deployed Document-to-Auth/Tenant vector-search test. No vector search exists on main to run end-to-end.

Search owner must integrate pre-search and pre-release checks, enforce actual document ACL/READY/index state,
and never return candidates after any denial or dependency failure. V1 is course-scoped, not personal-only.
Main logout does not revoke JWT server-side; Chat must revoke the proof when finished/cancelled. Separate
integration with PR17 server sessions remains to be tested after merge, not silently imported here.

Use TLS/network isolation, role-separated secrets, synchronized clocks, enabled flags/index readiness and
appropriate nested timeouts before staging rollout. No production deployment, push, PR or merge authorized.
