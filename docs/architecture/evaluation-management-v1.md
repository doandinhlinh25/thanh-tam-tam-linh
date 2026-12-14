# Course evaluation management API

Backend for the existing admin EvaluationPage; the frontend and offline CLI are
unchanged. Management data belongs to Chat MongoDB. There is no PostgreSQL store
or new paid service. Feature flag `EVALUATION_MANAGEMENT_ENABLED` defaults false.

## Authority and privacy

Every list/detail/export/write resolves current Auth identity through Tenant with
`CHAT_SERVICE_TOKEN`, unique tokenAdmin cookie and matching X-Tenant-Id. Tenant
allows `evaluation:read/write` only for current tenant owner/admin or assigned
lecturer and uses existing CourseService.canAccessCourse. Students and platform
admins without a tenant management membership do not get a bypass. Writes need
exact allowed Origin and valid X-CSRF-Token; management read delegation cannot
authorize writes. Runtime execution additionally checks chat:ask, then uses the
normal short-lived Actor Delegation in the real Retrieval pipeline. Scope is
rechecked before returning/exporting data and after model generation.

Only course data is supported. Expected source IDs are evaluation labels, never
authorization selectors or URLs to fetch. No personal-document sources, arbitrary
prompts, model URLs, provider keys or browser actor IDs are accepted. Dataset
content and generated answers are shared only within the authorized course's
management view; no ordinary chat/conversation/feedback record is created.
Cookies, CSRF tokens and delegation references stay request-local and are never
written to evaluation collections, exports or logs.

## API flow

See [OpenAPI](../../contracts/openapi/evaluation-management.v1.yaml) and
[JSON examples](../../contracts/examples/evaluation-management.v1.json).

1. POST `/api/v1/tenants/{tenant}/evaluation-sets` with name, courseId, optional
   questions and Idempotency-Key. Questions include referenceAnswer, evidence
   label, answerable and optional expectedSources[{documentId,chunkId?}]. IDs are
   server-created. Maximum50 questions, question4000/reference8000/evidence2000 chars.
2. GET list/detail; PUT the whole set with its revision and question IDs to
   add/edit/remove questions or rename. An unknown/duplicate question ID is
   rejected. DELETE with revision soft-deletes the set; history remains available.
3. POST `/evaluation-sets/{id}/runs` with setRevision and Idempotency-Key returns
   HTTP202 and an immutable question snapshot. It does not call a model yet.
4. POST `/evaluation-runs/{id}/advance` with the returned nextIndex executes at
   most one case synchronously using the current browser session. Repeat with
   new nextIndex until terminal. Retrying an already-completed index reads state
   without a second call. GET run polling never drives execution. A client can
   stop and resume with a new valid login and the same current course rights.
5. GET `/evaluation-runs?setId=…&pageSize=6` supplies recent history/trend summaries.
   GET run gives per-case answer, citations, actual retrieved-source identities,
   safe error code, latency and model/provenance metadata. POST cancel fences late
   results; it does not guarantee that an already-issued provider call is unbilled.
6. GET `/evaluation-runs/{id}/export?format=csv|json` exports current persisted
   snapshot/results, including explicit pending/partial/error states. CSV quotes
   cells and prefixes potentially executable spreadsheet formulas; JSON preserves
   original strings. Exports have no-store/nosniff and bounded4MiB bodies.

This request-driven execution contract avoids storing browser sessions for a
background worker. A future frontend adapter must call advance; it cannot expect
queued runs to execute simply by polling. No frontend adapter is part of this change.

## Durable state and concurrency

Collections: evaluation_sets, evaluation_runs, evaluation_guards, evaluation_budgets.
Canonical create/start IDs hash tenant+trusted actor+idempotency key. Same key
with another payload returns409; raw idempotency keys are not persisted. Set
revision CAS and a write fence prevent edit/delete vs snapshot write skew.

Run state: queued → running → queued until completed/completed_with_errors.
Cancellation and abandoned-run interruption are terminal. One active run per
tenant/course; after15 minutes without activity an authorized new start can mark
the abandoned run interrupted and replace its guard. Old results cannot revive it.

Advance claims a50-second lease and reserves a daily tenant call budget before
external I/O, using a short Mongo transaction. No model call occurs in a database
transaction. Case timeout30s plus bounded delegation cleanup fits inside the
lease. Finish requires the current lease; cancel/expired/stale completions cannot
publish answers. Expired lease recovery records CASE_INTERRUPTED, advances that
case as a technical error and never retries a possibly billed call automatically.
Run/model retries require an explicit new run and key.

`EVALUATION_DAILY_CASE_LIMIT` defaults100 reserved cases per tenant per UTC day,
including failed/cancelled/ambiguous calls. No refunds that could accidentally
permit duplicate spending. Existing provider output/token/time limits still
apply. Budget exhaustion returns429 EVALUATION_CASE_BUDGET_EXCEEDED with Retry-After.
There are no automatic provider calls during application startup or tests.

## Metric semantics

Always report metricVersion=evaluation-live-v1 and method names. Percentages0–100:

- recall: expected unique document/chunk labels found among the actual returned
  Retrieval candidates divided by expected labels. This is recall at the returned
  final K (current pipeline A requests20 candidates/final8), not recall of cited-only
  sources or a claim of complete corpus relevance judgments.
- citationAccuracy: returned citations matching expected labels divided by returned
  citations. It measures labeled source agreement, not semantic faithfulness.
- answerQuality: Unicode-normalized reference token F1 after numeric citation
  markers are removed. It is lexical overlap, not an LLM judge or semantic grade.
- refusalAccuracy: match between actual answered/insufficient_evidence state and
  expected answerability. Transport/provider/technical errors are excluded.

Missing expected source labels or undefined denominators produce null with a
reason; no synthetic scores or zero/100 stand-ins. Refusal-reference F1 is not
applicable. Summary includes measured counts, technicalErrors and progress so a
partial run is not presented as a complete benchmark. Runtime uses real configured
Retrieval/LLM clients and the actual AIPipeline; the offline CLI's synthetic
adapters are never imported. Each case records the actual model/index/provenance;
operators should compare runs with matching metadata, not assume global config
stayed identical across a restart.
Summary values are unweighted means over measured cases, not pooled citation ratios.

## Rollout and verification

From Chat service, configure its normal Mongo replica-set database and run
`python -m scripts.evaluation_migrate` before enabling. This is additive and does
not modify/drop existing Chat indexes.
Provision Chat's runtime principal for the four new collections and a migration
principal with createIndex privileges; no other service database is required.
The feature is off by default; set
EVALUATION_MANAGEMENT_ENABLED=true and a deliberate daily case limit only after
Tenant/Chat deployment, gateway config validation and model/retrieval integration
verification. Do not reuse a different service's credentials.

Rollback: disable the feature; retain history, guards and spent-budget records.
No real-data migration, provider call, deployment, commit or push was performed
while implementing locally. Contract/API tests use a native isolated Mongo
replica set, actual pipeline and controlled external I/O fixtures. They do not
establish production answer quality or substitute for live-provider acceptance.
