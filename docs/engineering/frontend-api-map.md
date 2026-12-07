# Frontend screen-to-operation map

This map describes the current React demo and checked-in contracts. “Mock-only” means the visible behavior is backed by in-memory fixtures, not a browser request. “Blocked” means a production operation needs a versioned contract and a working public gateway route.

[`contracts/openapi/common.yaml`](../../contracts/openapi/common.yaml) defines shared envelopes with no paths. Resource contracts now also exist, including [`auth-account.v1.yaml`](../../contracts/openapi/auth-account.v1.yaml). The Auth FE adapter/session is prepared against that contract; live activation stays off until the public gateway and browser session/CSRF handoff is verified. The other screens below still run on demo state.

| Screen / flow | Current implementation | Production operation | Status / owner dependency |
| --- | --- | --- | --- |
| `/login`, `/account` | Auth adapter, in-memory server-session owner, password/MFA/bootstrap/logout; live disabled by default | `POST /api/v1/auth/login`, `/login/2fa`, `/logout`; `GET /me`, `/csrf` | FE preparation; Auth/Platform public route + versioned `/csrf` + browser cookie/CSRF evidence required |
| `/demo/login`, `/demo/signup` | Seeded personas and temporary in-memory demo identity; `/signup` redirects demo signup | None; quick-entry never authenticates a backend account | Demo-only; workspace role routes remain demo-only |
| Student home and course list | Seeded courses filtered by the demo persona | Current enrollments and course permissions | Mock-only; Tenant membership/course contract required |
| Student personal library | PDF/DOCX metadata is held in page state; file bytes are not sent or read | Course-scoped upload, validation, storage ownership, ingestion status, retry/cancel, list and delete | Mock-only; Document contract must resolve supported file formats, limits and state model |
| Teacher course and documents | Seeded assigned courses and shared course documents | Assigned courses, documents, upload and processing state | Mock-only; Tenant and Document contracts required |
| Student assistant and history | Fixed answers and multi-citation fixtures, refusal, non-retryable permission-error and recoverable technical/dependency-error fixtures, per-course drafts and pending/history state; source drawer has no download URL | Chat request/answer, history, refusal/error and verified citation metadata | Mock-only; Chat contract and Document citation linkage required |
| Answer feedback | Rating updates local chat message state; opt-in one-attempt simulated failure and retry preserve the previous rating | Create feedback against a server answer | Mock-only; Chat/feedback contract required |
| Teacher/admin feedback | Seeded feedback with local filters and details | List, paginate and filter feedback | Mock-only; feedback contract and role permissions required |
| Admin overview | Seeded metrics and feedback/evaluation summaries | Tenant-scoped operational metrics | Mock-only; metrics contract and Tenant authorization required |
| Admin AI evaluation | Fixed sample scores, deterministic local run, local question set and CSV/JSON export | Manage evaluation sets, run evaluation, retrieve result history and export | Mock-only; evaluation contract and evaluation service required |
| Admin courses and settings | Demo fixtures and local component state | Course management and tenant AI configuration | Mock-only; Tenant/course and configuration contracts required |

## Required contract details before connecting screens

- **Auth:** login200/MFA202→200, `/me` and logout follow Auth account v1. `/csrf` is source-derived from its handler pending a versioned operation. Platform must publish the public gateway path and prove Origin/CORS/cookie/CSRF, MFA startup, session restore and revocation with browser evidence. Production flag stays false before those gates.
- **Tenant:** membership/course scope, role permissions, pagination/filtering, and behavior on tenant/course changes.
- **Document:** accepted formats, size and quota constraints, server content validation, ownership, upload response, ingestion lifecycle, retry/cancel/delete, and polling or event semantics.
- **Chat and feedback:** request/answer/refusal/error shapes, validated citation metadata and protected source access, history, and feedback operations.
- **Evaluation/admin:** set/question DTOs, run semantics, deterministic versus model-backed output, metric definitions, history/export, and permission boundary.

Chat fixtures attach `demoContext` (`tenantId`, `userId`, `courseId`) and `demoOnly: true` to seeded/submitted messages and adapter results. The tenant ID is synthetic, and the user/course come from the current demo persona and selection. This metadata traces fixture state; it is not a production DTO, session identity or authorization check. The permission case is explicitly simulated, emits no citations/feedback or retry action, and does not perform a live `403` request. The dependency case can retry locally; recovery without matching fixture evidence remains insufficient evidence.

All future browser requests must use the shared public-gateway transport. A UI route, selected tenant/course, or mock role does not grant authorization. Cross-tenant denial and cookie/CSRF enforcement need service-level integration tests after the contracts and isolated fixtures exist.

## Account session boundary

Shared HTTP and shared-envelope decoding stay separate from the operation-specific Auth decoder. A decoded Auth 401 from a session read means anonymous; login/MFA rejections and 403/429/5xx/malformed/proxy failures follow their own UI paths. No automatic POST/factor retry or generic transport auto-logout is installed.

The real account and demo subtrees own separate query/component lifetimes. `/account` displays the verified account only, without fixture tenant/course roles. Demo entry makes no Auth calls; returning to real Auth bootstraps again. Contract fixture tests exercise these frontend boundaries, not server authorization.
