# Kế hoạch: Metrics, readiness và hợp đồng quota cho Chat Service (mục 2 của rà soát P04)

- Task ID: `chat-observability-readiness`
- Trạng thái: `APPROVED (bởi user, 2026-12-07; chỉ cook, không commit/push/PR khi chưa được đồng ý)`
- Đầu vào:
  - Rà soát P04 ngày 2026-12-07 (hội thoại), PDF §25 (DoD: logs/metrics, readiness), §26
  - `docs/documents/assignments/04-chat-rag-evaluation-Thanh-Tam.md`
  - `services/chat-service/app/observability/metrics.py`, `app/api/controllers/health_controller.py`, `app/services/chat_service.py`, `app/ai/pipeline.py`
  - `contracts/openapi/chat.yaml`
- Baseline: `origin/main` tại `7792d1e`. Branch: `feat/chat-observability-readiness` (tạo từ baseline).

## Bản ghi quyết định (2026-12-07)

User đã chốt:
1. **Bỏ nhãn `course_id`** khỏi metric. Đã kiểm tra: không code, cấu hình, tài liệu hay PR đang mở nào dùng các metric này, và chúng chưa từng được tăng giá trị. Số liệu theo khóa học vẫn có từ `model_usage` (có `courseId`, `tenantId`).
2. `/metrics` **không công khai nhưng không bắt token** (mặc định đề xuất): không nằm trong OpenAPI, không nằm dưới `/api/v1`, và ghi cảnh báo vào runbook không route nó qua gateway. `kong.yml` hiện chưa có route chat nào.
3. Readiness ping MongoDB **tối đa 2 giây, cache 5 giây**.

Ngoài kế hoạch này: cho variant A/B/C cấu hình được trong pipeline thật. Việc đó bị chặn bởi retrieval-service (`Literal["A"]`, `service.py` từ chối variant khác A) và hợp đồng `retrieval.v1.yaml`, nên chờ Người 3.

## 1. Mục tiêu và bối cảnh

PDF §25 yêu cầu mỗi service có logs/metrics và readiness/rollback. Hiện tại:
- 3 metric Prometheus được định nghĩa nhưng **không nơi nào tăng giá trị** và không có endpoint `/metrics`.
- `/health/ready` chỉ kiểm tra 4 biến cấu hình LLM (`Settings.is_ready()`), **không kiểm tra MongoDB**. Mongo chết thì service vẫn báo `ready` và nhận traffic.
- `chat.yaml` mô tả 429 và `Retry-After` nhưng không có mã `CHAT_QUOTA_EXCEEDED` (mã thêm ở T7).

Mục tiêu: có số liệu vận hành thật, readiness phản ánh đúng khả năng phục vụ, hợp đồng khớp hành vi.

## 2. Phạm vi và những việc không làm

Trong phạm vi: đo và xuất metric của Chat, endpoint `/metrics`, readiness có kiểm tra Mongo, bổ sung mã lỗi quota vào hợp đồng, runbook, test.

Không làm:
- Variant A/B/C trong pipeline thật; sửa F2/F3.
- Dashboard, luật cảnh báo, cấu hình scrape Prometheus (DevOps).
- Thêm route chat vào Kong; token cho `/metrics`.
- Chế độ multiprocess của Prometheus (xem rủi ro).
- Commit, push, PR khi chưa được đồng ý rõ ràng.

## 3. Hiện trạng đã xác minh

- `app/observability/metrics.py`: `chat_requests_total{status,course_id}`, `chat_latency_seconds{step}`, `chat_refusals_total{reason}`. Mỗi tên chỉ được tham chiếu một lần (chính dòng định nghĩa). `prometheus-client` đã có trong `pyproject.toml`.
- Không có `/metrics`, `generate_latest` hay `make_asgi_app` trong `app/`.
- `health_controller.ready()` chỉ gọi `settings.is_ready()` và có docstring "kiểm tra cấu hình tại chỗ mà không gọi upstream".
- `app/integrations/database/session.py` có `get_client()` và `initialize_database()` (ping lúc khởi động), nhưng readiness không dùng.
- `tests/unit/test_health.py::test_readiness` kiểm tra **body đúng bằng** `{"status": "ready"}` với fixture không có Mongo. `test_generate.py::test_route_table_cleanliness` yêu cầu `/health/live`, `/health/ready` ở root và cấm bản sao dưới `/api/v1`.
- `ChatResponse.pipeline` là `dict` công khai và chính là `PipelineResult.metadata`. Thêm khóa vào metadata sẽ đổi phản hồi công khai, nên **không** đưa số đo latency vào metadata.
- Nơi đo: `ChatService.answer_question` (quota ở `_enforce_tenant_quota`, gọi pipeline, khối `except Exception` quanh persistence), `AIPipeline.run` (retrieval qua `run_with_delegation`, LLM qua `llm_provider.generate`).
- `kong.yml` không có từ "chat" hay "metrics": hiện chưa có route chat công khai.
- Lỗi hash contract (`test_actor_delegation_contract`) là lỗi có sẵn của người khác.

Giả định (chưa xác minh): DevOps chưa cấu hình giám sát nào ngoài repo đọc các metric này (rủi ro rất thấp vì chúng chưa từng có giá trị).

## 4. Thiết kế đề xuất

### Metric (nhãn có tập giá trị nhỏ, cố định)

| Metric | Nhãn | Giá trị cho phép |
| --- | --- | --- |
| `chat_requests_total` | `status` | `answered`, `insufficient_evidence`, `client_error`, `quota_exceeded`, `technical_error` |
| `chat_latency_seconds` (histogram) | `step` | `retrieval`, `llm`, `total` |
| `chat_refusals_total` | `reason` | `empty_query`, `insufficient_evidence`, `semantic_refusal`, `other` |
| `chat_technical_errors_total` (mới) | `code` | các mã lỗi đã biết của retrieval/LLM/delegation, ngoài danh sách là `OTHER` |
| `chat_llm_tokens_total` (mới) | `kind` | `prompt`, `completion` |

- Nhãn `course_id` bị bỏ. **Không** có nhãn tenant, user, conversation, câu hỏi hay request id.
- Mọi giá trị nhãn đi qua một hàm lọc theo danh sách cho phép (`record_*`), giá trị lạ về `other`/`OTHER`, để không thể gây tăng series không giới hạn.
- Phân loại: `AppBaseException` có `status_code < 500` (trừ quota) là `client_error`; quota là `quota_exceeded`; còn lại (lỗi retrieval/LLM/delegation, ngoại lệ không lường trước) là `technical_error`.
- Kết quả `answered`/`insufficient_evidence` chỉ được tính **sau khi commit thành công**; ngoại lệ trong lúc lưu tính là `technical_error`.

### `/metrics`
`GET /metrics` ở root, dùng `prometheus_client.generate_latest`, `include_in_schema=False`. Không nằm dưới `/api/v1`. Runbook ghi: không route qua gateway công khai.

### Readiness
- 200: body **giữ nguyên** `{"status": "ready"}`.
- 503: `{"status": "not_ready", "checks": {"config": "ok|fail", "mongodb": "ok|fail|skipped"}}`, không chứa URI, lỗi gốc hay secret.
- Kiểm tra Mongo là một FastAPI dependency có thể ghi đè trong test: `ping` với timeout 2 giây, kết quả cache 5 giây.
- Cấu hình: `READINESS_CHECK_MONGODB=true` (công tắc tắt khẩn cấp), `READINESS_MONGO_TIMEOUT_SECONDS=2.0`, `READINESS_CACHE_SECONDS=5.0` (đều có ràng buộc giá trị).
- `/health/live` **không đổi**. Không gọi Tenant, Auth, Retrieval trong readiness.

### Hợp đồng
`chat.yaml`: thêm `CHAT_QUOTA_EXCEEDED` vào mô tả phản hồi 429 (kèm ví dụ) và thêm test contract.

## 5. File và thành phần bị ảnh hưởng

| Đường dẫn | Thay đổi | Task |
| --- | --- | --- |
| `services/chat-service/app/observability/metrics.py` | Định nghĩa lại metric, bỏ `course_id`, thêm hàm `record_*` có danh sách cho phép | M1 |
| `services/chat-service/app/services/chat_service.py` | Ghi kết quả, latency tổng, lỗi, quota, token | M2 |
| `services/chat-service/app/ai/pipeline.py` | Đo latency retrieval và LLM (không đổi `metadata`) | M2 |
| `services/chat-service/app/api/controllers/metrics_controller.py` (mới), `app/api/router.py` | `/metrics` | M3 |
| `services/chat-service/app/api/controllers/health_controller.py`, `app/integrations/database/session.py`, `app/core/config.py`, `.env.example` | Readiness có ping Mongo, cache, cấu hình | M4 |
| `contracts/openapi/chat.yaml`, `tests/contract/` | Mã lỗi quota | M5 |
| `docs/runbooks/chat-service.md`, `docs/handoffs/chat-observability-readiness.md` | Tài liệu | M6 |
| `services/chat-service/tests/unit/test_health.py`, các test mới | Cập nhật và thêm test | M1–M5 |

## 6. Các task thực hiện theo thứ tự

| ID | Công việc | Kiểm tra bằng | Kết quả mong đợi | Phụ thuộc |
| --- | --- | --- | --- | --- |
| M0 | Tạo branch từ `origin/main`; bật Mongo `rs0`; chạy baseline | `cd services/chat-service; uv run --extra dev python -m pytest -q` (có `MONGODB_TEST_URI`) | Ghi lại baseline; lỗi hash contract được ghi nhận, không che giấu | duyệt plan |
| M1 | Định nghĩa lại metric + hàm `record_*` lọc theo danh sách | `tests/unit/test_metrics.py` | Giá trị lạ về `other`; không có nhãn ngoài danh sách; không có `course_id` | M0 |
| M2 | Đo trong `ChatService` và pipeline | pytest (đọc `REGISTRY.get_sample_value` theo hiệu số trước/sau) | Mỗi kết quả tăng đúng một lần; quota tăng `quota_exceeded` và không gọi pipeline; lỗi ghi đúng `code`; token đúng; `metadata` không đổi | M1 |
| M3 | Endpoint `/metrics` | pytest ASGI | 200 dạng text exposition, có các tên metric; không có trong OpenAPI; không dưới `/api/v1` | M1 |
| M4 | Readiness có ping Mongo + cache + công tắc | pytest với Mongo thật và giả lập lỗi | Sống: 200 body cũ. Ping lỗi hoặc quá 2 giây: 503 có `checks`, không lộ secret. Trong cửa sổ cache không ping lại. `/health/live` không đổi. Công tắc tắt thì bỏ qua Mongo. | M0 |
| M5 | `chat.yaml` thêm `CHAT_QUOTA_EXCEEDED` + test contract | `tests/contract` | Hợp đồng và hành vi khớp | M0 |
| M6 | Runbook (danh sách metric, gợi ý cảnh báo, cảnh báo gateway, ngữ nghĩa readiness), `.env.example`, handoff | review | Đủ thông tin để DevOps nối giám sát | M1–M5 |
| M7 | Chạy toàn bộ bộ test với Mongo thật, `ruff`, kiểm tra checkout mới | `pytest`, `ruff check app scripts` | Không hồi quy; chỉ còn lỗi hash contract có sẵn | M1–M6 |

Song song: M1, M4 và M5 độc lập. M2 và M3 cần M1.

## 7. Phụ thuộc và điều kiện tiên quyết

- Docker bật (Mongo `rs0` cho test readiness thật).
- Không cần người khác để hoàn thành kế hoạch này.
- Chính sách branch: branch mới từ `origin/main`; không commit, push, PR khi chưa được đồng ý rõ ràng.

## 8. Chiến lược kiểm thử và xác minh

| Tiêu chí nghiệm thu | Kiểm tra | Mức |
| --- | --- | --- |
| AC1 | `test_metrics.py`: danh sách nhãn, không `course_id`, giá trị lạ về `other` | unit |
| AC2 | test kết quả: answered, insufficient_evidence, client_error, quota_exceeded, technical_error | unit/integration |
| AC3 | test latency theo bước và token | unit |
| AC4 | test `/metrics` và quét nhãn tìm tenant/user/câu hỏi | integration |
| AC5 | test readiness: Mongo sống, ping lỗi, timeout, cache, công tắc, body 200 cũ, không lộ secret | integration |
| AC6 | test `/health/live` không đổi và không phụ thuộc Mongo | unit |
| AC7 | test contract 429 | contract |
| AC8 | bộ test đầy đủ và `ruff` | integration |

## 9. Rủi ro và cách giảm thiểu

- **Tăng series không giới hạn:** nhãn chỉ lấy từ danh sách cho phép; test quét nhãn.
- **Lộ `/metrics`:** không vào OpenAPI, không dưới `/api/v1`, ghi cảnh báo vào runbook; Kong hiện chưa có route chat. Nếu sau này cần bảo vệ mạnh hơn, thêm token (ngoài kế hoạch).
- **Readiness làm service rút khỏi vòng phục vụ khi Mongo chớp tắt (bầu chọn primary):** chỉ ảnh hưởng readiness, không ảnh hưởng liveness; có cache; có công tắc `READINESS_CHECK_MONGODB`.
- **Ping dồn dập:** cache 5 giây.
- **Nhiều worker uvicorn:** metric mặc định nằm theo từng tiến trình; muốn gộp phải bật chế độ multiprocess. Ghi vào runbook, không làm trong kế hoạch này.
- **Registry toàn cục trong test:** dùng hiệu số trước/sau thay vì giá trị tuyệt đối.
- **Đổi hành vi test cũ:** `test_readiness` và `test_route_table_cleanliness` được giữ ý nghĩa; chỉ ghi đè dependency Mongo trong test.

## 10. Tiêu chí nghiệm thu

- [ ] AC1: Metric Chat không còn nhãn `course_id` và mọi nhãn có tập giá trị cố định.
- [ ] AC2: Mỗi kết quả (answered, insufficient_evidence, client_error, quota_exceeded, technical_error) tăng đúng một lần.
- [ ] AC3: Latency theo bước (retrieval, llm, total) và số token được ghi.
- [ ] AC4: `/metrics` phục vụ text exposition, không nằm trong OpenAPI, không dưới `/api/v1`, và không chứa định danh tenant/user/nội dung.
- [ ] AC5: `/health/ready` trả 503 khi Mongo không ping được trong 2 giây; body 200 không đổi; 503 không lộ secret; có cache 5 giây.
- [ ] AC6: `/health/live` không đổi.
- [ ] AC7: `chat.yaml` có `CHAT_QUOTA_EXCEEDED` và test contract xác nhận.
- [ ] AC8: Bộ test chat-service và `ruff` đạt, ngoại trừ lỗi hash contract có sẵn.

## 11. Khôi phục khi cần quay lại

Thay đổi chỉ thêm mới (metric, endpoint, trường cấu hình). Quay lại bằng cách revert PR. Khi cần khẩn cấp mà chưa revert: đặt `READINESS_CHECK_MONGODB=false` để readiness trở về hành vi cũ.

## 12. Danh sách hoàn tất

- [ ] Mọi task xong hoặc được hoãn có chủ đích kèm đồng ý
- [ ] Tiêu chí nghiệm thu được `$test` xác minh kèm bằng chứng
- [ ] Quyết định `$review` được ghi lại
- [ ] Tài liệu, ví dụ cấu hình được cập nhật
- [ ] Handoff được cập nhật
