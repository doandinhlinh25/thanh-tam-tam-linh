# Chat Service

Chat & RAG Service với cơ chế thẩm định bằng chứng (evidence gate), kiểm định trích dẫn (citation validator) và từ chối trả lời an toàn khi không đủ bằng chứng.

## Cấu trúc thư mục

- `app/api/`: Routing, controllers, middlewares và xử lý lỗi HTTP.
- `app/schemas/`: DTOs/Pydantic schemas cho request và response.
- `app/core/`: Cấu hình, logging, exceptions, security, constants.
- `app/domain/`: Entities, Value Objects, Enums, Repositories interfaces theo DDD.
- `app/services/`: Application services điều phối nghiệp vụ.
- `app/repositories/`: Cài đặt MongoDB repositories và document mappings.
- `app/ai/`: RAG pipeline, context builder, evidence gate, citation validator, prompt templates, LLM adapters.
- `app/integrations/`: Tích hợp database session/unit of work và HTTP client tới Retrieval Service.
- `app/evaluation/`: Bộ công cụ đánh giá (faithfulness, citation accuracy, answer relevance) và datasets.
- `app/observability/`: Metrics, Tracing và Audit logging.
- `tests/`: Unit tests, integration tests, contract tests và evaluation tests.
- `scripts/`: Scripts chạy evaluation và seed dữ liệu mẫu.
- `scripts/mongodb_migrate.py`: Tạo collections và indexes idempotently.
- `scripts/postgres_backfill.py`: Backfill dữ liệu chat PostgreSQL cũ (từ JSONL export) sang `tt_chat_db`; mặc định dry-run, có `--apply`/`--compare`.

Vận hành (least-privilege principal `tt_chat_app`, usage/quota, backup/restore, rollback): xem [docs/runbooks/chat-service.md](../../docs/runbooks/chat-service.md).

## Cài đặt & Chạy ứng dụng

```bash
# Cài đặt dependencies
pip install -e ".[dev]"

# Tạo file .env
cp .env.example .env

# Tạo collections và indexes trong MongoDB
python -m scripts.mongodb_migrate

# Chạy server
uvicorn app.main:app --reload --port 8000
```

Chat Service uses its own MongoDB database (`tt_chat_db`). Local development requires a MongoDB replica set because conversation/message/citation and delete operations use multi-document transactions. Configure `MONGODB_URI` and `MONGODB_DATABASE` through environment variables; production credentials must come from deployment secrets. For repository integration tests on Windows with Docker Desktop, run `docker compose -f tests/integration/mongo-replica-set.compose.yaml up -d --wait`, then initialize the member with `docker compose -f tests/integration/mongo-replica-set.compose.yaml exec mongo mongosh --port 27018 --quiet --file /tmp/mongo-init.js`. Set `MONGODB_TEST_URI=mongodb://localhost:27018/?replicaSet=rs0` for pytest; the fixture verifies that the host connection sees a writable `rs0` primary.

## Conversation and course answers

Course Chat returns one of three statuses:

- `answered`: the answer uses course evidence and has at least one valid citation.
- `conversational`: small talk such as greetings, thanks or "who are you". The LLM writes it with the `chat.md` prompt, in a separate call that receives no course evidence. It has no citations.
- `insufficient_evidence`: the question needs knowledge that the course documents do not support.

Obvious social messages skip retrieval. Any other message goes through retrieval first; the conversation call runs only when there is no evidence, or when the first answer is uncited or a refusal. The conversation prompt returns `KNOWLEDGE` for anything that needs facts, and Chat then keeps the refusal. Evaluation runs with `conversation_enabled=False`, so its metrics do not cover this path.

## Follow-up questions

In an existing conversation, one extra LLM call (`rewrite.md`) turns a message such as "giải thích kỹ hơn đi" into a standalone question, using the last three question/answer pairs. Retrieval and the answer prompt use the rewritten question; the stored history keeps the student's own words. Earlier answers reach the rewrite call only and are never evidence, so the answer still needs a citation from the documents retrieved for this turn.

The original message is used unchanged if the rewrite fails, is unusable or takes over 30 seconds. The first question of a conversation, obvious social messages and messages over 1000 characters skip the call, and evaluation passes no history. The rewrite's tokens count toward the operation's usage, except when retrieval or the first answer call then fails: the operation keeps its previous failure state and those tokens are not recorded.

## Unusable LLM responses

If the LLM answers HTTP 200 with an empty message or a malformed body, Chat logs the reason (finish reason, token counts, provider error code; never content) and repeats the call once. A second unusable response returns `LLM_INVALID_RESPONSE`. This retry does not depend on `LLM_MAX_RETRIES`, which covers HTTP and network failures.

### Backup model

Set `LLM_FALLBACK_MODEL`, `LLM_FALLBACK_BASE_URL` and `LLM_FALLBACK_API_KEY` to let live chat switch to a second OpenAI-compatible model. Each call waits `LLM_FALLBACK_AFTER_SECONDS` (default 20) for the main model; if it is slower or returns any provider error, the backup answers the same request. For the next 60 seconds calls go to the backup first, so a stuck main model delays a chat turn only once. If both fail, the user gets the main model's error.

The wait is below Kong's 90-second limit because one turn can make several LLM calls. The `model` in usage records names the model that answered. A turn that used both models has no cost estimate. Evaluation, both the CLI and the management API, never uses the backup.

## Idempotency, usage, and source authority

`Idempotency-Key` is an optional UUIDv4 and is separate from `X-Request-Id`. Legacy callers without the key have no cross-request deduplication guarantee. Configure `CHAT_IDEMPOTENCY_HMAC_KEY_RING` as a JSON object mapping retained key versions to independently generated secrets of at least 32 characters, and set `CHAT_IDEMPOTENCY_CURRENT_KEY_VERSION` to one version in that object. Keep old versions available until their operation records are eligible for deletion under an approved retention policy. Keyed calls fail closed if the ring is absent or malformed.

Chat writes content-free operation and per-attempt usage facts before/after inference. Missing token counts remain unknown, and cost estimates remain null until a pricing policy is approved. Per-attempt usage facts are stored in `inference_usage`; `model_usage` keeps one record per persisted answer for the daily tenant request limit (`CHAT_TENANT_DAILY_REQUEST_LIMIT`). The Tenant quota HTTP adapter is typed, but Tenant quota consumption is not activated until the Tenant reason-code contract and product charge/refund policy are approved. The Document exact-source verification provider is also not implemented, so `CHAT_REQUIRE_FINAL_AUTHORITY` defaults to `false`. When it is set to `true`, public Chat fails closed after inference if no approved verifier is configured and does not persist or release the answer. This can incur model usage without a user-visible answer; the usage record remains for reconciliation.

## Consent-aware feedback review

`FEEDBACK_REVIEW_ENABLED` defaults false. Existing submission optionally accepts
`shareForReview`: true explicitly shares a minimal official-course Q/A snapshot,
false withdraws it, omitted preserves the prior choice. Legacy/personal/mixed
feedback is private. Tenant owner/admin and assigned lecturers can read scoped
list/detail/summary only; authors are pseudonymous. Public review requires the
session and matching X-Tenant-Id; internal summary requires CHAT_REPORTING_TOKEN
plus a live management proof. Configure TENANT_SERVICE_URL and CHAT_SERVICE_TOKEN.
See [privacy, indexes and rollout](../../docs/architecture/backend-operations-v1.md)
and [Chat OpenAPI](../../contracts/openapi/chat.yaml). Frontend opt-in integration
has not been added in this backend-only change.

Review search supports an additional `student` pseudonym filter and full
pagination metadata. q/rating/courseId/from/to filters combine, and date selectors
require explicit timezone. See [search/filter/pagination guide](../../docs/architecture/search-filter-pagination-v1.md).

Admin/lecturer review responses now include typed source display/structured
citations, reason/comment and creation/update/sharing timestamps. Lists and detail
share the same item DTO; summaries avoid retrieving Q/A items. Scope is rechecked
and private/withdrawn/personal/changed-course records stay excluded. Opt-in requires
known official source provenance. See [feedback read contract and privacy guide](../../docs/architecture/feedback-review-v1.md).

Review snapshots v2 use the server-persisted `replyToMessageId` on each assistant
message, scoped to the same owner, tenant and conversation. Timestamps are never
used to infer the related question. Legacy answers without that link still accept
private ratings, but cannot be shared. Old snapshots without version 2 are excluded
from lists, details and summaries until the owner explicitly shares a verifiable
turn again; deploying this change does not backfill guesses or automatically opt in.
Student labels are stable SHA-256 pseudonyms of the complete tenant/owner pair,
so accounts created in the same second differ and the same owner has different
labels across tenants. These labels are pseudonymous, not anonymized identities;
no real name, email or raw owner ID is returned. Previously published labels are
not reused when rebuilding an explicitly shared snapshot.


### Runtime final source authority

`CHAT_REQUIRE_FINAL_AUTHORITY=true` installs the Document HTTP adapter for the app
lifetime. Configure `DOCUMENT_SERVICE_URL`, a dedicated matching
`CHAT_TO_DOCUMENT_SERVICE_TOKEN` in both services (distinct from Chat->Auth/Tenant
and Chat->Retrieval credentials), and `DOCUMENT_FINAL_AUTHORITY_TIMEOUT_SECONDS`
(default5, maximum10). Enabled configuration is validated before database startup.
Deploy Document's embedding/delegation-enabled verifier before enabling Chat.
Existing default is false for coordinated rollout; enabling it fails closed.

After inference and usage recording, Chat checks **every** candidate supplied to
the LLM, including uncited candidates. A fresh issue/use/revoke delegation rechecks
the session rather than reusing the already revoked Retrieval proof. Document gets
only service credential, opaque proof and source identity/hash; browser cookies and
CSRF travel to Auth only. The server verifies tenant/course, document/version,
active publication, chunk/pages/index and SHA256 of exact UTF8 source text.
No cached allow, embedding call or repeat search substitutes for this operation.

The entire issue/check/revoke lifecycle uses the remaining pipeline deadline and
configured verifier budget. Cleanup is owned across cancellation but cannot extend
that budget. A proof whose revoke cannot complete is left to its existing short
Auth expiry; Chat fails closed and returns no answer. Revoked/changed source gives
`FINAL_SOURCE_AUTHORITY_DENIED`403; malformed dependency response, service credential
failure, timeout or cleanup failure gives `FINAL_SOURCE_AUTHORITY_UNAVAILABLE`503.
Caller cancellation propagates. Inference usage remains recorded even when the
answer is suppressed. Verification is point-in-time, not a distributed lock with
final response delivery. This change does not add safe replay of completed
idempotent answers; that existing fail-closed policy remains unchanged.

Contract/examples: `contracts/openapi/document-source-verification.v1.yaml` and
`contracts/examples/document-source-verification.v1.json`. Internal only: no
Gateway/public route or frontend change, no new database indexes/migration.
