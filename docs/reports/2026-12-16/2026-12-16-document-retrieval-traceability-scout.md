# Document/Retrieval 00–15 Traceability — Scout

## 1. Request and scope

User request: “thực hiện công việc (docs/prompts/ai01/linh/Thanh-Tam-Bo-Prompt-Nhieu-AI-R0-R1-v1.1/PROMPT-DIEU-PHOI-V3.md”

Following V3, this scout maps original prompts 00–15 against repository code, contracts, tracker and available acceptance evidence. It does not unlock or execute D-tasks. Status describes verified acceptance, not the apparent existence of code. `UNVERIFIED` means the evidence required to decide is absent or has not been checked against the responsible owner's acceptance.

## 2. Project overview and evidence boundaries

- Verified: Java Spring Document Service has upload, course authorization, ingestion publication, extraction worker components, page persistence, document operations and personal-document endpoints. See `services/document-service/src/main/java/` and migrations 001–003.
- Verified: Retrieval Service has contracts, API/service components, provider adapters, dense Variant A and evaluation data. Its own docs say Variant A is not wired to the FastAPI search route/startup/readiness and production retrieval remains blocked pending provider/authorization/deployment gates (`services/retrieval-service/docs/dense-retrieval-variant-a.md`).
- Verified: `contracts/openapi/document.v1.yaml`, `retrieval.v1.yaml`, `retrieval-evidence.yaml`, `chat.yaml`, and `llm-inference.yaml` are proposals/contracts; existence alone does not prove deployed behavior. `contracts/openapi/common.yaml` has no paths.
- Verified: `docs/architecture/document-contract-v1.md` is explicitly a proposal needing cross-owner decisions; it still describes PostgreSQL/pgvector while current D03 work is MongoDB-oriented. No approved model, revision, dimension, tokenizer, vector metric/index config or candidate score semantics were verified.
- Verified: V2 tracker says D01 NOT STARTED, D02 LOCKED, approval LOCKED, D03–D10 LOCKED; no `APPROVED: Dxx` evidence is recorded. This remains the controlling task gate even where code exists.

## 3. Git state and base

- Checkout: branch `Linh`, HEAD `1ffb0f8dd443f2afb6ff0a07b177e338f56a78d4`, tracking `origin/Linh`.
- Remote read: `git ls-remote origin refs/heads/Linh refs/heads/main` succeeded. Verified remote refs: `origin/Linh` `1ffb0f8dd443f2afb6ff0a07b177e338f56a78d4`; `origin/main` `4b09c2301662882eeef56bdd1df4106532d2812d`. No fetch or integration was done; branch ancestry against that current main was not verified.
- Worktree is heavily dirty, including modified assignment, deleted legacy prompt files, untracked V3/V2 prompt bundle, handoffs, reports, plans, output, test results, `.worktrees/`, and `services/chat-service/env`. Ownership of unrelated items is not established. They were preserved; no broad staging or cleanup was performed.
- Existing worktrees include `2026-12-16-d05/discovery` at `b060997` (outside this checkout under configured workspace) and multiple pre-existing task worktrees. Their contents/ownership were not altered. D04 handoff identifies its separate task worktree at `tttl-2026-12-16-d04-chunking`, baseline `e86fec3`.

## 4. Traceability matrix

| # | Requirement / verified owner | Related DATA | Evidence checked | Status | Gap / next evidence needed |
|---|---|---|---|---|---|
| 00 | Coordination, scope and accepted status / Linh coordinator | All | V3, V2 README, master rules, tracker | PARTIAL | Tracker and V3 differ from code reality; reconcile only through authorized gate updates with SHA and acceptance. No blanket completion sign-off. |
| 01 | Authorized PDF upload E2E / Linh; Platform dependency Duy Tâm | D01, D02, D09 | Upload controller/service, course authorization adapter, upload contract; historical 2026-10-26 scout | PARTIAL | Code exists, but checked evidence is mock/unit or historical; no current repeatable E2E proving Auth/Tenant + DB + S3 + Redis side effects for U1–U7. |
| 02 | Retrieval/ingestion contract agreement / Linh with Duy Tâm, Thanh Tâm, Thanh | D02 | Document, Retrieval and Chat OpenAPI; Document and Retrieval provisional contract docs | BLOCKED | Conflicting endpoint/field shapes and unfinished agreement. Owner approvals needed for ACL/evidence lifecycle, provider API, errors/timeouts, model/index and status semantics. |
| 03 | Versioned ingestion/chunk/embedding schema / Linh | D04–D06 | D03 evidence report, migrations 001–003, Document source tree | PARTIAL | D03 Mongo migration/evidence is ongoing; no accepted end-to-end schema for chunk+embedding+version verified. Current branch does not establish D03 acceptance. |
| 04 | Idempotent worker lifecycle / Linh; platform dependencies as assigned | D03–D07 | Redis listener/worker, extraction reservation/commit/publisher code; D03 evidence | PARTIAL | Components and focused tests exist; listener activation, audit/recovery/retry/DLQ/ACK/cutover and lifecycle acceptance remain incomplete in D03 evidence. Document remains PROCESSING after extraction in cited evidence. |
| 05 | Page-aware PDF text extraction / Linh | D03 | PDFBox extractor, extracted page model/repository/tests, D03 evidence | PARTIAL | Extraction is implemented and tested in scoped fixtures; real upload-to-persisted-pages/runtime and full D03 recovery/security acceptance remain open. |
| 06 | Versioned embeddings and vector index / Linh + Model AI/architecture decision owners | D04–D06 | D04 handoff; D05 discovery worktree; Document and Retrieval contracts | BLOCKED | D04 handoff says tokenizer/model limits unresolved and acceptance PARTIAL. D05 is locked; no approved model/dimension/normalization or usable embedding/index runtime evidence in current branch. D06 has no accepted vector DB/metric/index decision. |
| 07 | Authorized document view and processing status / Linh, Platform for current auth | D07 | DocumentOperationsController, PersonalDocumentController, operations contract/tests | PARTIAL | Some operations/status endpoints exist, but acceptance for all required scopes, current authorization, lifecycle consistency and cross-service E2E is not established. |
| 08 | Safe document deletion / Linh | D07 | Document API contract proposes deletion; personal document lifecycle has delete/deletion routes; Document operations service/tests | PARTIAL | Personal-document behavior exists; course-document delete, immediate retrieval exclusion, worker race, blob/chunk/vector cleanup and stale evidence acceptance are not proven. |
| 09 | ACL-protected retrieval / Linh; Platform/Tenant and Retrieval owners | D07, D08 | Retrieval ACL contract/client/component/tests; Document delegated authorization interfaces; Variant A docs | BLOCKED | Retrieval component is not wired into runtime; Document vector search implementation is absent in inspected source. Real current-authorization and pre-Top-K document ACL enforcement cannot be accepted. Provider contract differs from Document draft. |
| 10 | Retrieval dataset and metrics / Retrieval owner (Thanh Tâm per assignment); Linh supplies Document evidence | D09 | Retrieval evaluation synthetic dataset and evaluation docs; prompt 10 | PARTIAL | Synthetic/versioned evaluation artifacts exist; no verified agreed dataset/config and actual A/B/C comparison meeting acceptance across a live integrated retrieval stack. |
| 11 | Baseline reranker B / Model AI owner, not verified by prompt bundle | — (outside D01–D10) | Prompt 11 and retrieval docs; no accepted deployment evidence inspected | UNVERIFIED | Identify accountable Model AI owner, approved baseline/model/version and acceptance; do not build under DATA gate. |
| 12 | Fine-tuned reranker C / Model AI owner, product/data approver | — (outside D01–D10) | Prompt 12; no approved training-data/model acceptance found | BLOCKED | Must establish permitted dataset/labels, owner, reproducibility, evaluation threshold and approval before training. |
| 13 | Versioned inference API / Model AI owner; Retrieval contract consumer | — (outside D01–D10) | `contracts/openapi/llm-inference.yaml`, prompt 13 | UNVERIFIED | Contract presence is not runtime evidence. Confirm owner/runtime/auth/versioning/error behavior and integration contract. |
| 14 | Full security/durability E2E / Linh + Duy Tâm + Thanh Tâm (+ Thanh UI evidence if applicable) | D09 | Prompt 14; D03 evidence; D04 handoff; retrieval tests | BLOCKED | Required upload→READY→retrieval→citation, delete/retry/crash/stale index and cross-scope cases are not evidenced together on real dependencies. |
| 15 | Validated handoff / Linh, reviewed by Duy Tâm, Thanh Tâm and Thanh | D10 | Prompt 15; current handoffs; tracker | BLOCKED | Depends on acceptance of 01–14; cannot hand off as validated MVP. Can only record current limitations after owner reviews and supporting evidence. |

### Evidence limitations

- Prompt acceptance requires runtime/owner approval, not only source or unit tests. This scout did not run tests or contact service owners.
- Model AI ownership is not assigned in the inspected prompt/tracker. Rows 11–13 therefore cannot be routed to a named verified owner yet.
- Remote refs were readable, but no PR/CI status was fetched or validated. No PR/CI acceptance is claimed.

## 5. DATA D01–D10 gate status

| D-task | Tracker gate | Technical evidence found | Scout assessment |
|---|---|---|---|
| D01 | NOT STARTED | Prior project/document scouts exist; no D01 gate report/approval in tracker | UNVERIFIED; perform/accept D01 only after sequence authorization |
| D02 | LOCKED | Draft contracts and unresolved cross-owner decisions | BLOCKED pending D01, then contract decision/approval |
| D03 | LOCKED | Extensive ongoing MongoDB extraction code and partial evidence in `docs/reports/d03-mongodb-integration-evidence.md`; current HEAD preserves local extraction work | PARTIAL technically; gate remains LOCKED and not accepted |
| D04 | LOCKED | `docs/handoffs/2026-12-16-d04-chunking.md`: focused tests 12/12, full service 94 passed/38 skipped, but approved tokenizer/model limits and runtime/security evidence are outstanding | PARTIAL; gate remains LOCKED |
| D05 | LOCKED | Existing discovery worktree/branch is listed; no acceptance can be inferred from branch name | UNVERIFIED/PARTIAL pending read-only inspection of its task handoff and evidence by authorized owner |
| D06 | LOCKED | No accepted vector DB/metric/index decision or vector persistence/runtime in inspected current Document source | BLOCKED on D05 and architecture/owner decision |
| D07 | LOCKED | Some document/personal-document operations and delegated authorization code exist | PARTIAL; needs accepted current-ACL/lifecycle contract and scoped evidence |
| D08 | LOCKED | Retrieval-side API/component and contracts exist; Document search provider unresolved | BLOCKED on D07 and D02 provider contract |
| D09 | LOCKED | Retrieval unit/contract/evaluation and partial Document test evidence | PARTIAL; integrated real-stack security/reliability gate not met |
| D10 | LOCKED | Current task handoffs exist, but no acceptance/handoff sign-off to Retrieval owner | BLOCKED pending D09 and recipient confirmation |

No tracker line was changed. Technical progress does not unlock a D-task.

## 6. Ownership and contract gaps

- Verified owners from the prompt pack: Linh owns Document DATA; Duy Tâm owns Platform/Auth/Tenant dependencies; Thanh Tâm owns Retrieval/Chat/evaluation inputs; Thanh reviews UI/state/citation integration. Prompt 10 names Retrieval evaluation owner as Thanh Tâm. Model AI owner for prompts 11–13 is not explicitly named in the tracker or verified assignments reviewed.
- Contract gaps: public/internal Document vs Retrieval search endpoint and DTO shape conflict; tenant/course actor binding and document ACL enforcement ownership need agreement; processing/publication/version lifecycle needs one approved definition; embedding model/revision/dimensions/tokenizer/normalization, metric/index, score ordering/ties/Candidate-K, errors/deadlines/cancellation are undecided.
- Architecture gap: current Document persistence direction in V1 draft (PostgreSQL/pgvector) conflicts with ongoing MongoDB D03. Must resolve via approved contract/ADR; do not migrate based on a prompt example.

## 7. Dependency-aware order and proposed remaining work

Keep V2 strict sequential order; do not launch parallel tasks or unlock downstream items:

1. D01 scout/current-state acceptance, record exact SHA/evidence and resolve status against latest permitted source.
2. D02 finalize and obtain named approvals for Document↔Retrieval, Tenant ACL, lifecycle, model/index and operational error contracts.
3. Obtain the required explicit `APPROVED: D03` gate; continue only D03 until its own test/review/acceptance is complete. Preserve current local and task-worktree work.
4. After each explicit gate, proceed D04→D05→D06→D07→D08→D09→D10. D04 must resolve approved tokenizer/limits; D05 must establish model/version/dimension/normalization; D06 requires approved vector engine/metric/index; D07/D08 depend on ACL/provider contracts; D09 needs real dependency integration; D10 needs recipient acceptance.
5. Outside DATA: create separately approved owner tasks for prompt 10 evaluation approval if it exceeds D09, prompt 11 baseline B, prompt 12 fine-tune C and prompt 13 inference. First identify Model AI owner, dataset permissions, approved evaluation thresholds, deployment/auth and handoff boundaries. No execution under this scout.
6. Prompt 14/15 remain final integration/acceptance and handoff after predecessor gates; do not claim full MVP before runtime and owner acceptance.

## 8. Commands and baseline

- Read-only Git state commands: `git status --short --branch`, `git branch -vv`, `git log -10 --oneline`, `git worktree list`, `git rev-parse HEAD`, `git diff --name-status`, `git ls-remote origin refs/heads/Linh refs/heads/main`.
- Remote lookup succeeded with SHAs recorded above. No fetch, test, build, integration, or source mutation was performed.
- `$scout` is read-only apart from this report. No source/config/tracker was changed.

## 9. Risks, assumptions and next permitted step

- The dirty tree contains user/task work and ownership-unknown files; preserve them. Current D04 and D05 isolated task resources are not to be switched, reset, cleaned or reused.
- V2 tracker says strict sequential and no parallel agents/tasks/worktrees/sessions; this scout used no delegation and did not start D02 or later work.
- The repository workflow requires one stage per request and user go-ahead before the next stage. Recommended next permitted step: user selects `$brainstorm` if cross-owner contract/model choices must be decided, or `$plan` only after those choices and the required D01/D02 gate are already approved. No implementation is authorized by V3 itself.
- Cleanup: this scout created no branch, worktree, backup, fixture or temporary resource; only the allowed scout report was added. Existing untracked items are preserved.
