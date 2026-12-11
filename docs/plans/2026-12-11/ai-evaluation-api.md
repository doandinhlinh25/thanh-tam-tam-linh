# Backend AI evaluation API

Status: IMPLEMENTATION REQUESTED

User scope: “Bộ đánh giá AI và xuất kết quả … chỉ làm backend, các phần khác giữ nguyên”.
The user directly requests implementation; this document records the bounded
implementation choices, not a claim of separate detailed-plan approval.

Base: main a5002d2. Branch: feat/duy-tam-ai-evaluation-api-20261211.

1. Preserve all frontend and existing offline CLI evaluation code. New public
   management APIs belong to Chat, use its Mongo database, and require current
   Tenant admin/owner or assigned lecturer/course scope.
2. Add evaluation:read/write to Tenant reporting authorization, reusing the
   existing CourseService policy. Writes require Origin/CSRF; run execution also
   checks chat:ask. Never trust browser actor IDs or persist cookies/proofs.
3. Versioned question sets with course, reference answer, answerability and optional
   structured expected evidence. CRUD has revision/CAS and bounded pagination.
4. Durable run snapshots and per-case results, progress, cancellation and history.
   Start returns202; authenticated advance executes one case with a lease per
   request. Browser credentials stay request-local. No background cookie storage
   or pretending that polling executes queued work. Expired leases become an
   interrupted technical error without automatic duplicate LLM calls.
5. Use live AIPipeline and configured app clients (real Retrieval/LLM), never the
   synthetic CLI adapters. Observe returned candidates for Recall@K, compare
   expected citations, refusal correctness and explicit lexical reference F1.
   Missing judgments/undefined metrics remain null; errors do not become refusals.
6. Persist immutable run inputs/results, aggregate only measured values, export
   bounded CSV/JSON with spreadsheet formula protection and current ACL recheck.
7. Daily tenant call budgets, one active run per tenant/course, ≤50 questions/set,
   30s pipeline deadline plus bounded delegation cleanup. Feature defaults off.
   No new paid service/dependency or deployment.
8. Add OpenAPI/examples, additive indexes, gateway exact routes, regression tests
   using real Mongo and real HTTP boundaries with fake model/retrieval I/O only.
   No live provider calls during tests. Run meaningful targeted suites, then
   build/typecheck/regressions where affected. Leave code uncommitted/unpushed.

Acceptance: tenant/course isolation and student denial; CSRF writes; real runtime
adapter; snapshot consistency; idempotent creation/advance replay; concurrency,
crash/cancel fencing; honest metrics; CSV injection protection; no frontend diff.
Rollout: deploy indexes and configure dependencies before enabling; keep feature
off until actual model/retrieval integration evidence and owner approval. Disable
feature for rollback; preserve durable history and never delete real data here.
