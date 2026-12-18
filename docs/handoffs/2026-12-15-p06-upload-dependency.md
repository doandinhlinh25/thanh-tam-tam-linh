# P06 upload dependency — 2026-12-15

Status: BLOCKED for D03 integration. No acceptance granted.

Branch: `feat/public-tenant-course-gateway`. Initial HEAD `9ca4023fa3835cfc068fdb26ff5d948f6ed48777`. Guarded route and fail-closed change: `916d12ecf9f71fcb5bed77446f2478e77e2f3a76`.

## Scope and contract

`kong.yml` now matches HTTPS POST/OPTIONS for the course upload path and preserves the path to Document. The route uses the existing OPA plugin. OPA still denies all requests; this is not a working upload integration. The plugin now fails closed even when the legacy `fail_open` setting is true. No new allow rule or identity trust was introduced.

Document contract requires a session and `document:upload`. Tenant `POST /internal/authorization/course` accepts the Document service credential and a verified session, resolves the course tenant, and checks current membership, active course and role/assignment. Tenant owns these facts. The course is the requested resource; a new document has no ID yet. Owners/admins and assigned lecturers may upload on active courses; students cannot. Client headers do not establish identity or tenant ownership. Document must retain its own authorization and upload validation.

Leader decision needed: approve the Gateway-to-Tenant verification contract and credential audience, and how verified subject, tenant, course and action are supplied to OPA. Existing handler supplies HTTP request fields and optional Kong consumer only; neither proves a session or course permission. Define CSRF/Origin enforcement ownership for cookie mutations and trusted header handling. ADR 0002 authorizes four reads only. Do not reuse Document credentials or grant OPA access based on client headers without approval.

## Verification

`node --test --test-name-pattern='course upload is scoped|OPA dependency failures' test/gateway-auth-config.test.js`: 2/2 PASS. `git diff --check`: PASS. Broader focused config run: 13/14 PASS; Windows bash pipefail test exited 3221225794 instead of 1. Docker Engine reachable with elevated access. Real HTTP upload and tenant isolation were not verified; no authorized allow contract exists. D03 M13/M14 remain open. No D03 files were changed.

## Resource inventory

Task `p06-upload`, owner Codex: worktree `tttl-p06-upload-gateway` under centralized workspace, created 2026-12-15 from fetched branch at initial HEAD above; KEEP until dependency handoff and owner cleanup review. Branch retained locally. `node_modules` installed from lockfile in that worktree for checks; KEEP with worktree pending cleanup review. No sandbox containers, volumes or networks created. No space reclaimed. No remote push or merge performed.
