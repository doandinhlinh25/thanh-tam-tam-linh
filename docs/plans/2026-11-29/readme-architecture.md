# Plan: align README files with the architecture document

- Task ID: `2026-11-29-readme-architecture`
- Status: `APPROVED (by User, 2026-11-29)`
- Inputs: `docs/reports/2026-11-29/2026-11-29-readme-architecture-scout.md`
- Baseline: branch `Linh` at `9b7b9104799e0a6c60e1a9c33c7324cb0a021c26`

## 1. Objective and background

Update the project and AI-01 prompt-package README files so their architecture descriptions follow `docs/architecture/document.pdf`, while distinguishing implemented behavior from the proposed target architecture and later phases.

## 2. Scope and non-goals

**In scope:**

- Root project overview: `README.md`.
- AI-01 index: `docs/prompts/ai01/README.md`.
- Linh prompt-package guide: `docs/prompts/ai01/linh/Thanh-Tam-Bo-Prompt-Nhieu-AI-R0-R1-v1.1/v2/README.md`.
- Data prompt-package guide: `docs/prompts/ai01/linh/Thanh-Tam-Bo-Prompt-Nhieu-AI-R0-R1-v1.1/v2/00-README.md`.

**Out of scope:**

- Numbered prompt files, service implementation, contracts, and deployment configuration.
- README files for individual services and infrastructure. Those are operational guides and must be reconciled against their current code in a separate scoped pass.
- The deleted `docs/prompts/ai01/linh/README.md`; do not restore it.
- Changing planned milestones into claims about actual completion.

## 3. Current-state findings

- **Verified:** The PDF is a V4.0 BRD/SAD proposal based on an earlier repository baseline. It explicitly distinguishes `[AS-IS]`, `[TO-BE]`, `[MVP]`, `[LATER]`, `[DECISION]`, and acceptance criteria (PDF p. 4).
- **Verified:** The target architecture defines logical databases for Auth, Tenant, Document, and Chat, plus Billing and Notification as later services. Document worker shares Document ownership/database; PDFs live in private S3/MinIO; Redis Streams transports ingestion events (PDF pp. 4-6).
- **Verified:** Services own their data and runtime database principal; no cross-service collection access. Tenant owns tenant/course authorization and quota. Document applies ACL before vector retrieval. Retrieval requires current authorization, `READY`, `PUBLISHED`, and active document/index versions; processing and publication are separate state axes (PDF pp. 4-6).
- **Verified:** Cross-service work uses versioned APIs/events and idempotent saga/outbox/compensation patterns rather than cross-database transactions (PDF pp. 34-35).
- **Verified:** The existing root README distinguishes some implemented Auth/Tenant behavior from incomplete Document/Chat/worker/frontend behavior (`README.md:11-28`), but describes the service names differently from the target architecture. Current repository state must be checked before rewriting these claims.
- **Verified:** The prompt READMEs are untracked user work. The old `docs/prompts/ai01/linh/README.md` is deleted, and the gateway README is already modified. Preserve those states and unrelated changes.
- **Assumption:** The user's “sửa những cái có thể sửa” approves this focused scope, based on the active AI-01 prompt-package context and the root README's direct architecture role.

## 4. Proposed design

Use the same concise architecture vocabulary across the four files:

1. Identify logical service ownership: Auth, Tenant, Document (including its worker), and Chat; mark Billing and Notification as `[LATER]` for the MVP.
2. State database-per-service as a logical ownership and credential boundary; a shared physical MongoDB cluster may still host separate databases.
3. Describe private object storage for original PDFs, Document-owned metadata/chunks/embeddings, and Redis Streams as transport rather than a business database.
4. Describe trusted identity and Tenant authorization/quota ownership; Document filters ACL before retrieval; Chat consumes authorized evidence and validates citations.
5. Separate verified current capabilities from target architecture. Keep endpoint, storage, vector-search, worker, and migration details marked as proposed unless the current code/contracts prove implementation.
6. Preserve the prompt package's existing task sequence and authored content where it does not conflict with the architecture. Treat its 25/11/2026 milestone as a planned date, not proof of completion.

## 5. Files and components affected

| Path | Change | Task |
| --- | --- | --- |
| `README.md` | Align system overview and service boundaries; distinguish current implementation from V4 target and later services. | T1 |
| `docs/prompts/ai01/README.md` | Align AI-01 scope, ownership/dependencies, and MVP/later wording with the architecture. | T2 |
| `docs/prompts/ai01/linh/Thanh-Tam-Bo-Prompt-Nhieu-AI-R0-R1-v1.1/v2/README.md` | Align Document/Retrieval prompt guidance and status terminology with architecture, preserving the prompt order. | T3 |
| `docs/prompts/ai01/linh/Thanh-Tam-Bo-Prompt-Nhieu-AI-R0-R1-v1.1/v2/00-README.md` | Add the relevant architecture boundaries and clarify that prompt examples are proposals until verified. | T4 |

## 6. Ordered implementation tasks

| ID | Task | Files | Verify with | Expected | Depends on |
| --- | --- | --- | --- | --- | --- |
| T1 | Re-read the current root README and current Auth/Tenant/Document/Chat READMEs or code needed to verify any current-state claims; edit only the root architecture overview. | `README.md` | Manual cross-check against live source, contracts, and PDF pp. 4-6; inspect focused diff. | Root README describes ownership and target state accurately without claiming unimplemented features. | None |
| T2 | Update AI-01 index to state the prompt scope, service dependencies, and `[LATER]` boundaries. | `docs/prompts/ai01/README.md` | Manual cross-check against PDF pp. 4-6 and links already referenced by the file. | Index gives accurate scope and preserves schedule as a plan. | T1 |
| T3 | Update the 15-prompt guide's architecture and acceptance guidance without changing numbered prompts or prompt order. | `.../v2/README.md` | Manual cross-check against PDF pp. 4-6 and 34-35; inspect table and links. | Guide treats architecture examples as target decisions and keeps evidence/current-state gates. | T1, T2 |
| T4 | Update the DATA sequential guide with the same ownership and source-of-truth boundaries, retaining its D01-D10 gates. | `.../v2/00-README.md` | Manual cross-check against PDF pp. 4-6 and 34-35; inspect table and links. | DATA guidance does not imply cross-database access or treat proposed examples as deployed contracts. | T1 |

## 7. Dependencies and prerequisites

- The local PDF and scout report are available.
- Before editing, inspect the live source for any `AS-IS` claims in the root README because the PDF's repository baseline predates the current HEAD.
- No API, dependency, or service implementation changes are prerequisites for this documentation-only work.
- Preserve all existing staged, unstaged, deleted, and untracked user work. Do not fetch, switch branches, restore deleted files, commit, or push.

## 8. Testing and verification strategy

| Acceptance criterion | Check | Level (unit/integration/e2e/manual) |
| --- | --- | --- |
| Architecture statements match the source PDF. | Manual source comparison against PDF pp. 4-6 and 34-35. | Manual |
| Statements about current implementation are supported by live code/contracts. | Inspect relevant current README/code/contracts before editing; label proposals separately. | Manual |
| Existing prompt order, user-authored material, and working-tree changes are preserved. | Review the focused diff and final `git status`; ensure deleted README remains deleted and no out-of-scope file changed. | Manual |
| Links in edited README sections resolve within the repository. | Check changed relative links against current paths. | Manual |

No application test suite is needed for Markdown-only edits. Do not run build or test commands for this plan.

## 9. Risks and mitigations

- **Risk:** Treating V4 proposal content as deployed behavior. **Mitigation:** Label target/later content and verify all present-tense claims against current code/contracts.
- **Risk:** Root service names differ between code and target architecture. **Mitigation:** Explain logical Auth ownership separately from the current service skeleton/layout; do not erase verified current-state facts.
- **Risk:** Prompt READMEs contain user-authored untracked work. **Mitigation:** Apply narrow edits and inspect the complete diff; do not replace whole files.
- **Risk:** The milestone date has passed. **Mitigation:** Preserve it as a planned milestone and do not infer pass/fail or completion without evidence.

## 10. Acceptance criteria

- [ ] AC1: All four in-scope READMEs distinguish current state from proposed architecture and later phases.
- [ ] AC2: Service/database ownership, Document worker placement, object storage, queue transport, and authorization boundaries agree with the PDF.
- [ ] AC3: No new README claim presents an unverified API, worker, vector-search deployment, or migration as already implemented.
- [ ] AC4: Existing prompt sequence and unrelated user changes are preserved; no deleted file is restored and no out-of-scope README is edited.
- [ ] AC5: Changed relative links resolve.

## 11. Rollback or recovery

If a proposed edit conflicts with user-authored material or current code, revert only the affected paragraph in the specific README and retain the user's original text. Do not use whole-file checkout/reset because the prompt files are untracked user work. Keep the deleted legacy README deleted.

## 12. Completion checklist

- [ ] All tasks done or explicitly deferred with approval
- [ ] Acceptance criteria verified by `$test` with evidence
- [ ] `$review` decision recorded
- [ ] Docs, config examples, migrations updated where required
- [ ] Handoff updated
