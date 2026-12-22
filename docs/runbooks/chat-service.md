# Runbook: chat-service

Owner: Chat/AI owner (người 04). Scope: `services/chat-service` and its database `tt_chat_db`.
Source requirements: `docs/architecture/document.pdf` §25 (Definition of Done) and §26 (Go/No-Go).

> [!IMPORTANT]
> The service owns **only** `tt_chat_db`. Never give its principal access to `tt_document_db`, `tt_tenant_db`, `tt_auth_db`, or any other service database. Never delete the legacy PostgreSQL chat data before the backfill and compare steps pass and the cutover and rollback are signed off (§26).

## 1. Configuration

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | Connection string for the dedicated `tt_chat_app` principal. It must be a replica set, because transactions are used. |
| `MONGODB_DATABASE` | `tt_chat_db` |
| `CHAT_QUOTA_SOURCE` | `tenant`: Tenant quota v1 decides every chat question. This is the default in production and staging, which refuse to start with any other value. `local`: Chat's own UTC counter, for development only (the default there). |
| `CHAT_TENANT_DAILY_REQUEST_LIMIT` | Used only with `CHAT_QUOTA_SOURCE=local`: per-tenant answers per UTC day, `0` disables it (default). Must be `0` with `tenant`. Usage is recorded either way. |
| `TENANT_SERVICE_URL`, `AUTH_SERVICE_URL`, `RETRIEVAL_SERVICE_URL`, `CHAT_SERVICE_TOKEN`, `CHAT_TO_RETRIEVAL_SERVICE_TOKEN` | Upstream dependencies. These are validated at startup. |
| `LLM_*` | Provider settings. `/health/ready` requires these. |

The default LLM is `deepseek-v4.1-flash-free` through the 100milionseek relay (`LLM_BASE_URL=https://100milionseek.top/v1`), chosen on 2026-12-22. The relay is a third-party service, not DeepSeek itself, so send it synthetic or public course data only. Calls take about 13 s and the relay sometimes answers `503` when overloaded, which reaches users as `LLM_UNAVAILABLE`; unless a backup model is set with `LLM_FALLBACK_*` (see the Chat README); keep `LLM_TIMEOUT_SECONDS=120` and `LLM_MAX_OUTPUT_TOKENS=1024`. The model is not in the price table, so usage is stored with `costStatus=unpriced`.

Secrets come from the secret store. Never commit real values; `.env.example` holds placeholders only.

## 2. Least-privilege database principal

Create the principal once per environment, as a DBA with `userAdmin` on `tt_chat_db`:

```javascript
db.getSiblingDB("tt_chat_db").createUser({
  user: "tt_chat_app",
  pwd: passwordPrompt(),
  roles: [{ role: "readWrite", db: "tt_chat_db" }]
})
```

Staging/production rollout steps and pass criteria: [go-no-go/01-mongo-chat-principal.md](go-no-go/01-mongo-chat-principal.md).

Evidence that the principal is isolated comes from `tests/integration/test_mongodb_principal_isolation.py`. These tests check that the chat principal cannot read or write `tt_document_db`, `tt_tenant_db` or `tt_auth_db`, that `listDatabases` returns only its own database, and that `tt_document_app` cannot read `tt_chat_db`. To run them:

```powershell
cd services/chat-service/tests/integration
docker compose -p chatauth -f mongo-auth.compose.yaml up -d --wait
cd ../..
$env:MONGODB_AUTH_TEST_URI="mongodb://test_root:test_root_synthetic_pw@localhost:27019/?authSource=admin&directConnection=true"
uv run --extra dev python -m pytest tests/integration/test_mongodb_principal_isolation.py -q
```

## 3. Deploy and readiness

1. Bootstrap indexes before serving traffic. The script is idempotent and safe to re-run:
   `uv run python -m scripts.mongodb_migrate`
   The script also drops the legacy `model_usage.usage_request` index. Application code never wrote to that index.
2. Start the service and check:
   - `GET /health/live` returns `200 {"status":"alive"}` once the process is up. It never touches the database, so a database outage does not restart the process.
   - `GET /health/ready` returns `200 {"status":"ready"}` only when the LLM configuration is present **and** MongoDB answers a `ping` within `READINESS_MONGO_TIMEOUT_SECONDS` (default 2 s). Otherwise it returns `503 {"status":"not_ready","checks":{"config":"ok|fail","mongodb":"ok|fail|skipped"}}`; the body never contains the URI or error details. The result is cached for `READINESS_CACHE_SECONDS` (default 5 s). Readiness does not call Tenant, Auth or Retrieval.
   - Emergency switch: `READINESS_CHECK_MONGODB=false` restores config-only readiness (for example during a planned replica-set election), then set it back.
   - Startup fails fast if the Tenant, Auth or Retrieval configuration is invalid (`Settings.validate_chat_authorization`).
3. Smoke test: send one authorized course chat request through the gateway. Confirm that a `model_usage` document exists for that tenant.

### Metrics

`GET /metrics` serves Prometheus text format. It is **internal**: it is not in the OpenAPI document and not under `/api/v1`. **Never add a public gateway route for it**; scrape it from inside the cluster network. Values are per process: with several uvicorn workers, each worker reports its own numbers unless Prometheus multiprocess mode is configured (not done).

| Metric | Labels | Meaning |
| --- | --- | --- |
| `chat_requests_total` | `status` = `answered`, `insufficient_evidence`, `client_error`, `quota_exceeded`, `technical_error` | Outcome of each chat question. Answers are counted only after they are committed. |
| `chat_latency_seconds` | `step` = `retrieval` (includes actor delegation), `llm`, `total` | Histogram, buckets up to 60 s. |
| `chat_refusals_total` | `reason` = `empty_query`, `insufficient_evidence`, `semantic_refusal` | Safe refusals. |
| `chat_technical_errors_total` | `code` = Chat's own error codes (`RETRIEVAL_*`, `LLM_*`, `AUTH_*`), `UNHANDLED`, `OTHER` | Failures that are not client errors. |
| `chat_llm_tokens_total` | `kind` = `prompt`, `completion` | Tokens reported by the provider. |

Labels never contain tenant, course, user, conversation or request identifiers; per-tenant and per-course figures come from `tt_chat_db.model_usage`. Unknown label values are collapsed to `other`/`OTHER`.

Starting points for alerts (tune on real traffic):
- `sum(rate(chat_requests_total{status="technical_error"}[5m])) / sum(rate(chat_requests_total[5m])) > 0.05`
- `histogram_quantile(0.95, sum by (le) (rate(chat_latency_seconds_bucket{step="total"}[5m]))) > 20`
- any increase of `chat_technical_errors_total{code="LLM_PROVIDER_RATE_LIMITED"}` or `{code="RETRIEVAL_SERVICE_UNAVAILABLE"}`

## 4. Usage and quota operations

- One document is written to `tt_chat_db.model_usage` per persisted answer. This includes `insufficient_evidence` answers. The write happens in the same transaction as the messages. Requests that fail upstream (retrieval or LLM errors) write nothing.
- `model_usage` is for reporting only. With `CHAT_QUOTA_SOURCE=tenant` it never decides whether a question is allowed.
- With `tenant`, Chat asks Tenant to consume one unit before retrieval and the LLM run. Tenant enforces a tenant cap and a per-user cap atomically per Vietnam day. Over the cap, the caller gets `429` with `Retry-After` (seconds until midnight in Vietnam): `CHAT_QUOTA_EXCEEDED` for the tenant cap, `CHAT_USER_QUOTA_EXCEEDED` for the user cap. An accepted unit is not refunded if the answer later fails.
- **Before switching an environment to `tenant`**, run the Tenant quota migration, also on a new empty database: stop quota writers, back up, then `npm run quota:chat:migrate -- --dry-run` and `npm run quota:chat:migrate -- --apply --writers-stopped` with `TENANT_QUOTA_MIGRATION_URI` set. Until then Tenant answers `503 QUOTA_MIGRATION_REQUIRED` and every chat question fails with `503 AUTH_DEPENDENCY_FAILURE`. Full steps: [tenant-quota-policy-v1.md](../architecture/tenant-quota-policy-v1.md#offline-migration-and-rollout).
- With `local` and a limit above `0`, a tenant over the limit receives `429 CHAT_QUOTA_EXCEEDED`, with `Retry-After` counting to the next UTC day. This limit is soft under concurrency: requests in flight at the same moment can overshoot it.
- Daily usage for one tenant:

```javascript
db.model_usage.aggregate([
  { $match: { tenantId: "<tenant>", createdAt: { $gte: ISODate("<YYYY-MM-DD>T00:00:00Z") } } },
  { $group: { _id: null, answers: { $sum: 1 }, tokens: { $sum: "$totalTokens" } } }
])
```

## 5. Backup and restore drill

Back up `tt_chat_db` with the chat-scoped credential, or with a backup role:

```bash
mongodump --uri "$MONGODB_URI" --db tt_chat_db --archive=tt_chat_db-$(date +%F).gz --gzip
```

Restore drill, to be run on staging only and never against production:

```bash
mongorestore --uri "$STAGING_URI" --archive=tt_chat_db-<date>.gz --gzip \
  --nsFrom 'tt_chat_db.*' --nsTo 'tt_chat_db_restore.*'
```

Then:

- Compare `countDocuments` per collection with the source (`conversations`, `messages`, `citation_snapshots`, `feedback`, `model_usage`).
- Run `scripts.mongodb_migrate` against the restored database.
- Run one authorized read (`GET /api/v1/conversations`).
- Record the date, the archive checksum and the counts in the release notes.

> [!WARNING]
> This drill has **not** been run against a real staging environment yet; it is still required by §26.

## 6. Legacy PostgreSQL backfill

The tool is `scripts/postgres_backfill.py`. It reads `psql` JSONL exports, never connects to PostgreSQL, and never deletes data.

1. Export, read-only (the SQL is in `EXPORT_SQL` in the script):
   ```bash
   psql "$PG_RO_URI" -At -c "SELECT row_to_json(t) FROM conversations t ORDER BY id" > conversations.jsonl
   psql "$PG_RO_URI" -At -c "SELECT row_to_json(t) FROM messages t ORDER BY id"      > messages.jsonl
   psql "$PG_RO_URI" -At -c "SELECT row_to_json(t) FROM feedbacks t ORDER BY id"     > feedbacks.jsonl
   ```
2. Dry run, then review the `skipped` reasons with the data owner:
   `uv run python -m scripts.postgres_backfill --input <dir>`
3. Apply. Documents are inserted only if missing, so re-running is safe:
   `... --apply`. Exit code `2` means some IDs already exist in another tenant's or owner's scope; investigate before continuing.
4. Compare: `... --compare`. Exit code `0` is required before sign-off.

Mapping rules:

- Legacy feedback ratings: an integer of 3 or more becomes `positive`, anything lower becomes `negative`. This is the same rule the API uses.
- Feedback from a user who is not the conversation owner is skipped, because Mongo feedback is scoped to the owner.
- Orphan rows are skipped.
- Duplicate feedback for the same message and user keeps the latest row.

## 7. Rollback

- **Application:** redeploy the previous image. The schema changes are additive (new indexes, new `model_usage` documents), so the previous build ignores them.
- **Quota:** production and staging cannot fall back to the local counter. To relieve a tenant, raise its quota through the platform-admin tenant routes. To roll back the policy itself, follow the coordinated pause in [tenant-quota-policy-v1.md](../architecture/tenant-quota-policy-v1.md#offline-migration-and-rollout). In development, `CHAT_QUOTA_SOURCE=local` with `CHAT_TENANT_DAILY_REQUEST_LIMIT=0` turns enforcement off.
- **Backfill:** every migrated document has `legacySource: "postgres"`. To undo the backfill in a non-production database, run `deleteMany({legacySource: "postgres"})` on `conversations`, `messages` and `feedback`. PostgreSQL stays untouched and remains the source until sign-off.
- **Database:** restore from the latest archive (§5).

## 8. Go/No-Go evidence (Chat rows of §26)

| Gate | Evidence |
| --- | --- |
| A dedicated runtime credential, with negative permission tests that actually run | `test_mongodb_principal_isolation.py` (2 tests, real auth-enabled MongoDB) |
| `tt_document_app` cannot read `tt_chat_db`, and the reverse | the same tests |
| Chat does not use client `X-Tenant-Id` or `X-User-Id` for authority | `test_chat_authorization.py` (forged headers ignored, CORS preflight rejects `X-User-Id`) |
| Citations map to the snapshot; insufficient evidence is not reported as a retrieval error | `test_chat_final_component.py` (real Mongo: `empty` returns 200 `insufficient_evidence`; 503, 504 and 502 are distinct) |
| PostgreSQL is not deleted before backfill, compare and sign-off | §6; the tool reads exports only |
| An LLM refusal is not reported as a technical error | **Known gap (F1):** with a real model, refusals that carry no `[n]` token become `LLM_INVALID_RESPONSE` (502) instead of `insufficient_evidence`. Evidence: `docs/reports/2026-12-06/2026-12-06-chat-eval-abc-variant-a.md` §4. Fix is a separate PR. |
| Restore from backup tested on staging | **Outstanding:** §5 drill; step-by-step drill and pass criteria in [go-no-go/02-restore-drill.md](go-no-go/02-restore-drill.md) |
| E2E with two real tenants | **Outstanding:** DevOps/QA environment; scenario and pass criteria in [go-no-go/03-e2e-two-tenants.md](go-no-go/03-e2e-two-tenants.md) |

## 9. Evaluation (A/B/C)

The evaluation runner lives in `app/evaluation` and drives the real `AIPipeline` over a synthetic dataset. See `app/evaluation/README.md` for usage and `app/evaluation/docs/` for the dataset card, rubric and labeling guideline.

- Offline (no network, no key): `uv run python -m app.evaluation.cli run --variant A --mode offline --split all --output <new absolute dir>`.
- Real model (needs `LLM_*` in `.env`; free-tier safe: 8 requests/minute, hard request and token budgets): add `--mode llm`.
- Output directories are never overwritten, and artifacts are scanned for credentials before publication.
- Variants B and C report `not_run (reranker unavailable)` until a reranker is delivered (owner: Người 3, contract in `contracts/openapi/retrieval-evidence.yaml`). Never present A's numbers as B or C.
- Results on this dataset are mechanics checks. The dataset is synthetic with draft labels pending human review, and faithfulness is only measured from independent human labels.
- Latest report: `docs/reports/2026-12-06/2026-12-06-chat-eval-abc-variant-a.md`.
