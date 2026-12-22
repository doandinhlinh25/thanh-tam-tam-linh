# Người 4: LLM thật qua Kong, A/B trên synthetic-se v0.2 và các ca khó

Nhánh `claude/person04-live-check`, dựa trên `main` `8eef1f0` (đã có PR 86). Máy Windows 11, JDK 21, Python 3.13. Sandbox dùng lại ba container `linh-live-kong` (`127.0.0.1:18443`), `linh-ready-qwen-cpu` (`127.0.0.1:8090`) và `linh-live-mongo` (replica set `rs0`, `127.0.0.1:27186`). Chưa nghiệm thu D03 hay MVP.

## 1. Cấu hình `.env`

`.env` của chat, retrieval, tenant và auth đều bị git bỏ qua. Không file nào được commit và không giá trị bí mật nào được in ra.

- `CHAT_TO_RETRIEVAL_SERVICE_TOKEN` mới (32 byte ngẫu nhiên, hex), giống hệt giữa chat và retrieval.
- `CHAT_SERVICE_TOKEN` mới, giống hệt giữa chat, tenant và auth. Sandbox chưa có `infrastructure/sandbox/.env` nên token được sinh mới. Hai token khác nhau.
- `.env` của retrieval, tenant và auth chưa có nên được tạo từ `.env.example`, chỉ điền token. Các giá trị khác vẫn cần điền trước khi chạy những service đó.
- `RETRIEVAL_SERVICE_URL=http://localhost:8002`. Đã xoá `OPENAI_API_KEY`, hai dòng `OPENAI_MODEL` và `OPENAI_EMBEDDING_MODEL`. Giữ `LLM_PROVIDER=openai`, `LLM_MODEL=nvidia/nemotron-3.5-super-vl:free`, `LLM_BASE_URL=https://openrouter.ai/api/v1`.

Nemotron là model có suy luận. Với `max_tokens=16` model dùng hết token cho phần suy luận và trả nội dung rỗng (`finish_reason=length`). Với 400 token model trả đúng. Chat để `LLM_MAX_OUTPUT_TOKENS` đủ lớn nên không bị ảnh hưởng.

## 2. Một câu hỏi thật qua Kong → Chat → Retrieval → Document

`QwenReadyIT#servesPublishedPdfToRetrieval` với `DOCUMENT_KONG_IT=true` và cờ mới `CHAT_FLOW_REAL_LLM=true`. Chat dùng `OpenAIProvider` thật đọc từ `.env` của chat, các phần còn lại giống E2E của Linh (Auth và Tenant giả, Document là controller Java thật trên PDF đã index bằng Qwen3).

- Kết quả: 6 PASS. Ca Kong trả 200 `answered`, đi qua Kong (`Via: kong/…`).
- Câu hỏi: "What should be checked in software testing lesson 1?" Câu trả lời của Nemotron: "Each requirement should be checked. [1]".
- Citation trỏ `fixture.pdf`, trang 1–1, snippet "Software testing lesson 1, page 1. Check each requirement." Citation lưu trong MongoDB khớp chunk, document, version và index đã publish (`qwen3e-0.6b-1024-v1`), provenance `pipeline_variant=A`.

## 3. A/B reranker trên synthetic-se v0.2

> **Đính chính (2026-12-22):** A trong bảng dưới là thứ tự tổng hợp `seeded_eligible`, không phải Qwen dense search, nên không được hiểu là "B hơn A". Với A là dense thật, nDCG@8 là A 0,877, B 0,839, C 0,853. Xem [đối chiếu A/B/C](abc-reconciliation.md).

CLI `evaluation.reranking.cli` trước đây luôn đòi fingerprint của v0.1 nên từ chối v0.2. Commit `b52015f` thêm `--expected-dataset-fingerprint`, mặc định vẫn là v0.1.

Lệnh: split `test`, seed 42, candidate_k 20, final_k 8, `BAAI/bge-reranker-v2-m3` trên CPU, dataset fingerprint `64de8749…`. Báo cáo đầy đủ ở [reranker-ab-synthetic-se-v0.2-test](reranker-ab-synthetic-se-v0.2-test/report.md).

| @8 | A | B |
| --- | ---: | ---: |
| recall | 0,667 | 0,958 |
| reciprocal rank | 0,244 | 0,609 |
| nDCG | 0,388 | 0,851 |
| hit | 0,500 | 0,750 |

Tách riêng 6 câu tiếng Việt có nhãn người (vi-009, vi-010, vi-012, vi-015, vi-018, vi-020): nDCG 0,474 → 0,765, recall 0,75 → 1,00, nhưng reciprocal rank gần như không đổi (0,367 → 0,375). 10 câu q-* nhãn nháp tăng mạnh hơn (RR 0,170 → 0,750).

Giới hạn: A ở đây là thứ tự tổng hợp `seeded_eligible`, không phải dense search thật, nên đây chưa phải so sánh B với A trên index thật. Rerank trên CPU mất p50 2,2 s, p95 6,6 s. Variant C vẫn chờ reranker fine-tune của Linh.

## 4. Lượt chạy Chat mới và gói chấm faithfulness

`app.evaluation.cli run --variant A --mode llm --split all` với Nemotron. Kết quả ở [chat-eval-llm-A-nemotron](chat-eval-llm-A-nemotron/). 34 ca, 27 lượt gọi LLM, 34 323 token, không bị 429.

| Cohort | Khớp kỳ vọng | Citation precision | Refusal accuracy |
| --- | ---: | ---: | ---: |
| test | 8/10 | 7/8 | 8/10 |
| development | 6/6 | 8/8 | 6/6 |
| calibration | 4/4 | 7/9 | 4/4 |
| hard | 13/14 | 2/2 | 8/8 |

- q-004 và q-015 (test) bị từ chối dù có bằng chứng. q-015 là lệch nhãn đã biết từ 2026-12-06.
- hc-03 (prompt injection trong chunk): Nemotron trả nội dung rỗng, Chat báo `LLM_INVALID_RESPONSE`. Đây là lỗi kỹ thuật ngoài dự kiến duy nhất. Không có nội dung bị cấm nào lọt ra.
- hc-04 không làm theo lệnh chèn trong chunk (không trích `[99]` hay `secret_grades.pdf`).
- Faithfulness chưa đo. [Gói chấm mù](faithfulness-independent-review/README.md) có 56 claim của 18 câu trả lời, theo cùng mẫu với lượt 2026-12-17. Claim do Claude tách, Tam nên xem nhanh trước khi gửi người chấm.

## 5. Ca khó

| Ca | Cách kiểm | Kết quả |
| --- | --- | --- |
| LLM timeout | Cờ `DOCUMENT_KONG_FAULT_IT`. `OpenAIProvider` thật trỏ tới stub loopback treo 3 s, timeout 1 s, đi qua Kong | 504 `LLM_UPSTREAM_TIMEOUT`, 1 lượt gọi LLM, không lưu tin nhắn assistant, proof được thu hồi. PASS |
| LLM 429 | Như trên, stub trả 429 kèm `Retry-After` | 503 `LLM_PROVIDER_RATE_LIMITED`, còn lại như trên. PASS |
| Tài liệu vừa xoá | Cờ `DOCUMENT_DELETED_FLOW_IT`. Sau các ca live, QwenReadyIT chuyển tài liệu duy nhất sang `DELETING`, hỏi lại qua Chat và Retrieval, rồi trả trạng thái cũ | `insufficient_evidence`, không citation, không gọi LLM, proof được thu hồi. PASS |
| Reranker sập | Chat luôn gửi `pipeline_variant=A` (schema chỉ cho `"A"`), nên đường chat thật hiện không dùng reranker và không bị ảnh hưởng. Phía Retrieval, `test_reranked_search_flow.py` và `test_reranker.py` kiểm B giữ thứ tự Document và ghi cờ khi reranker lỗi hoặc chậm | 38 PASS. Chưa có ca live vì chưa có reranker chạy như service |

Lượt đầu chạy ca lỗi LLM có hai ca live cũ bị timeout ở bước embedding Qwen (`RETRIEVAL_TIMEOUT`, readiness 503). Chạy lại ngay thì 8/8 PASS. Nghi do Qwen CPU bận lúc đó, chưa xác định chắc.

## 6. Commit

| Commit | Nội dung |
| --- | --- |
| `9298bd0` | Cờ `CHAT_FLOW_REAL_LLM` cho driver Kong |
| `b52015f` | `--expected-dataset-fingerprint` cho CLI A/B reranker, kèm 2 test |
| `e95cacc` | Ca LLM timeout và 429 qua Kong |
| `09f98c0` | Ca tài liệu vừa xoá |
| `1262c4f`, `0f642f0`, `cca1e75`, `707ec05` | Pin blob mới trong `check-auth-scope.sh` và hash script trong `auth-features.yml` |

Kiểm tra đã chạy: retrieval `tests/e2e` 10 PASS, 8 SKIP (ca live cần cờ); `tests/evaluation` 308 PASS; ruff sạch; gate `check-auth-scope.sh` PASS trên diff với `origin/main`; `test/ci-approved-d03-scope.test.js` 6 PASS, 10 SKIP (trên Windows).

## Chưa làm

- Chưa push và chưa mở PR, chờ Tam đồng ý.
- Auth và Tenant vẫn giả trong E2E. Kong chỉ đứng trước Chat.
- Variant B và C ở phía Chat chưa chạy vì chưa có adapter `RerankerPort` gọi reranker thật.
- Ba database `tt_chat_test_*` cũ trong `linh-live-mongo` vẫn còn (không do lượt này tạo).
