# Kế hoạch: Evaluation runner và báo cáo A/B/C cho Chat (T4)

- Task ID: `chat-eval-abc`
- Trạng thái: `APPROVED (bởi user, 2026-12-06; chấp nhận toàn bộ đề xuất D1-D7; chỉ cook, không commit/push/PR)`
- Đầu vào:
  - `docs/documents/assignments/04-chat-rag-evaluation-Thanh-Tam.md`
  - Sổ tay `docs/documents/AI01_Handbook_RAG_SaaS_Microservices_Custom_Auth_v2 (1).md` mục 7.7, 7.8, 8, 9.4
  - `docs/architecture/chat-contract-decisions.md`
  - `contracts/openapi/retrieval-evidence.yaml`, `contracts/openapi/retrieval.v1.yaml`
  - `services/retrieval-service/evaluation/` (dataset, metrics và thiết kế runner)
  - `docs/plans/2026-12-04/chat-p04-closure.md` (plan này là task T4 đã hoãn của plan đó)
- Baseline: `origin/integrate/system-final` tại `3bdb2e2` (đã gồm PR #24). Branch làm việc: `feat/chat-eval-abc` (tạo từ baseline, chưa commit).

## Bản ghi quyết định (2026-12-06)

User xác nhận bắt đầu cook và chấp nhận toàn bộ đề xuất D1-D7 bên dưới. Giá trị cụ thể cho D4:

- Provider: Google AI Studio, tầng miễn phí, qua endpoint tương thích OpenAI. LLM_PROVIDER=openai, LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/, model ghim gemini-2.5-flash (đã thử gọi thật qua adapter của chat-service và được xác nhận chạy được).
- Không có chi phí tiền tệ. Thay bằng hạn mức cứng của lượt chạy: max_requests (mặc định 120) và max_total_tokens (mặc định 200000). Chạm một trong hai thì runner dừng, ghi trạng thái borted_budget vào manifest và vẫn công bố kết quả đã có.
- Tầng miễn phí giới hạn RPM/RPD/TPM. Thêm vào T4/T5: giới hạn tốc độ phía client equests_per_minute (mặc định 8), 429 được ghi là lỗi kỹ thuật ate_limited (không bao giờ tính là insufficient_evidence), và có thể chạy lại phần còn thiếu mà không phát lại các ca đã xong (--resume).
- LLM_MAX_RETRIES=0 giữ nguyên để không đốt hạn mức; runner tự xử lý 429 bằng một lần chờ-thử-lại có giới hạn, ghi rõ vào báo cáo.
- Dữ liệu chỉ là dữ liệu tổng hợp, vì tầng miễn phí của Google có thể dùng nội dung gửi lên để cải thiện sản phẩm (điều khoản chưa được xác minh trong phiên này).
- Key nằm trong services/chat-service/.env (git bỏ qua). Runner chỉ đọc key lúc chạy và không bao giờ in hay ghi key vào artifact.
- Hạn chế chuẩn bị: Docker daemon đang tắt tại thời điểm bắt đầu. T2-T10 chạy offline nên không cần Docker; bộ test tích hợp Mongo chỉ chạy lại khi Docker bật.
## 1. Mục tiêu và bối cảnh

Đề bài của Người 4 yêu cầu có evaluation runner và báo cáo A/B/C. Báo cáo dùng chung một test set cho cả ba variant, nêu rõ cấu hình và giới hạn, gồm citation precision, faithfulness, refusal accuracy, latency và phân tích lỗi end-to-end. Báo cáo cũng tham chiếu Recall, MRR, nDCG do Người 3 cung cấp.

- A là dense retrieval thuần.
- B là dense retrieval cộng reranker gốc (baseline).
- C là dense retrieval cộng reranker đã fine-tune.
- Mọi thứ khác giữ cố định: corpus, chunking, embedding, top-K, phiên bản LLM, prompt, temperature, max output và test set.

Hiện tại Chat chưa có gì trong số này: package evaluation chỉ là khung rỗng (xem mục 3).

## 2. Phạm vi và những việc không làm

Trong phạm vi:
- Dataset đánh giá cho Chat, gồm câu hỏi có và không có bằng chứng.
- Runner offline có kết quả cố định, chạy trên `AIPipeline` thật.
- Chế độ tùy chọn dùng LLM thật trên cùng bằng chứng có kiểm soát.
- Metrics, báo cáo, rubric, hướng dẫn gán nhãn và CLI.
- Một lần chạy Variant A.
- Khung để thêm B và C sau mà không phải sửa runner.

Không làm:
- Xây dựng hoặc fine-tune reranker (việc của Người 3).
- Cài `/reranker/rank` trong retrieval-service, hoặc gọi một endpoint chưa tồn tại.
- Chạy live end-to-end qua Auth, Tenant, Retrieval và Document (việc của DevOps/QA).
- Tuyên bố C tốt hơn B, hoặc trình bày kết quả kiểm tra cơ chế trên dữ liệu tổng hợp như một benchmark chất lượng.
- Hiệu chỉnh ngưỡng evidence gate (xem D7 và T11).
- Commit, push hoặc tạo PR khi chưa được bạn đồng ý rõ ràng.

## 3. Hiện trạng đã xác minh

Đã kiểm tra trong repository:

- **Evaluation của Chat chỉ là khung rỗng.**
  - `app/evaluation/runner.py` ném `NotImplementedError`.
  - Ba metric trong `app/evaluation/metrics/` (`faithfulness`, `citation_accuracy`, `answer_relevance`) đều ném `NotImplementedError`.
  - `cli.py` chỉ parse tham số, chưa chạy gì.
  - Hai reporter (`json_reporter.py`, `csv_reporter.py`) dùng được.
  - `datasets/dev.jsonl` và `datasets/test.jsonl` có 2 và 1 dòng, không có corpus hay bằng chứng đi kèm.
- **Retrieval chỉ hỗ trợ Variant A.**
  - `pipeline_variant` là `Literal["A"]` trong `services/retrieval-service/app/api/schemas/retrieval.py`.
  - `contracts/openapi/retrieval.v1.yaml` và `docs/architecture/adr/0001-standalone-retrieval-service.md` ghi rõ MVP loại trừ rerank và hybrid retrieval.
  - `contracts/openapi/retrieval-evidence.yaml` mô tả `/reranker/rank` (`variant: base | finetuned`) chỉ ở mức đề xuất.
  - Không có cài đặt reranker nào trong `services/`.
- **Pipeline của Chat.**
  - `app/ai/pipeline.py` gửi `pipeline_variant="A"` và đặt `reranker_version: None`.
  - Pipeline đã ghi `variant`, `retriever_version`, `index_version`, `embedding_model_version`, `latency_ms`, `llm_model`, `prompt_version` và số token vào `metadata`.
  - Evidence gate, answer parser, citation validator và answer validator đều có và đã có unit test.
  - Lỗi kỹ thuật (retrieval, LLM) ném exception có kiểu riêng, không bị chuyển thành `insufficient_evidence`.
- **Tài sản offline có thể tái sử dụng trong retrieval-service.**
  - `services/retrieval-service/evaluation/datasets/synthetic-se-v0.1`: 20 câu hỏi, 45 chunk, 13 tài liệu, 78 qrels, 29 ca kiểm tra phân quyền, các split cố định (calibration, development, test).
  - Chỉ 2 trong 20 câu hỏi là không thể trả lời.
  - `human_review_status` là `pending`, nghĩa là nhãn mới là bản nháp và dữ liệu là dữ liệu tổng hợp.
  - Retrieval-service có sẵn engine metric offline và runner (RET-EVAL-03), và tài liệu của nó ghi rõ metric đó là "kiểm tra cơ chế, không phải benchmark".
- **Mẫu test sẵn có.** `tests/unit/test_chat_service.py` đã chạy `AIPipeline` với bản giả của auth và retrieval.
- **Evidence gate.** `app/ai/evidence_gate.py` ghi chú rằng điểm retrieval chuẩn chưa có thang đo hay chiều đã được duyệt.

Giả định (chưa xác minh):
- A1: Định nghĩa metric trong sổ tay (mục 7.8) là chuẩn nghiệm thu.
- A2: Người 3 sẽ giao reranker như mô tả trong `retrieval-evidence.yaml`, hoặc một phương án thay thế đã thống nhất.
- A3: Người gán nhãn faithfulness không phải là tác giả (sổ tay mục 9.5: tránh việc một người vừa huấn luyện vừa tự chấm).

## 4. Thiết kế đề xuất

Ưu tiên offline, với các cổng (port) rõ ràng. Runner dùng lại code pipeline production và chỉ thay các biên I/O.

```mermaid
flowchart LR
    DS[Dataset: câu hỏi, corpus, qrels, ca khó] --> R[Runner]
    R --> RS["RetrievalSource (tổng hợp, theo variant)"]
    RS --> P[AIPipeline thật: gate, parser, citation và answer validator]
    P --> L["Cổng LLM: giả có kịch bản (offline) hoặc provider thật (chế độ llm)"]
    P --> O[Quan sát: trạng thái, citation, latency, loại lỗi]
    O --> M[Metrics]
    M --> REP[Báo cáo: metrics.csv/json, error_analysis.md, manifest]
```

Các chế độ:
- `offline` (mặc định, an toàn cho CI): LLM giả có kịch bản, không cần mạng. Chế độ này kiểm tra cơ chế của pipeline: gate, parse, kiểm tra citation, từ chối, phân loại lỗi và phép tính metric. Nó **không đo chất lượng câu trả lời**, vì LLM giả không phải là một mô hình thật.
- `llm` (tùy chọn): provider thật qua adapter `app/ai/llm` có sẵn, chạy trên cùng bằng chứng tổng hợp. Chế độ này đo faithfulness, citation precision và hành vi từ chối với một mô hình thật trong khi retrieval vẫn được kiểm soát. Cần API key và hạn mức chi phí (D4).

Các variant:
- A chạy được ngay. Thứ tự retrieval là thứ tự ngẫu nhiên có seed cố định trên corpus hợp lệ, giống nguồn tổng hợp của chính retrieval-service.
- B và C được mô hình hóa bằng `VariantConfig(reranker=…)` và `RerankerPort`. Khi chưa cấu hình reranker, runner ghi `not_run` kèm lý do `reranker unavailable`. Runner không bao giờ lấy kết quả A thay cho B hoặc C, và không bao giờ gán nhãn A thành B hoặc C.
- Khi Người 3 giao reranker, chỉ cần thêm một adapter.

Metrics (sổ tay mục 7.8):

| Metric | Định nghĩa trong plan này |
| --- | --- |
| Citation precision | Số citation hợp lệ mà bằng chứng được xác định là có hỗ trợ (qrels có mức ≥ ngưỡng của dataset) chia cho số citation được hiển thị. Đồng thời đếm citation giả mạo (id không thuộc snapshot bằng chứng), con số này phải bằng 0. |
| Refusal accuracy | Tỷ lệ quyết định trả lời hay từ chối đúng trên toàn bộ câu hỏi, kèm tỷ lệ từ chối nhầm (false refusal) và trả lời nhầm (false answer) báo cáo riêng. |
| Faithfulness | Tỷ lệ mệnh đề trong câu trả lời được bằng chứng hỗ trợ, lấy từ nhãn chấm tay theo rubric. LLM judge là tùy chọn và tắt mặc định. Nếu chưa có nhãn, báo cáo ghi "chưa đo". |
| Tỷ lệ lỗi kỹ thuật | Lỗi retrieval, LLM và timeout, báo cáo tách riêng khỏi từ chối và không bao giờ tính là `insufficient_evidence`. |
| Latency | p50 và p95 theo từng bước và toàn bộ end-to-end. Latency ở chế độ offline được ghi rõ là không đại diện cho thực tế. |
| Recall, MRR, nDCG | Không tự tính lại. Báo cáo dẫn link hoặc nhập artifact đánh giá retrieval của Người 3 khi có. |

Quy tắc báo cáo: cùng dataset và cùng cấu hình cho mọi variant, có dataset fingerprint, git SHA, cấu hình, phiên bản thư viện, các giới hạn, và trạng thái rõ ràng của từng variant A, B, C. Kết quả chỉ được ghi ra một đường dẫn tuyệt đối bên ngoài và chưa tồn tại (cùng quy tắc an toàn với runner của retrieval). Báo cáo không chứa secret hay credential.

## 5. File và thành phần bị ảnh hưởng

| Đường dẫn | Thay đổi | Task |
| --- | --- | --- |
| `services/chat-service/app/evaluation/datasets/synthetic-chat-v0.1/` (mới) | Dataset: câu hỏi, corpus, qrels và nhãn Chat, ca khó, split, manifest có hash và nguồn gốc | T2, T3 |
| `services/chat-service/app/evaluation/dataset_loader.py` | Loader và validator nghiêm ngặt (schema, hash, rò rỉ giữa các split) | T2 |
| `services/chat-service/app/evaluation/config.py` (mới) | `EvalRunConfig`, `VariantConfig` | T4 |
| `services/chat-service/app/evaluation/ports.py` (mới) | `RetrievalSource`, `RerankerPort`, cổng LLM, nguồn tổng hợp, LLM giả có kịch bản | T4 |
| `services/chat-service/app/evaluation/runner.py` | Runner trên `AIPipeline` thật | T5 |
| `services/chat-service/app/evaluation/metrics/*.py` | Cài citation precision, gộp faithfulness, refusal accuracy, tổng hợp latency, tỷ lệ lỗi kỹ thuật | T6 |
| `services/chat-service/app/evaluation/reporters/*.py`, `report.py` (mới) | Ghi kết quả an toàn, `metrics.csv`, `error_analysis.md`, manifest | T7 |
| `services/chat-service/app/evaluation/cli.py` | Lệnh con `run` | T8 |
| `services/chat-service/app/evaluation/docs/` (mới) | `dataset_card.md`, `labeling_guideline.md`, `rubric.md`, README | T9 |
| `services/chat-service/tests/evaluation/` (mới) | Unit test, golden test và test ca khó | T2–T8, T10 |
| `docs/reports/<ngày>/` (mới) | Báo cáo Variant A | T12 |
| `docs/handoffs/chat-eval-abc.md`, `docs/runbooks/chat-service.md` | Handoff và mục runbook | T13 |

## 6. Các task thực hiện theo thứ tự

| ID | Công việc | File | Kiểm tra bằng | Kết quả mong đợi | Phụ thuộc |
| --- | --- | --- | --- | --- | --- |
| T1 | Chuẩn bị: tạo branch mới từ `origin/integrate/system-final`; chạy test và lint baseline | không | `cd services/chat-service; uv run --extra dev python -m pytest -q`; `ruff check app scripts` | Ghi lại baseline. Test hash contract lỗi CRLF đã biết được ghi chú, không che giấu. | D6 |
| T2 | Loader và validator dataset: JSONL nghiêm ngặt, tên file cố định, SHA-256 từng file, fingerprint, một nhóm câu hỏi không được nằm ở hai split | `dataset_loader.py`, `tests/evaluation/test_dataset.py` | pytest | Dataset hợp lệ qua được. File bị sửa, id trùng, hoặc nhóm câu hỏi nằm ở hai split bị từ chối kèm lỗi cụ thể. | T1 |
| T3 | Xây dataset `synthetic-chat-v0.1`. Chỉ copy các file cần thiết từ dataset tổng hợp của retrieval-service, kèm nguồn gốc và fingerprint (không import code). Thêm nhãn Chat cho từng câu hỏi: kết quả mong đợi (`answered` hoặc `insufficient_evidence`), id bằng chứng bắt buộc, và các ý chính. Thêm ít nhất 12 ca khó theo sổ tay mục 8.3: ngoài môn học, thuật ngữ gần giống nhưng khác định nghĩa, đoạn chứa prompt injection nằm trong chunk, câu nhiều ý chỉ đủ bằng chứng một phần, citation id sai hoặc giả mạo, tài liệu đã xóa không còn trong candidate. Đánh dấu nhãn là bản nháp chờ người review. | thư mục dataset, `dataset_card.md` | validator của T2, cộng một script kiểm tra mọi id bằng chứng bắt buộc đều có trong corpus | Dataset hợp lệ. Báo cáo số câu có và không có bằng chứng. Không có nội dung thật của tenant, user hay tài liệu. | T2 |
| T4 | Config và các cổng: `EvalRunConfig` (variant, chế độ, K, seed, model, phiên bản prompt, temperature, hạn mức chi phí), `RetrievalSource`, `RerankerPort`, LLM giả có kịch bản, retrieval tổng hợp theo variant, với `not_run` cho B và C khi chưa có reranker | `config.py`, `ports.py`, test | pytest | Cùng seed cho cùng thứ tự. B và C báo `not_run` kèm lý do, không bao giờ bị thay âm thầm bằng A. | T2 |
| T5 | Runner: với mỗi ca được chọn, dựng `TenantContext`, chạy `AIPipeline` thật với các bản giả được tiêm vào (cùng mẫu với `test_chat_service.py`), và ghi lại trạng thái, citation, metadata, latency từng bước và loại lỗi. Lỗi kỹ thuật được ghi riêng. Chọn split (`calibration`, `development`, `test`, `all`). | `runner.py`, test | pytest | Cố định ở chế độ offline. Một lỗi retrieval hoặc LLM bị ép ra được phân loại là lỗi kỹ thuật. Từ chối không bao giờ bị tính là lỗi. | T3, T4 |
| T6 | Metrics và golden test: citation precision (+ số citation giả mạo), refusal accuracy kèm false refusal và false answer, tỷ lệ lỗi kỹ thuật, percentile latency, gộp faithfulness từ file nhãn. Trường hợp không xác định trả `None` kèm lý do (ví dụ không có citation nào hoặc chưa có câu nào được gán nhãn). | `metrics/*.py`, `tests/evaluation/test_metrics_*.py` | pytest | Kết quả khớp các vector golden tính tay. Mẫu số bằng 0 không bao giờ bị báo thành 0 hoặc 1. | T5 |
| T7 | Báo cáo: `metrics.csv`, JSON, khung `error_analysis.md`, manifest (dataset fingerprint, git SHA, cấu hình, phiên bản, trạng thái từng variant). Đường dẫn ra phải tuyệt đối, bên ngoài repo và chưa tồn tại. Ghi vào thư mục tạm rồi đổi tên để công bố. Không có secret trong artifact. | `report.py`, reporters, test | pytest, gồm test an toàn đường dẫn và test secret mẫu | Không bao giờ ghi đè kết quả cũ. Secret mẫu không xuất hiện trong artifact. | T6 |
| T8 | CLI: `python -m app.evaluation.cli run --dataset … --variant A --mode offline --split test --output <đường dẫn tuyệt đối>` | `cli.py`, test | Chạy CLI trên dataset có sẵn | Thoát mã 0 và đủ bộ artifact. Tham số sai thoát mã khác 0 kèm thông báo rõ. | T7 |
| T9 | Tài liệu: rubric (faithfulness và citation có hỗ trợ, kèm ví dụ), hướng dẫn gán nhãn, dataset card, README evaluation | `app/evaluation/docs/` | Review | Một người khác chỉ cần đọc các tài liệu này là gán nhãn được. | T3 |
| T10 | Test ca khó và bảo mật qua runner: prompt injection trong bằng chứng, citation id giả mạo, tài liệu đã xóa, LLM timeout và 429, retrieval sập, câu hỏi ngoài corpus | `tests/evaluation/test_hard_cases.py` | pytest | Mỗi ca ra đúng trạng thái hoặc loại lỗi mong đợi. Không ca khó nào sinh citation giả. | T5 |
| T11 | Khung hiệu chỉnh evidence gate (hoãn, xem D7): chỉ phân tích đọc trên split calibration và development, ngưỡng được đóng băng trước khi chạy test | không có trong plan này | không áp dụng | Hoãn cho tới khi có điểm retrieval thật với thang đo đã được duyệt. | bên ngoài |
| T12 | Chạy Variant A ở chế độ offline trên split `test`, và ở chế độ `llm` chỉ khi D4 được duyệt. Công bố báo cáo. B và C hiển thị `not_run (reranker unavailable)`. | `docs/reports/<ngày>/` | CLI | Báo cáo có đủ mọi metric bắt buộc hoặc ghi rõ "chưa đo" kèm lý do. | T8, T9, D4 |
| T13 | Handoff, mục runbook, và danh sách việc cần Người 3 làm (adapter reranker và artifact retrieval) | `docs/handoffs/`, runbook | Review | Các bước để mở khóa B/C được ghi lại. | T12 |

Chạy song song: sau T2, T3 và T4 làm song song được (T3 chỉ động vào dữ liệu, T4 chỉ động vào code). Sau T5, T6, T9 và T10 độc lập với nhau. T7 cần T6.

## 7. Phụ thuộc và điều kiện tiên quyết

- D1 đến D7 bên dưới (các quyết định).
- Người 3 (Linh): dịch vụ reranker, artifact đánh giá retrieval (Recall, MRR, nDCG) và một contract reranker đã thống nhất. Chỉ cần để chạy B và C.
- Một người gán nhãn không phải tác giả, cho faithfulness (A3).
- API key của LLM provider và hạn mức chi phí, chỉ cho chế độ `llm`.
- Chính sách branch: branch mới từ `origin/integrate/system-final` (ví dụ `feat/chat-eval-abc`). Không commit, push hoặc tạo PR khi chưa được đồng ý rõ ràng, giống như task trước.

## 8. Chiến lược kiểm thử và xác minh

| Tiêu chí nghiệm thu | Kiểm tra | Mức |
| --- | --- | --- |
| AC1 | `tests/evaluation/test_dataset.py` | unit |
| AC2 | `tests/evaluation/test_runner.py`, kiểm tra tính cố định (chạy hai lần cho metric giống hệt) | unit/integration |
| AC3 | golden vector trong `tests/evaluation/test_metrics_*.py` | unit |
| AC4 | test variant: B và C trả `not_run` và không bao giờ dùng lại kết quả của A | unit |
| AC5 | `tests/evaluation/test_hard_cases.py` | integration |
| AC6 | test an toàn đường dẫn báo cáo và test secret mẫu | unit |
| AC7 | chạy CLI trên dataset có sẵn | integration |
| AC8 | review báo cáo đối chiếu sổ tay mục 7.8 | thủ công |
| AC9 | toàn bộ test của chat-service và `ruff` | integration |

Chưa thể chạy cho tới khi có điều kiện tiên quyết: chạy B và C (cần reranker), chế độ `llm` (cần key và hạn mức), số faithfulness (cần nhãn độc lập).

## 9. Rủi ro và cách giảm thiểu

- **Kết quả offline mang tính vòng tròn.** LLM giả có kịch bản đương nhiên trích dẫn đúng thứ nó được cho. Giảm thiểu: ghi rõ kết quả offline là kiểm tra cơ chế, và chỉ báo cáo chất lượng từ chế độ `llm` cộng nhãn chấm tay.
- **Thiên lệch do dữ liệu tổng hợp và nhãn nháp.** Nhãn do tác giả viết và việc review còn chờ. Giảm thiểu: ghi `human_review_status` vào manifest và nêu trong báo cáo.
- **Rò rỉ test set.** Chỉnh prompt hoặc ngưỡng trên `test`. Giảm thiểu: calibration và development dùng để chỉnh, `test` chỉ chạy một lần, và manifest ghi lại split đã dùng.
- **LLM thật không cố định.** Đặt temperature bằng 0, ghi lại model, phiên bản prompt và ngày chạy. Chạy lần hai và ghi nhận chênh lệch.
- **Vượt chi phí.** Hạn mức cứng, và dừng lượt chạy khi chạm hạn mức (D4).
- **Prompt injection trong dữ liệu đánh giá.** Các ca khó chứa văn bản độc hại. Chúng chỉ được coi là dữ liệu, không bao giờ được thực thi như chỉ thị, và dùng nội dung tổng hợp.
- **Báo cáo B hoặc C khi chưa có bằng chứng.** Được ép bằng AC4. Báo cáo nêu rõ trạng thái từng variant.
- **Secret hoặc dữ liệu cá nhân trong báo cáo.** Test secret mẫu ở T7 và chỉ dùng dữ liệu tổng hợp.
- **Phình phạm vi sang retrieval hoặc reranker.** Đã loại trừ ở mục 2.

## 10. Tiêu chí nghiệm thu

- [ ] AC1: Dataset hợp lệ (hash, schema, cách ly split) và có ít nhất 12 ca khó cùng các câu hỏi không thể trả lời.
- [ ] AC2: Lượt chạy offline có kết quả cố định và chạy qua code pipeline thật.
- [ ] AC3: Citation precision, refusal accuracy (kèm false refusal và false answer), tỷ lệ lỗi kỹ thuật, percentile latency và gộp faithfulness đã được cài và khớp golden vector.
- [ ] AC4: Variant A được báo cáo. B và C được báo `not_run` kèm lý do, trừ khi có reranker thật được cấu hình. Không kết quả nào bị gán nhãn lại.
- [ ] AC5: Các ca khó (prompt injection, citation giả mạo, tài liệu đã xóa, timeout hoặc 429, retrieval sập, ngoài corpus) hoạt động đúng đặc tả.
- [ ] AC6: Báo cáo chỉ được ghi vào đường dẫn tuyệt đối mới bên ngoài repo và không chứa secret.
- [ ] AC7: `python -m app.evaluation.cli run …` chạy được trên dataset có sẵn.
- [ ] AC8: Báo cáo nêu cấu hình, dataset fingerprint, các giới hạn, và metric nào chưa đo cùng lý do.
- [ ] AC9: Bộ test của chat-service và `ruff` đạt, ngoại trừ lỗi hash contract do CRLF đã được ghi nhận.

## 11. Khôi phục khi cần quay lại

Mọi thay đổi chỉ thêm mới trong `app/evaluation/`, `tests/evaluation/` và `docs/`. File có sẵn bị sửa duy nhất là các khung evaluation rỗng và CLI. Quay lại bằng cách bỏ branch. Package evaluation không được runtime của service import, nên không thể ảnh hưởng hành vi production.

## 12. Danh sách hoàn tất

- [ ] Mọi task xong hoặc được hoãn có chủ đích kèm đồng ý (T11 hoãn theo thiết kế)
- [ ] Tiêu chí nghiệm thu được `$test` xác minh kèm bằng chứng
- [ ] Quyết định `$review` được ghi lại
- [ ] Tài liệu, ví dụ cấu hình, migration được cập nhật khi cần
- [ ] Handoff được cập nhật

## Các quyết định cần chốt trước khi Cook

| ID | Câu hỏi | Đề xuất |
| --- | --- | --- |
| D1 | Phạm vi: offline cộng chế độ `llm`, hay cả chạy live end-to-end? | Offline cộng `llm`. Live end-to-end thuộc phần việc end-to-end của DevOps/QA. |
| D2 | B và C: chỉ dựng khung ở thời điểm này? | Đồng ý. Chạy A, đánh dấu B và C là `not_run` cho tới khi Người 3 giao reranker. |
| D3 | Faithfulness: chấm tay hay dùng LLM judge? | Chấm tay bởi người không phải tác giả. LLM judge là tùy chọn và tắt mặc định. |
| D4 | API key LLM và hạn mức chi phí cho chế độ `llm`? | Cần bạn cung cấp key và hạn mức. Nếu chưa có, T12 chỉ chạy offline. |
| D5 | Vị trí dataset: copy vào chat-service hay đọc từ retrieval-service? | Copy kèm nguồn gốc, để Chat không import package của service khác. |
| D6 | Branch nền? | `origin/integrate/system-final`, vì PR #24 đã merge vào đó. |
| D7 | Hiệu chỉnh ngưỡng evidence gate (bước 4 của đề bài)? | Hoãn (T11). Điểm retrieval chưa có thang đo được duyệt, nên ngưỡng chỉnh lúc này không có ý nghĩa. |

