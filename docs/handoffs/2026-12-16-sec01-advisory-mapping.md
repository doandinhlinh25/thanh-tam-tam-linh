# SEC01 advisory mapping

Baseline a4006a60e4aa650abc5db10f54a1a8d6686f210b. Root audit contained 12 package findings and 35 distinct advisory IDs. The separately locked frontend had four package findings and nine advisory IDs. Package findings and advisories overlap.

Final root and frontend npm audits report zero vulnerabilities. Versions below are resolved from the candidate locks. Exposure describes dependency placement and potential input paths, not proof of an exploitable deployment. Advisory-specific prerequisites and controls remain subject to deployment verification. No risk acceptance or expiry applies after remediation.

Evidence: .test-data/sec01/candidate-audit.*, candidate-ci.*, candidate-tree.*, candidate-typecheck.*, candidate-test.*, candidate-operations.*, and frontend/. Raw logs are local task evidence. GitHub advisory links provide the original disclosures.

## Root

### [GHSA-25v4-hrwm-qj9f](https://github.com/advisories/GHSA-25v4-hrwm-qj9f) — mongoose

- CVE: CVE-2026-142595. Severity: medium.
- Affected ranges and first patches: < 6.13.13 → 6.13.13. >= 7.0.0, < 7.8.14 → 7.8.14. >= 8.0.0, < 8.24.10 → 8.24.10. >= 9.0.0, < 9.12.2 → 9.12.2.
- Baseline: node_modules/mongoose@8.24.7.
- Candidate: 9.13.6. Final audit does not report this advisory.
- Exposure: development and production.
- Representative baseline paths:
  - development: root > mongoose
  - production: services/auth-service > mongoose
  - production: services/tenant-service > mongoose
- Prerequisite / impact: Mongoose: `sanitizeFilter` bypass via MongoDB internal top-level query operators such as `$_internalSchemaXor`. CVSS: CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:L/A:N.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Validate and allowlist query fields and operators. use least-privilege database credentials. Test sanitization on actual query paths.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-268h-hp4c-crq3](https://github.com/advisories/GHSA-268h-hp4c-crq3) — nodemailer

- CVE: none assigned. Severity: medium.
- Affected ranges and first patches: <= 8.0.8 → 8.0.9.
- Baseline: node_modules/nodemailer@6.10.1.
- Candidate: 10.6.7. Final audit does not report this advisory.
- Exposure: production.
- Representative baseline paths:
  - production: services/auth-service > nodemailer
  - production: services/tenant-service > nodemailer
- Prerequisite / impact: Nodemailer: CRLF injection in Nodemailer List-* header comments allows arbitrary message header injection. CVSS: CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:L/I:L/A:N.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Restrict outbound mail destinations and SMTP egress. validate recipient addresses and disable unneeded transports.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-27r3-jxmh-p828](https://github.com/advisories/GHSA-27r3-jxmh-p828) — body-parser

- CVE: CVE-2026-111181. Severity: high.
- Affected ranges and first patches: >= 2.0.0, < 2.4.0 → 2.4.0. < 1.20.9 → 1.20.9.
- Baseline: node_modules/body-parser@2.3.0.
- Candidate: 2.4.0. Final audit does not report this advisory.
- Exposure: production.
- Representative baseline paths:
  - production: packages/http > express > body-parser
  - production: services/auth-service > @saas/http > express > body-parser
  - production: services/auth-service > express > body-parser
  - production: services/billing-service > @saas/http > express > body-parser
  - production: services/identity-service > @saas/http > express > body-parser
  - production: services/notification-service > @saas/http > express > body-parser
  - production: services/tenant-service > @saas/http > express > body-parser
  - production: services/tenant-service > express > body-parser
- Prerequisite / impact: body-parser vulnerable to Denial of Service via trailing bytes after a compressed request body. CVSS: CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:H.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Bound request bodies and decompression. reject unsupported encodings at the gateway.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-2x7j-588g-ccc2](https://github.com/advisories/GHSA-2x7j-588g-ccc2) — nodemailer

- CVE: none assigned. Severity: high.
- Affected ranges and first patches: < 9.1.0 → 9.1.0.
- Baseline: node_modules/nodemailer@6.10.1.
- Candidate: 10.6.7. Final audit does not report this advisory.
- Exposure: production.
- Representative baseline paths:
  - production: services/auth-service > nodemailer
  - production: services/tenant-service > nodemailer
- Prerequisite / impact: Nodemailer: Quadratic (O(n²)) time complexity in addressparser allows remote denial of service via a crafted address list. CVSS: CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:H.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Restrict outbound mail destinations and SMTP egress. validate recipient addresses and disable unneeded transports.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-39m8-27wv-hr27](https://github.com/advisories/GHSA-39m8-27wv-hr27) — nodemailer

- CVE: CVE-2026-110871. Severity: medium.
- Affected ranges and first patches: >= 3.0.0, <= 10.0.9 → 10.0.10.
- Baseline: node_modules/nodemailer@6.10.1.
- Candidate: 10.6.7. Final audit does not report this advisory.
- Exposure: production.
- Representative baseline paths:
  - production: services/auth-service > nodemailer
  - production: services/tenant-service > nodemailer
- Prerequisite / impact: Nodemailer: Quadratic (O(n^2)) DKIM header unfolding lets a large folded header cause remote denial of service during signing. CVSS: CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:N/I:N/A:H.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Restrict outbound mail destinations and SMTP egress. validate recipient addresses and disable unneeded transports.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-4528-x5fx-h6hg](https://github.com/advisories/GHSA-4528-x5fx-h6hg) — joi

- CVE: CVE-2026-118772. Severity: high.
- Affected ranges and first patches: >= 17.1.1, < 17.13.9 → 17.13.9. >= 16.0.0, <= 17.1.1 → none published. >= 18.0.0, < 18.3.1 → 18.3.1.
- Baseline: node_modules/joi@17.13.8.
- Candidate: 17.13.9. Final audit does not report this advisory.
- Exposure: production.
- Representative baseline paths:
  - production: services/auth-service > joi
  - production: services/tenant-service > joi
- Prerequisite / impact: joi: quadratic-time split in `string().email({ multiple: true })` allows denial of service. CVSS: CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:H.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Bound request sizes and inputs. validate at the boundary and rate-limit expensive requests.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-4ffr-jq9g-5ffx](https://github.com/advisories/GHSA-4ffr-jq9g-5ffx) — nodemailer

- CVE: none assigned. Severity: medium.
- Affected ranges and first patches: >= 3.0.0, <= 10.0.12 → 10.0.13.
- Baseline: node_modules/nodemailer@6.10.1.
- Candidate: 10.6.7. Final audit does not report this advisory.
- Exposure: production.
- Representative baseline paths:
  - production: services/auth-service > nodemailer
  - production: services/tenant-service > nodemailer
- Prerequisite / impact: Nodemailer: Quadratic backtracking in SMTP AUTH mechanism detection regexes allows pre-auth remote denial of service. CVSS: CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:N/I:N/A:H.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Restrict outbound mail destinations and SMTP egress. validate recipient addresses and disable unneeded transports.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-4g23-2xm8-66gc](https://github.com/advisories/GHSA-4g23-2xm8-66gc) — nodemailer

- CVE: none assigned. Severity: medium.
- Affected ranges and first patches: >= 3.0.0, <= 10.0.9 → 10.0.10.
- Baseline: node_modules/nodemailer@6.10.1.
- Candidate: 10.6.7. Final audit does not report this advisory.
- Exposure: production.
- Representative baseline paths:
  - production: services/auth-service > nodemailer
  - production: services/tenant-service > nodemailer
- Prerequisite / impact: Nodemailer: Quadratic (O(n^2)) SMTP client reply parsing lets a malicious server or MITM cause a pre-auth remote denial of service. CVSS: CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:N/I:N/A:H.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Restrict outbound mail destinations and SMTP egress. validate recipient addresses and disable unneeded transports.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-5554-xpxf-j3jr](https://github.com/advisories/GHSA-5554-xpxf-j3jr) — mongoose

- CVE: CVE-2026-142597. Severity: medium.
- Affected ranges and first patches: <= 6.13.13 → none published. >= 7.0.0-rc0, < 7.8.14 → 7.8.14. >= 8.0.0-rc0, < 8.24.10 → 8.24.10. >= 9.0.0-rc0, < 9.12.2 → 9.12.2.
- Baseline: node_modules/mongoose@8.24.7.
- Candidate: 9.13.6. Final audit does not report this advisory.
- Exposure: development and production.
- Representative baseline paths:
  - development: root > mongoose
  - production: services/auth-service > mongoose
  - production: services/tenant-service > mongoose
- Prerequisite / impact: Mongoose: sanitizeProjection does not strip projection expressions, allowing field values to be read under other keys. CVSS: CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:L.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Validate and allowlist query fields and operators. use least-privilege database credentials. Test sanitization on actual query paths.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-6pq8-jhm2-2vcw](https://github.com/advisories/GHSA-6pq8-jhm2-2vcw) — qs

- CVE: CVE-2026-110816. Severity: medium.
- Affected ranges and first patches: >= 6.7.0, <= 6.16.0 → 6.16.1.
- Baseline: node_modules/qs@6.16.0.
- Candidate: 6.17.2. Final audit does not report this advisory.
- Exposure: production.
- Representative baseline paths:
  - production: packages/http > express > qs
  - production: services/auth-service > @saas/http > express > qs
  - production: services/auth-service > express > qs
  - production: services/billing-service > @saas/http > express > qs
  - production: services/identity-service > @saas/http > express > qs
  - production: services/notification-service > @saas/http > express > qs
  - production: services/tenant-service > @saas/http > express > qs
  - production: services/tenant-service > express > qs
- Prerequisite / impact: qs : qs.stringify with arrayFormat 'comma' throws an uncaught TypeError on array elements carrying a non-callable own toString (DoS). CVSS: CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:L.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Bound query length and nesting. reject unexpected query parameters.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-6vj9-mwq6-2f5v](https://github.com/advisories/GHSA-6vj9-mwq6-2f5v) — nodemailer

- CVE: none assigned. Severity: medium.
- Affected ranges and first patches: >= 5.0.0, < 10.0.2 → 10.0.2.
- Baseline: node_modules/nodemailer@6.10.1.
- Candidate: 10.6.7. Final audit does not report this advisory.
- Exposure: production.
- Representative baseline paths:
  - production: services/auth-service > nodemailer
  - production: services/tenant-service > nodemailer
- Prerequisite / impact: Nodemailer: Process-global DNS cache reuses TLS `servername` across transports, enabling cross-tenant SMTP credential disclosure. CVSS: CVSS:3.1/AV:N/AC:H/PR:L/UI:N/S:U/C:H/I:L/A:N.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Restrict outbound mail destinations and SMTP egress. validate recipient addresses and disable unneeded transports.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-77w5-j825-v4qm](https://github.com/advisories/GHSA-77w5-j825-v4qm) — mongodb

- CVE: CVE-2026-119179. Severity: high.
- Affected ranges and first patches: >= 6.11.0, < 6.22.0 → 6.22.0. >= 7.0.0, < 7.8.0 → 7.8.0.
- Baseline: node_modules/mongodb@6.21.0. node_modules/mongoose/node_modules/mongodb@6.20.0.
- Candidate: 7.9.1. Final audit does not report this advisory.
- Exposure: development and production.
- Representative baseline paths:
  - development: root > mongodb-memory-server > mongodb-memory-server-core > mongodb
  - development: root > mongoose > mongodb
  - production: services/auth-service > mongoose > mongodb
  - production: services/tenant-service > mongoose > mongodb
- Prerequisite / impact: MongoDB Node.js driver timeout can expose other users’ database replies. CVSS: Not supplied.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Restrict database egress and DNS. use trusted connection strings and TLS. Verify driver-specific prerequisites.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-85x2-q946-cp5h](https://github.com/advisories/GHSA-85x2-q946-cp5h) — nodemailer

- CVE: none assigned. Severity: medium.
- Affected ranges and first patches: >= 3.0.0, < 10.1.4 → 10.1.4.
- Baseline: node_modules/nodemailer@6.10.1.
- Candidate: 10.6.7. Final audit does not report this advisory.
- Exposure: production.
- Representative baseline paths:
  - production: services/auth-service > nodemailer
  - production: services/tenant-service > nodemailer
- Prerequisite / impact: Nodemailer: A ">" inside a quoted local part ends an angle-addr early in addressparser, delivering to a domain the header does not name. CVSS: CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:L/A:N.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Restrict outbound mail destinations and SMTP egress. validate recipient addresses and disable unneeded transports.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-8c8m-p3m8-cjg8](https://github.com/advisories/GHSA-8c8m-p3m8-cjg8) — nodemailer

- CVE: none assigned. Severity: medium.
- Affected ranges and first patches: >= 3.0.0, < 10.1.4 → 10.1.4.
- Baseline: node_modules/nodemailer@6.10.1.
- Candidate: 10.6.7. Final audit does not report this advisory.
- Exposure: production.
- Representative baseline paths:
  - production: services/auth-service > nodemailer
  - production: services/tenant-service > nodemailer
- Prerequisite / impact: Nodemailer: A nested comment ends early in addressparser, releasing the rest of the comment as a recipient. CVSS: CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:L/A:N.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Restrict outbound mail destinations and SMTP egress. validate recipient addresses and disable unneeded transports.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-8m3c-c648-2xjj](https://github.com/advisories/GHSA-8m3c-c648-2xjj) — nodemailer

- CVE: none assigned. Severity: medium.
- Affected ranges and first patches: <= 9.1.0 → 9.1.1.
- Baseline: node_modules/nodemailer@6.10.1.
- Candidate: 10.6.7. Final audit does not report this advisory.
- Exposure: production.
- Representative baseline paths:
  - production: services/auth-service > nodemailer
  - production: services/tenant-service > nodemailer
- Prerequisite / impact: Nodemailer: resolveContent() on a MailMessage bypasses disableFileAccess/disableUrlAccess when called with the legacy signature. CVSS: CVSS:3.1/AV:N/AC:H/PR:L/UI:N/S:U/C:H/I:L/A:N.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Restrict outbound mail destinations and SMTP egress. validate recipient addresses and disable unneeded transports.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-8vvx-rff5-p5rq](https://github.com/advisories/GHSA-8vvx-rff5-p5rq) — nodemailer

- CVE: none assigned. Severity: medium.
- Affected ranges and first patches: < 10.0.2 → 10.0.2.
- Baseline: node_modules/nodemailer@6.10.1.
- Candidate: 10.6.7. Final audit does not report this advisory.
- Exposure: production.
- Representative baseline paths:
  - production: services/auth-service > nodemailer
  - production: services/tenant-service > nodemailer
- Prerequisite / impact: Nodemailer: Nested structured recipient arrays bypass the parser depth limit and cause stack exhaustion DoS. CVSS: CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:N/I:N/A:H.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Restrict outbound mail destinations and SMTP egress. validate recipient addresses and disable unneeded transports.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-c5cf-gf4q-92vj](https://github.com/advisories/GHSA-c5cf-gf4q-92vj) — mongodb

- CVE: CVE-2026-126835. Severity: medium.
- Affected ranges and first patches: >= 6.7.0, < 7.9.0 → 7.9.0.
- Baseline: node_modules/mongodb@6.21.0. node_modules/mongoose/node_modules/mongodb@6.20.0.
- Candidate: 7.9.1. Final audit does not report this advisory.
- Exposure: development and production.
- Representative baseline paths:
  - development: root > mongodb-memory-server > mongodb-memory-server-core > mongodb
  - development: root > mongoose > mongodb
  - production: services/auth-service > mongoose > mongodb
  - production: services/tenant-service > mongoose > mongodb
- Prerequisite / impact: MongoDB Node.js Driver: OIDC ENVIRONMENT confusion bypasses ALLOWED_HOSTS and leaks human-callback bearer tokens. CVSS: CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:H/I:N/A:N.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Restrict database egress and DNS. use trusted connection strings and TLS. Verify driver-specific prerequisites.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-c7w3-x93f-qmm8](https://github.com/advisories/GHSA-c7w3-x93f-qmm8) — nodemailer

- CVE: none assigned. Severity: low.
- Affected ranges and first patches: < 8.0.4 → 8.0.4.
- Baseline: node_modules/nodemailer@6.10.1.
- Candidate: 10.6.7. Final audit does not report this advisory.
- Exposure: production.
- Representative baseline paths:
  - production: services/auth-service > nodemailer
  - production: services/tenant-service > nodemailer
- Prerequisite / impact: Nodemailer has SMTP command injection due to unsanitized `envelope.size` parameter. CVSS: Not supplied.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Restrict outbound mail destinations and SMTP egress. validate recipient addresses and disable unneeded transports.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4) — minimatch

- CVE: CVE-2026-140006. Severity: medium.
- Affected ranges and first patches: >= 7.4.0, <= 11.0.7 → 11.0.8.
- Baseline: node_modules/minimatch@10.2.6.
- Candidate: 11.0.13. Final audit does not report this advisory.
- Exposure: development.
- Representative baseline paths:
  - development: services/auth-service > nodemon > minimatch
  - development: services/tenant-service > nodemon > minimatch
- Prerequisite / impact: minimatch: minimatch.escape() output matches more or less than the literal input. CVSS: CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:L/I:L/A:N.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Avoid untrusted glob patterns and bound pattern length.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-cc9r-2j5m-2m83](https://github.com/advisories/GHSA-cc9r-2j5m-2m83) — nodemailer

- CVE: none assigned. Severity: medium.
- Affected ranges and first patches: >= 6.9.16, < 9.1.0 → 9.1.0.
- Baseline: node_modules/nodemailer@6.10.1.
- Candidate: 10.6.7. Final audit does not report this advisory.
- Exposure: production.
- Representative baseline paths:
  - production: services/auth-service > nodemailer
  - production: services/tenant-service > nodemailer
- Prerequisite / impact: Nodemailer: Recipient-domain validation bypass via RFC 5322 comment mis-parsing leads to email delivery to an attacker-controlled domain. CVSS: CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:L/A:N.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Restrict outbound mail destinations and SMTP egress. validate recipient addresses and disable unneeded transports.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) — minimatch

- CVE: CVE-2026-118764. Severity: medium.
- Affected ranges and first patches: >= 7.0.0, < 11.0.1 → 11.0.1.
- Baseline: node_modules/minimatch@10.2.6.
- Candidate: 11.0.13. Final audit does not report this advisory.
- Exposure: development.
- Representative baseline paths:
  - development: services/auth-service > nodemon > minimatch
  - development: services/tenant-service > nodemon > minimatch
- Prerequisite / impact: minimatch has potential denial of service via globparts amplification. CVSS: Not supplied.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Avoid untrusted glob patterns and bound pattern length.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-g73g-hqqh-jr95](https://github.com/advisories/GHSA-g73g-hqqh-jr95) — nodemailer

- CVE: none assigned. Severity: medium.
- Affected ranges and first patches: >= 3.0.0, <= 10.0.12 → 10.0.13.
- Baseline: node_modules/nodemailer@6.10.1.
- Candidate: 10.6.7. Final audit does not report this advisory.
- Exposure: production.
- Representative baseline paths:
  - production: services/auth-service > nodemailer
  - production: services/tenant-service > nodemailer
- Prerequisite / impact: Nodemailer: RFC 5322 comment inside an angle-bracket address is never stripped. CVSS: CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:L/A:N.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Restrict outbound mail destinations and SMTP egress. validate recipient addresses and disable unneeded transports.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-m943-m63m-w62w](https://github.com/advisories/GHSA-m943-m63m-w62w) — nodemailer

- CVE: none assigned. Severity: medium.
- Affected ranges and first patches: >= 3.0.0, < 10.1.4 → 10.1.4.
- Baseline: node_modules/nodemailer@6.10.1.
- Candidate: 10.6.7. Final audit does not report this advisory.
- Exposure: production.
- Representative baseline paths:
  - production: services/auth-service > nodemailer
  - production: services/tenant-service > nodemailer
- Prerequisite / impact: Nodemailer: A ";" inside a quoted string or comment ends an address group early in addressparser, turning display text into a recipient. CVSS: CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:L/A:N.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Restrict outbound mail destinations and SMTP egress. validate recipient addresses and disable unneeded transports.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-mm7p-fcc7-pg87](https://github.com/advisories/GHSA-mm7p-fcc7-pg87) — nodemailer

- CVE: CVE-2025-13033. Severity: medium.
- Affected ranges and first patches: < 7.0.7 → 7.0.7.
- Baseline: node_modules/nodemailer@6.10.1.
- Candidate: 10.6.7. Final audit does not report this advisory.
- Exposure: production.
- Representative baseline paths:
  - production: services/auth-service > nodemailer
  - production: services/tenant-service > nodemailer
- Prerequisite / impact: Nodemailer: Email to an unintended domain can occur due to Interpretation Conflict. CVSS: Not supplied.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Restrict outbound mail destinations and SMTP egress. validate recipient addresses and disable unneeded transports.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-mrwp-f3q8-3g9p](https://github.com/advisories/GHSA-mrwp-f3q8-3g9p) — follow-redirects

- CVE: CVE-2026-116689. Severity: high.
- Affected ranges and first patches: >= 1.16.0, <= 1.16.1 → 1.16.2.
- Baseline: node_modules/follow-redirects@1.16.1.
- Candidate: 1.16.3. Final audit does not report this advisory.
- Exposure: development.
- Representative baseline paths:
  - development: root > mongodb-memory-server > mongodb-memory-server-core > follow-redirects
- Prerequisite / impact: follow-redirects: Cross-realm sensitiveHeaders arrays are discarded and custom credentials can follow redirects. CVSS: CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:N/A:N.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Restrict outbound destinations and redirects. avoid forwarding credentials across origins.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-p6gq-j5cr-w38f](https://github.com/advisories/GHSA-p6gq-j5cr-w38f) — nodemailer

- CVE: CVE-2026-82659. Severity: high.
- Affected ranges and first patches: <= 9.0.0 → 9.0.1.
- Baseline: node_modules/nodemailer@6.10.1.
- Candidate: 10.6.7. Final audit does not report this advisory.
- Exposure: production.
- Representative baseline paths:
  - production: services/auth-service > nodemailer
  - production: services/tenant-service > nodemailer
- Prerequisite / impact: Nodemailer: Message-level raw option bypasses disableFileAccess/disableUrlAccess, enabling arbitrary file read and full-response SSRF in the delivered message. CVSS: CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:L/A:N.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Restrict outbound mail destinations and SMTP egress. validate recipient addresses and disable unneeded transports.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-qmhq-mh7j-xr7c](https://github.com/advisories/GHSA-qmhq-mh7j-xr7c) — mongodb

- CVE: CVE-2026-126837. Severity: critical.
- Affected ranges and first patches: >= 3.3.3, < 7.8.0 → 7.8.0.
- Baseline: node_modules/mongodb@6.21.0. node_modules/mongoose/node_modules/mongodb@6.20.0.
- Candidate: 7.9.1. Final audit does not report this advisory.
- Exposure: development and production.
- Representative baseline paths:
  - development: root > mongodb-memory-server > mongodb-memory-server-core > mongodb
  - development: root > mongoose > mongodb
  - production: services/auth-service > mongoose > mongodb
  - production: services/tenant-service > mongoose > mongodb
- Prerequisite / impact: MongoDB Node.js driver SRV validation can redirect database traffic outside the expected domain. CVSS: Not supplied.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Restrict database egress and DNS. use trusted connection strings and TLS. Verify driver-specific prerequisites.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-r7g4-qg5f-qqm2](https://github.com/advisories/GHSA-r7g4-qg5f-qqm2) — nodemailer

- CVE: CVE-2026-82662. Severity: high.
- Affected ranges and first patches: <= 8.0.7 → 8.0.8.
- Baseline: node_modules/nodemailer@6.10.1.
- Candidate: 10.6.7. Final audit does not report this advisory.
- Exposure: production.
- Representative baseline paths:
  - production: services/auth-service > nodemailer
  - production: services/tenant-service > nodemailer
- Prerequisite / impact: Nodemailer: Improper TLS Certificate Validation in OAuth2 Token Fetch Enables Credential Interception. CVSS: CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:L/A:N.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Restrict outbound mail destinations and SMTP egress. validate recipient addresses and disable unneeded transports.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-rcmh-qjqh-p98v](https://github.com/advisories/GHSA-rcmh-qjqh-p98v) — nodemailer

- CVE: CVE-2025-14874. Severity: high.
- Affected ranges and first patches: >= 3.0.0, <= 7.0.10 → 7.0.11.
- Baseline: node_modules/nodemailer@6.10.1.
- Candidate: 10.6.7. Final audit does not report this advisory.
- Exposure: production.
- Representative baseline paths:
  - production: services/auth-service > nodemailer
  - production: services/tenant-service > nodemailer
- Prerequisite / impact: Nodemailer’s addressparser is vulnerable to DoS caused by recursive calls. CVSS: CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:H.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Restrict outbound mail destinations and SMTP egress. validate recipient addresses and disable unneeded transports.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6) — semver

- CVE: CVE-2026-137201. Severity: medium.
- Affected ranges and first patches: < 5.7.3 → 5.7.3. >= 6.0.0, < 6.3.2 → 6.3.2. >= 7.0.0, < 7.8.6 → 7.8.6.
- Baseline: node_modules/make-dir/node_modules/semver@6.3.1.
- Candidate: 6.3.2, 7.8.6. Final audit does not report this advisory.
- Exposure: development.
- Representative baseline paths:
  - development: root > mongodb-memory-server > mongodb-memory-server-core > find-cache-dir > make-dir > semver
- Prerequisite / impact: node-semver has Regular Expression Denial of Service (ReDoS) in range parsing. CVSS: CVSS:3.1/AV:L/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:H.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Bound untrusted version inputs and keep tooling dependencies updated.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-v53p-9fqp-m79j](https://github.com/advisories/GHSA-v53p-9fqp-m79j) — nodemailer

- CVE: none assigned. Severity: high.
- Affected ranges and first patches: <= 10.0.5 → 10.0.6.
- Baseline: node_modules/nodemailer@6.10.1.
- Candidate: 10.6.7. Final audit does not report this advisory.
- Exposure: production.
- Representative baseline paths:
  - production: services/auth-service > nodemailer
  - production: services/tenant-service > nodemailer
- Prerequisite / impact: Nodemailer: Quadratic backtracking in the addressparser free-text fallback allows remote denial of service. CVSS: CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:H.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Restrict outbound mail destinations and SMTP egress. validate recipient addresses and disable unneeded transports.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-vvjj-xcjg-gr5g](https://github.com/advisories/GHSA-vvjj-xcjg-gr5g) — nodemailer

- CVE: none assigned. Severity: medium.
- Affected ranges and first patches: <= 8.0.4 → 8.0.5.
- Baseline: node_modules/nodemailer@6.10.1.
- Candidate: 10.6.7. Final audit does not report this advisory.
- Exposure: production.
- Representative baseline paths:
  - production: services/auth-service > nodemailer
  - production: services/tenant-service > nodemailer
- Prerequisite / impact: Nodemailer Vulnerable to SMTP Command Injection via CRLF in Transport name Option (EHLO/HELO) . CVSS: CVSS:3.1/AV:N/AC:L/PR:H/UI:N/S:U/C:N/I:H/A:N.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Restrict outbound mail destinations and SMTP egress. validate recipient addresses and disable unneeded transports.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-wmmp-3585-3rmp](https://github.com/advisories/GHSA-wmmp-3585-3rmp) — nodemailer

- CVE: none assigned. Severity: medium.
- Affected ranges and first patches: < 9.1.0 → 9.1.0.
- Baseline: node_modules/nodemailer@6.10.1.
- Candidate: 10.6.7. Final audit does not report this advisory.
- Exposure: production.
- Representative baseline paths:
  - production: services/auth-service > nodemailer
  - production: services/tenant-service > nodemailer
- Prerequisite / impact: Nodemailer: IDN/Punycode domain allow-list bypass leads to email delivery to an attacker-controlled domain. CVSS: CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:L/A:N.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Restrict outbound mail destinations and SMTP egress. validate recipient addresses and disable unneeded transports.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-wqvq-jvpq-h66f](https://github.com/advisories/GHSA-wqvq-jvpq-h66f) — nodemailer

- CVE: none assigned. Severity: medium.
- Affected ranges and first patches: <= 8.0.8 → 8.0.9.
- Baseline: node_modules/nodemailer@6.10.1.
- Candidate: 10.6.7. Final audit does not report this advisory.
- Exposure: production.
- Representative baseline paths:
  - production: services/auth-service > nodemailer
  - production: services/tenant-service > nodemailer
- Prerequisite / impact: Nodemailer jsonTransport bypasses disableFileAccess and disableUrlAccess during message normalization. CVSS: CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:L/I:L/A:N.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Restrict outbound mail destinations and SMTP egress. validate recipient addresses and disable unneeded transports.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

### [GHSA-xfcm-rmv3-crmq](https://github.com/advisories/GHSA-xfcm-rmv3-crmq) — mongoose

- CVE: CVE-2026-142596. Severity: high.
- Affected ranges and first patches: >= 8.5.0, < 8.24.10 → 8.24.10. >= 9.0.0, < 9.12.2 → 9.12.2.
- Baseline: node_modules/mongoose@8.24.7.
- Candidate: 9.13.6. Final audit does not report this advisory.
- Exposure: development and production.
- Representative baseline paths:
  - development: root > mongoose
  - production: services/auth-service > mongoose
  - production: services/tenant-service > mongoose
- Prerequisite / impact: Mongoose: sanitizeProjection can be bypassed to include fields deselected with `select: false`. CVSS: CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N.
- Remediation: patched dependency or removal. retain input validation and least-privilege controls. Validate and allowlist query fields and operators. use least-privilege database credentials. Test sanitization on actual query paths.
- Recommendation: retain patched versions and monitor deployment configuration. No exception requested.

## Frontend

### [GHSA-2rq8-3rm6-2w8f](https://github.com/advisories/GHSA-2rq8-3rm6-2w8f)

- CVE: CVE-2026-139995. Severity: high.
- Prerequisite / impact: React Router: Unauthenticated denial of service via unbounded route-manifest path expansion during SSR document rendering
- react-router 7.18.4 → 7.18.7. Affected >= 7.0.0, < 7.18.5, patched 7.18.5.
- react-router 7.18.4 → 7.18.7. Affected >= 8.0.0, < 8.5.1, patched 8.5.1.
- Exposure: Browser runtime via apps/web > react-router-dom > react-router. SSR-specific reachability is unverified.
- Remediation: upgrade parent to patched release. Controls include restricting dev-server access and keeping tooling out of production images. No exception requested.

### [GHSA-qhgm-jj2j-75wj](https://github.com/advisories/GHSA-qhgm-jj2j-75wj)

- CVE: CVE-2026-139996. Severity: high.
- Prerequisite / impact: React Router: Prototype Pollution via Vendored turbo-stream Deserializer
- react-router 7.18.4 → 7.18.7. Affected >= 7.0.0, < 7.18.5, patched 7.18.5.
- react-router 7.18.4 → 7.18.7. Affected >= 8.0.0, < 8.5.1, patched 8.5.1.
- Exposure: Browser runtime via apps/web > react-router-dom > react-router. SSR-specific reachability is unverified.
- Remediation: upgrade parent to patched release. Controls include restricting dev-server access and keeping tooling out of production images. No exception requested.

### [GHSA-698v-4r3x-3vcv](https://github.com/advisories/GHSA-698v-4r3x-3vcv)

- CVE: CVE-2026-112943. Severity: medium.
- Prerequisite / impact: launch-editor: escapeCmdArgs() omits % escaping on Windows
- launch-editor undefined → undefined. Affected <= 2.14.1, patched 2.14.2.
- vite 8.3.0 → 8.4.4. Affected >= 8.3.0, <= 8.3.2, patched 8.3.3.
- vite 8.3.0 → 8.4.4. Affected >= 8.2.0, <= 8.2.3, patched 8.2.4.
- vite 8.3.0 → 8.4.4. Affected >= 8.0.0, <= 8.1.5, patched 8.1.6.
- vite 8.3.0 → 8.4.4. Affected >= 7.0.0, <= 7.3.6, patched 7.3.7.
- vite 8.3.0 → 8.4.4. Affected <= 6.4.3, patched 6.4.4.
- vite-plus undefined → undefined. Affected <= 1.0.0, patched 1.1.0.
- Exposure: Development/build tooling via apps/web > vite. Windows editor paths require a running development server.
- Remediation: upgrade parent to patched release. Controls include restricting dev-server access and keeping tooling out of production images. No exception requested.

### [GHSA-r825-w8mm-5pxw](https://github.com/advisories/GHSA-r825-w8mm-5pxw)

- CVE: CVE-2026-112944. Severity: medium.
- Prerequisite / impact: launch-editor: Editor CLI flag misinterpretation causing arbitrary command execution for some editors
- launch-editor undefined → undefined. Affected <= 2.14.1, patched 2.14.2.
- vite 8.3.0 → 8.4.4. Affected >= 8.3.0, <= 8.3.2, patched 8.3.3.
- vite 8.3.0 → 8.4.4. Affected >= 8.2.0, <= 8.2.3, patched 8.2.4.
- vite 8.3.0 → 8.4.4. Affected >= 8.0.0, <= 8.1.5, patched 8.1.6.
- vite 8.3.0 → 8.4.4. Affected >= 7.0.0, <= 7.3.6, patched 7.3.7.
- vite 8.3.0 → 8.4.4. Affected <= 6.4.3, patched 6.4.4.
- vite-plus undefined → undefined. Affected <= 1.0.0, patched 1.1.0.
- Exposure: Development/build tooling via apps/web > vite. Windows editor paths require a running development server.
- Remediation: upgrade parent to patched release. Controls include restricting dev-server access and keeping tooling out of production images. No exception requested.

### [GHSA-587h-7wmj-h5qr](https://github.com/advisories/GHSA-587h-7wmj-h5qr)

- CVE: unverified. Severity: high in baseline npm audit.
- Prerequisite / impact: Baseline npm audit reports Windows launch-editor existsSync bypass. GitHub API returned 404.
- Exposure: Development/build tooling via apps/web > vite. Windows editor paths require a running development server.
- Remediation: upgrade parent to patched release. Controls include restricting dev-server access and keeping tooling out of production images. No exception requested.

### [GHSA-9jrq-w75r-8gcw](https://github.com/advisories/GHSA-9jrq-w75r-8gcw)

- CVE: CVE-2026-112945. Severity: low.
- Prerequisite / impact: Vite: Cross origin script execution through Vite custom middleware
- vite 8.3.0 → 8.4.4. Affected >= 8.3.0, <= 8.3.2, patched 8.3.3.
- vite 8.3.0 → 8.4.4. Affected >= 8.2.0, <= 8.2.3, patched 8.2.4.
- vite 8.3.0 → 8.4.4. Affected >= 8.0.0, <= 8.1.5, patched 8.1.6.
- vite 8.3.0 → 8.4.4. Affected >= 7.0.0, <= 7.3.6, patched 7.3.7.
- vite 8.3.0 → 8.4.4. Affected <= 6.4.3, patched 6.4.4.
- vite-plus undefined → undefined. Affected <= 1.0.0, patched 1.1.0.
- Exposure: Development/build tooling via apps/web > vite. Windows editor paths require a running development server.
- Remediation: upgrade parent to patched release. Controls include restricting dev-server access and keeping tooling out of production images. No exception requested.

### [GHSA-rq7h-c2jc-7f22](https://github.com/advisories/GHSA-rq7h-c2jc-7f22)

- CVE: CVE-2026-112946. Severity: medium.
- Prerequisite / impact: Vite: Files outside `server.fs.allow` could be served when project paths match system paths on non-Windows machine
- vite 8.3.0 → 8.4.4. Affected >= 8.3.0, <= 8.3.2, patched 8.3.3.
- vite 8.3.0 → 8.4.4. Affected >= 8.2.0, <= 8.2.3, patched 8.2.4.
- vite 8.3.0 → 8.4.4. Affected >= 8.0.0, <= 8.1.5, patched 8.1.6.
- vite 8.3.0 → 8.4.4. Affected >= 7.0.0, <= 7.3.6, patched 7.3.7.
- vite 8.3.0 → 8.4.4. Affected <= 6.4.3, patched 6.4.4.
- vite-plus undefined → undefined. Affected <= 1.0.0, patched 1.1.0.
- Exposure: Development/build tooling via apps/web > vite. Windows editor paths require a running development server.
- Remediation: upgrade parent to patched release. Controls include restricting dev-server access and keeping tooling out of production images. No exception requested.

### [GHSA-vfpm-58rq-9qcg](https://github.com/advisories/GHSA-vfpm-58rq-9qcg)

- CVE: CVE-2026-112947. Severity: medium.
- Prerequisite / impact: Vite: First 4 bytes of files outside of `server.fs` setting is exposed by `?vite-wasm-instance`
- vite 8.3.0 → 8.4.4. Affected >= 8.3.0, <= 8.3.2, patched 8.3.3.
- vite 8.3.0 → 8.4.4. Affected >= 8.2.0, <= 8.2.3, patched 8.2.4.
- vite-plus undefined → undefined. Affected >= 0.2.8, <= 1.0.0, patched 1.1.0.
- Exposure: Development/build tooling via apps/web > vite. Windows editor paths require a running development server.
- Remediation: upgrade parent to patched release. Controls include restricting dev-server access and keeping tooling out of production images. No exception requested.

### [GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr)

- CVE: CVE-2026-140009. Severity: high.
- Prerequisite / impact: ws: Memory exhaustion DoS via unbounded automatic pong responses
- ws 8.22.0 → 8.23.3. Affected < 5.2.8, patched 5.2.8.
- ws 8.22.0 → 8.23.3. Affected >= 6.0.0, < 6.2.7, patched 6.2.7.
- ws 8.22.0 → 8.23.3. Affected >= 7.0.0, < 7.5.14, patched 7.5.14.
- ws 8.22.0 → 8.23.3. Affected >= 8.0.0, < 8.23.0, patched 8.23.0.
- Exposure: Test tooling via apps/web > jsdom > ws.
- Remediation: upgrade parent to patched release. Controls include restricting dev-server access and keeping tooling out of production images. No exception requested.
