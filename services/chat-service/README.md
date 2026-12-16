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

## Idempotency, usage, and source authority

`Idempotency-Key` is an optional UUIDv4 and is separate from `X-Request-Id`. Legacy callers without the key have no cross-request deduplication guarantee. Configure `CHAT_IDEMPOTENCY_HMAC_KEY_RING` as a JSON object mapping retained key versions to independently generated secrets of at least 32 characters, and set `CHAT_IDEMPOTENCY_CURRENT_KEY_VERSION` to one version in that object. Keep old versions available until their operation records are eligible for deletion under an approved retention policy. Keyed calls fail closed if the ring is absent or malformed.

Chat writes content-free operation and per-attempt usage facts before/after inference. Missing token counts remain unknown, and cost estimates remain null until a pricing policy is approved. The Tenant quota HTTP adapter is typed, but quota consumption is not activated until the Tenant reason-code contract and product charge/refund policy are approved. The Document exact-source verification provider is also not implemented; public Chat therefore fails closed after inference when no approved verifier is configured and does not persist or release the answer. This can incur model usage without a user-visible answer; the usage record remains for reconciliation.
