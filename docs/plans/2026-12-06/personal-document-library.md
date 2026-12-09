# Personal document library — implementation scope

- Scope approved by the user's direct implementation request on 2026-12-06 and
  explicit answer: **private to the owner only**, no course sharing.
- Backend only; frontend remains unchanged. No commit/push/merge/deployment.
- Branch: `feat/duy-tam-personal-document-library-20261206`, base `11cf7ea` (PR #30).
- UI evidence: `StudentDocumentsPage.tsx` selects PDF/DOCX and an enrolled course,
  stores name/format/size/uploadedAt per user and supports removing a record.
  Existing progress/storage is a demo. Course selection becomes an optional
  private label; it never grants course-wide read access.

## Tasks

1. Reuse Auth identity and Tenant active membership; dedicated Document-only
   context endpoint, optional label authorized by CourseService.course:read.
2. Isolated owner/tenant metadata, PDF/DOCX validation, private S3 content,
   durable idempotent upload reservation/outbox and list/detail/filter/page APIs.
3. Authenticated content read: PDF inline, DOCX attachment; no public URLs.
4. Immediate read revocation on delete, worker/upload fencing, durable bounded
   S3-prefix cleanup and owner-only deletion status.
5. Separate private stream/worker credential and lease/stage/completion adapter;
   unknown progress/counts remain null. Existing course jobs never receive private
   work. Worker compatibility gate defaults false.
6. Additive index readiness/migration, exact gateway/CORS, OpenAPI/examples,
   native transactions, HTTP/security/regression checks and handoff.

No full private RAG integration, course sharing, DOCX browser renderer, OCR,
embedding/vector engine, virus scanner, owner quotas, production deployment or
cross-service database query is added. Actual parsing/ingestion remains an
external worker dependency. Storage succeeds independently of worker availability;
processing reports unavailable until a compatible private worker is ready.

Acceptance: only verified owner sees/deletes data; active tenant checked on every
call; CSRF/Origin on mutations; no admin bypass; one scoped idempotent reservation;
no resurrection after deletion; real current state rather than a percent timer;
private work/data absent from course collections/stream; frontend diff empty.
Runtime Docker/S3/Redis/real private worker E2E is a separate verification gate.
