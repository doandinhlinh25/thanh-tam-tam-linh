# Cook: personal document library

User authorized backend implementation on 2026-12-06 and explicitly selected
private to owner only. Frontend StudentDocumentsPage already accepts PDF/DOCX,
course label, name/size/date and remove; demo source is unchanged.
Branch `feat/duy-tam-personal-document-library-20261206`, base
`11cf7ea82907209f40da095f8e2a23b1fbf7aa39` (PR #30). Baseline was clean.

## Files and task mapping

| Task | Files | Reason |
| --- | --- | --- |
| 1 | Tenant internal route/controller/validator | Document-only trusted no-course context; reuse Auth/membership/CourseService, preserve Chat credential boundary |
| 1 | Document PersonalDocumentAuthorizationGateway, PersonalDocumentConfiguration | Current owner/tenant/CSRF/Origin, header verification before multipart, CORS and private credential startup guard |
| 2–4 | Document PersonalDocumentService and PersonalDocumentController | Owner-private upload reservation/idempotency/outbox, filter/page, original content, immediate tombstone and durable cleanup/deletion status |
| 2–3 | Document PersonalDocumentFormat and object store interface/S3 adapter | PDF/DOCX bounded checks, authenticated bounded reads, MIME and safe private-prefix batch cleanup |
| 5 | Document PersonalDocumentLifecycle and PersonalDocumentWorkerController | Private stream dispatch, lease/stage/manifest fencing, expiry and cleanup without fake completion |
| 6 | scripts/operations-migrate.mjs, application.properties/.env.example | Additive private indexes/readiness and closed feature/worker configuration |
| 6 | Gateway Kong config and test/operations-config.test.js | Exact private library public routes; internal/chat/share remain unexposed |
| 6 | PersonalDocumentMongoTest, PersonalDocumentHttpTest, S3DocumentObjectStoreImplTest, test/operations.integration.ts | Native transactions/isolation/races, HTTP/CSRF/session, storage/ZIP/XML/queue and real Tenant enrollment/membership checks |
| 6 | OpenAPI personal-documents.v1.yaml and example JSON | Formal public/internal contract and request examples |
| 6 | Auth/operations CI workflows, service READMEs, scope/guide/handoff/report | Narrow scope guard updates, new branch trigger and operational evidence |

## Implementation decisions and deviations

- New feature scope is approved by direct request + private-only answer, not
  treated as approval for course sharing or the old plan's excluded private RAG.
- Course label is optional and read-authorized at upload, following the UI;
  file access depends on owner + selected active tenant, not teacher/admin role.
- Separate collections/stream prevent course authorization/summary code from
  accidentally reading personal data. No cross-service DB access or ACL rewrite.
- PDF-only course upload remains intact. Private DOCX accepts a bounded package
  and returns authenticated attachment; no renderer/model dependency was added.
- Full parser/vector consumer remains external. Private worker gate defaults
  false; storage/read/delete work independently. Percent and unknown counts stay
  null, including unknown DOCX pagination.
- Upload first reserves a durable owner/key record, then stores bytes and
  transactionally promotes state/outbox. Uncertain commit never deletes a possibly
  committed source. Deletion fences late promotion and can reopen durable cleanup.
- Cleanup is logical revocation plus verified current-prefix deletion; versioned
  backups/external vector erasure are not claimed. New private worker credential
  must differ from Tenant/course worker keys before enabling compatibility gate.
- No package/dependency/system installation, production configuration or data
  migration. New indexes were applied only to disposable native fixture Mongo.

## Actual failures and corrections

1. First compile failed on nested parentheses in upload lease reacquisition.
   Split into named Criteria/Query; compilation passed.
2. An HTTP test exposed SESSION_INVALID 401 becoming generic 503 with the initial
   URLConnection-based client. Switched the new private authorization adapter to
   JDK HTTP transport with redirects disabled. Targeted HTTP rerun passed, keeping
   service-credential failure as 503 and session revocation as 401.
3. Initial native run passed six private Mongo tests. Subsequent failing HTTP
   runs are recorded as failures; later full reruns passed after transport fix.
   No index, privacy or CSRF safeguard was relaxed to make tests green.

## Verification and remaining work

Commands: Maven compile/targeted HTTP, npm test, npm run typecheck,
npm run test:operations, static gateway, OpenAPI/JSON refs and git diff --check.
Final evidence appended below after the last run.

Native evidence uses real temporary replica-set transactions and real Auth/Tenant
HTTP APIs. Java object store/Redis/S3/loopback Tenant are explicit test adapters;
they do not prove a deployed private parser or real cloud object/queue cleanup.
Docker/Kong/S3/Redis/private-worker/browser E2E, remote CI and independent review
remain unverified. Optional Mongo principal/Redis runtime skips are not passes.

Work remains local/uncommitted. No push/PR/merge/deployment, real .env change,
frontend edit or modification of another contributor branch was performed.

## Final evidence

- `npm test`: PASS, build and 88 Node/shared/platform/Auth/Actor tests
  (19 + 4 + 1 + 15 + 41 + 8), zero failures.
- `npm run typecheck`: PASS.
- Final `npm run test:operations`: PASS, 5/5 groups (98.8 seconds), zero failures.
- Python regression: 464 passed, 2 skipped separate-principal Mongo tests;
  one existing TestClient dependency deprecation warning.
- Java: 81 run, zero failures/errors, one skipped Redis runtime test; 80 passed.
  Includes 9 private Mongo tests, 6 private HTTP/config tests and 5 storage tests.
- Static private route/gate checks are included in the root suite (operations
  config now has 3 cases). Private migration dry-run/apply/recheck executed only
  on the disposable replica-set fixture and passed.
- Private OpenAPI/config YAML, local refs, JSON examples and CI scope allowlist
  checks passed. `git diff --check` passed. Frontend/dependency/real .env diff empty.
- No extra test rerun is needed absent new changes; remote CI and real cloud/
  private-consumer E2E remain unverified. No independent reviewer was launched.
- Completed storage/owner-read/delete/status APIs and the private worker control
  contract. Actual ingestion remains explicitly gated/dependent; no fake worker,
  percent or universal physical-backup erasure claim.
