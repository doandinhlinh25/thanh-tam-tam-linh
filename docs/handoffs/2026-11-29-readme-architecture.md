# Handoff: 2026-11-29-readme-architecture

## Task

- Task ID: `2026-11-29-readme-architecture`
- Original request: “dựa vào nội dung docs\architecture\document.pdf sửa các file README.md bám sát với tài liệu kiến trúc này”
- Branch / worktree: `Linh` at `9b7b9104799e0a6c60e1a9c33c7324cb0a021c26`, `C:/Users/User/MyProjects/thanh-tam-tam-linh`
- Owner(s): Codex (Scout, Plan, Cook)

## Approved decisions

| Date | Decision | Approved by | Source |
| --- | --- | --- | --- |
| 2026-11-29 | Update the four README files listed in the plan; preserve current/untracked content, do not restore the deleted legacy README, and keep AS-IS separate from TO-BE/LATER. | User | User instruction: “thực hiện cook luôn”, approving the presented plan |

## Stage log

### Scout — 2026-11-29 — Codex

- Status: `DONE`
- Inputs read: `AGENTS.md`, `docs/workflow/README.md`, `.agents/skills/scout/SKILL.md`, `docs/architecture/document.pdf`, architecture Markdown, repository README inventory, Git state.
- Completed work and evidence: Extracted 41 PDF pages with `pdfplumber`; recorded the distinction between proposal and implementation, service boundaries, and existing dirty work in `docs/reports/2026-11-29/2026-11-29-readme-architecture-scout.md`.
- Files or modules affected: Scout report only.
- Assumptions (unverified): Scope initially inferred from IDE context; later approved as the four files in the plan.
- Open questions / decisions needed: None after user approved the plan.
- Risks and blockers: Existing untracked prompt files and unrelated user changes must be preserved.
- Remaining work: Cook the four README edits; then await the user's choice of `$test` or stop.
- Recommended next skill: `$cook` — plan approved.

### Plan — 2026-11-29 — Codex

- Status: `DONE`
- Inputs read: Scout report, `docs/architecture/document.pdf`, `docs/architecture/service-boundaries.md`, `docs/architecture/document-contract-v1.md`, target README files, root `package.json`.
- Completed work and evidence: Created `docs/plans/2026-11-29/readme-architecture.md`; user approved it by asking Codex to perform Cook. Plan status is `APPROVED (by User, 2026-11-29)`.
- Files or modules affected: Plan and handoff artifacts.
- Assumptions (unverified): None.
- Open questions / decisions needed: None.
- Risks and blockers: PDF architecture is a proposal tied to an older baseline; current-state claims must be checked against live code.
- Remaining work: Implement tasks T1-T4.
- Recommended next skill: `$cook` — user approved the plan.

### Cook — 2026-11-29 — Codex

- Status: `DONE`
- Inputs read: Approved plan, Scout report, Cook skill, `docs/architecture/document.pdf`, `docs/architecture/service-boundaries.md`, `docs/architecture/document-contract-v1.md`, target README files, service READMEs, Document upload implementation, Chat controller/security implementation, frontend and gateway status.
- Completed work and evidence: Completed plan tasks T1-T4. The root README now separates current runtime/database state from the V4 target and documents the six logical service/database boundaries, Document worker ownership, private object storage, Redis Streams, ACL, and READY/PUBLISHED requirements. The three AI-01 prompt guides now use the same architecture boundaries, call out the PostgreSQL/pgvector versus MongoDB target decision, and keep the past milestone date from implying completion. Relative-link and whitespace checks passed for all four README files; `git diff --check -- README.md` exited 0.
- Files or modules affected: `README.md` (T1); `docs/prompts/ai01/README.md` (T2); `docs/prompts/ai01/linh/Thanh-Tam-Bo-Prompt-Nhieu-AI-R0-R1-v1.1/v2/README.md` (T3); `docs/prompts/ai01/linh/Thanh-Tam-Bo-Prompt-Nhieu-AI-R0-R1-v1.1/v2/00-README.md` (T4). Plan/handoff artifacts were also created to record approval and progress.
- Assumptions (unverified): None.
- Open questions / decisions needed: None for the approved Cook scope.
- Risks and blockers: The existing Document contract still lists PostgreSQL/pgvector among choices needing confirmation while the V4 PDF targets MongoDB-per-service. The READMEs now flag this mismatch; the contract and implementation were not changed. Service and infrastructure READMEs remain out of scope.
- Remaining work: `$test` and `$review` stages have not been run. No build or application tests were run because this change is documentation-only and the user requested Cook.
- Recommended next skill: `$test` — run only if the user requests the next workflow stage.
