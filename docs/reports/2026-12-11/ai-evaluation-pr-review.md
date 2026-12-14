# AI evaluation PR self-review

Base: a5002d2 (main). Scope: backend evaluation sets, live pipeline execution,
history and CSV/JSON export; frontend and existing offline CLI unchanged.

## Findings and resolution

1. Medium confirmed defect, evaluation_repository.py page(): full snapshots inside
   the history facet exceeded Mongo's16MiB BSON limit. Reproduced with16 runs of50
   questions, fixed database projection, regression passes with summary preserved.
2. Medium confirmed defect, reporting-authorization.v1.yaml: evaluation actions
   were absent from the accepted-action enum. Added both actions and regression.

Re-review found no remaining confirmed defect in the feature. Course scope uses
existing CourseService authorization, writes require current session and CSRF,
generation rechecks authority, cancellation fences late results, and ambiguous
leases do not automatically invoke a model twice. Exports have bounded size,
formula-safe CSV and current authorization checks.

## Evidence and limits

Full isolated native Mongo Python suite after projection:545 passed,2 skipped.
Final targeted metrics/contract/API/Mongo after contract fix:21 passed. Root Node
suite:95 passed; native Tenant policy:1 passed; routing/config:14 passed. Build,
typecheck and chat-service Ruff pass. Two skips remain separate-principal Mongo
checks. Live providers and Docker gateway evaluation E2E have not been run.

Decision: APPROVE WITH CONDITIONS for deployment; keep feature disabled until
real provider/dependency/DB permissions are verified and independent review is
obtained. Same-session self-review is not independent approval. Check remote CI
on exact pushed head separately. Existing Lavie test portability failures are
outside authorized fix scope; never bypass them to claim a green run. No merge.
