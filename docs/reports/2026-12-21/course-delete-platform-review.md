# Independent review: course deletion Platform scope

Decision: no blocking issue found in the reviewed Platform-only change. Approved for the coherent local commit after recorded checks pass. No push, PR merge, deployment or production operation is included.

Reviewed actual diff, approved plan and six-decision owner handoff. Runtime change is limited to ten additive Kong configuration lines: separate DELETE document-root and GET deletion-progress routes, each supporting OPTIONS, HTTPS only, unstripped paths and the existing no-retry Document operations upstream. Course IDs and bounded document IDs match the existing Document version route convention. New paths cannot select worker/internal APIs or mutation/status suffixes with the wrong method. Existing routes and service/global configuration are unchanged.

The configuration regression asserts both route shapes, upstream identity, no added plugin, methods, protocols, path bounds, invalid suffixes and private-path exclusion. Existing assertions are retained. The native Auth/Tenant case verifies active assigned lecturer access, archived owner/admin access with lecturer/student denial, foreign scope, missing session, wrong service credential, Origin/CSRF, actor-delegation rejection and current membership revocation. Temporary course/member state is restored in finally blocks. It exercises existing authorization rather than claiming a new Document handler exists.

Frontend, all service runtime files and scope scripts compare unchanged against HEAD. Diff check passes. No new private endpoint, service caller permission, token or migration was introduced. Authorization and lifecycle remain Document's implementation responsibility; Kong route presence alone does not establish authenticated deletion or cleanup behavior.

Plan, README and handoff explicitly state the baseline lacks the course-delete handlers. Document/Notification owners must implement reviewed authorization, fencing, durable cleanup, object/vector removal, quota release and deduplicated completion events. All-version accounting and monthly budget work remain deferred. No end-to-end readiness claim is made.

Implementing agent reports 28 configuration checks, two native Auth/Tenant cases and build passing. Reviewer inspected implementation/tests and preservation checks but did not rerun those suites. Docker/Kong/Document deletion E2E, S3/vector cleanup and quota-release validation are not established by this review and remain owner/CI acceptance dependencies.
