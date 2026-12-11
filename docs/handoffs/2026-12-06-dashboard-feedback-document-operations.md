# Handoff: dashboard-feedback-document-operations

- Task: lập kế hoạch backend dashboard/feedback/document processing; frontend giữ
  nguyên, chưa code.
- Baseline `176cd0e7909d5379106f6a6b2efb768d6c55794b` trên nhánh gateway hiện tại.
- Plan `docs/plans/2026-12-06/dashboard-feedback-document-operations.md` (DRAFT).
- Plan stage DONE; chưa Cook, tạo branch, source/config change, test, push hoặc PR.
- Đã xác minh Document queue dedup theo version; cần attempt/outbox và worker
  contract, không replay cùng job ID hoặc fake completion. Chưa thấy consumer thật.
- Feedback read policy đề xuất opt-in/minimal snapshot, không course_only = public.
- Auth management actor extension/read policy là prerequisite vì v1 chỉ chat:ask.
- Dashboard compose bằng service APIs, không cross-DB; partial/null trung thực.
- Chờ duyệt policy/scope và handoff worker; không khẳng định đủ runtime trước evidence.

## Cook — approved implementation, 2026-12-06

The Plan-stage statements above describe the earlier planning handoff. The user
subsequently approved implementation. Current branch is
`feat/duy-tam-dashboard-feedback-document-20261206`, based on `176cd0e7`;
implementation is local/uncommitted, with no push, PR, merge or deployment.

Implemented scoped dashboard, consent-aware feedback list/detail/summary and
Document metadata/processing/retry control, plus separate Auth management proofs,
Tenant current-scope checks, durable attempt/outbox/audit, worker lease/generation
fencing, additive indexes, exact gateway routes, OpenAPI/examples and CI config.
Frontend is unchanged. Existing Scout/Plan files are preserved.

Full file/task mapping, actual failures/deviations and evidence boundaries:
[Cook report](../reports/2026-12-06/2026-12-06-dashboard-feedback-document-operations-cook.md).
Credential/migration/rollout/recovery/worker handoff:
[operations guide](../architecture/backend-operations-v1.md).

Remaining: actual compatible PDF/vector consumer and real Redis/S3/Kong E2E,
Mongo principal isolation, remote CI and independent review. Do not enable
worker-v2/reprocess gates before those pass. T7/T9/T10/T11/T12 are partial at the
runtime/review boundary; local adapter tests are not full ingestion evidence.

Final local checks: npm regression 87/87, TypeScript PASS, operations 4/4;
Python 455 passed/2 skipped, Java 56 passed/1 skipped. YAML/local refs/JSON and
diff whitespace checks passed; no frontend changes or real environment secrets.
User subsequently authorized commit, push and a PR; publication will use the
same duy-tam branch, target main, with no merge/deployment. The base includes
pending Auth/registration/gateway dependency commits; PR must disclose this.
