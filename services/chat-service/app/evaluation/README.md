# Evaluation (Chat RAG)

Công cụ đánh giá offline cho Chat Service. Chạy **`AIPipeline` thật** (evidence gate, parser, citation validator, answer validator) trên bộ dữ liệu tổng hợp; chỉ thay các biên I/O: Auth delegation, Retrieval (tổng hợp, có seed) và LLM.

> [!IMPORTANT]
> Dataset là dữ liệu tổng hợp với nhãn nháp chờ review. Kết quả là kiểm tra cơ chế, **không phải benchmark chất lượng**. Xem [dataset_card.md](docs/dataset_card.md).

## Chạy

Từ `services/chat-service`:

```powershell
# offline: LLM giả có kịch bản, không cần mạng hay key
uv run python -m app.evaluation.cli run --variant A --mode offline --split test --output C:\path\to\new-dir

# llm: model thật qua LLM_* trong .env, chỉ trên bằng chứng tổng hợp
uv run python -m app.evaluation.cli run --variant A --mode llm --split test --output C:\path\to\another-new-dir
```

| Tham số | Ý nghĩa |
| --- | --- |
| `--variant A\|B\|C` | A: dense; B/C cần reranker (chưa có, xem bên dưới) |
| `--mode offline\|llm` | `offline` dùng LLM giả; `llm` dùng provider thật có giới hạn tốc độ |
| `--split calibration\|development\|test\|hard\|all` | `all` chỉ mang tính mô tả, không phải benchmark giữ lại |
| `--output` | đường dẫn tuyệt đối **mới**; không bao giờ ghi đè |
| `--labels` | CSV nhãn faithfulness của người ([hướng dẫn](docs/labeling_guideline.md)) |
| `--resume-from` | `observations.jsonl` của lượt trước; ca đã xong không chạy lại |
| `--requests-per-minute`, `--max-requests`, `--max-total-tokens` | bảo vệ hạn mức tầng miễn phí (mặc định 8, 120, 200000) |

Mã thoát: `0` thành công; `2` lỗi tham số, dataset hoặc cấu hình; `3` không công bố được báo cáo; `4` dừng vì hết hạn mức (báo cáo một phần vẫn được công bố); `5` variant không chạy (báo cáo vẫn được công bố).

## Kết quả

Thư mục đầu ra gồm: `manifest.json` (dataset fingerprint, git SHA, cấu hình, trạng thái A/B/C, mức dùng LLM), `observations.jsonl`, `metrics.json`, `metrics.csv`, `error_analysis.md` (khung có sẵn phần tự sinh) và `faithfulness_labels_template.csv`.

Trước khi công bố, mọi artifact được quét tìm credential (giá trị `LLM_API_KEY`/`OPENAI_API_KEY`/`LLM_API_ACCESS_TOKEN` đang cấu hình, kể cả chỉ có trong `.env`, và các mẫu key phổ biến). Có dấu hiệu rò rỉ thì không công bố gì cả.

## Chấm lại bằng nhãn faithfulness

Khi đã có nhãn cho một lượt chạy cũ, lệnh `score` tính lại chỉ số từ `observations.jsonl` mà không gọi LLM:

```
uv run python -m app.evaluation.cli score --observations C:\path\to\observations.jsonl --labels C:\path\to\labels.csv --label-source ai-proposed --output C:\path\to\new-dir
```

`--label-source` bắt buộc: `human` cho nhãn do người chấm, `ai-proposed` cho nhãn do AI đề xuất. Với `ai-proposed`, `score_manifest.json` ghi faithfulness là "proposed, not independently calibrated". File nhãn có thể có BOM UTF-8 và các cột thừa của mẫu (`question`, `answer`). `--labels` cũng nhận bảng chấm theo từng claim (cột `case_id`, `claim_no`, `supported` = `1` hoặc `0`): lệnh cộng dồn theo từng ca, và báo lỗi nếu còn claim chưa chấm. Thư mục đầu ra chỉ chứa số liệu tổng hợp (`score_manifest.json`, `metrics.json`, `metrics.csv`) kèm SHA-256 của observations và file nhãn; không chép câu hỏi hay câu trả lời. Nhãn trỏ tới ca không có trong observations thì lệnh dừng với mã `3`.

## Chỉ số (sổ tay mục 7.8)

| Chỉ số | Cách tính |
| --- | --- |
| Citation precision | citation hợp lệ và có chunk hỗ trợ ÷ citation được hiển thị; đếm riêng citation giả mạo (phải bằng 0) |
| Refusal accuracy | đúng/sai ở các ca quyết định được (answered hoặc từ chối); kèm false refusal rate và false answer rate |
| Tỷ lệ lỗi kỹ thuật | lỗi retrieval/LLM/timeout, **không bao giờ** tính là `insufficient_evidence`; tách lỗi không mong đợi |
| `support_in_context_rate` | chunk hỗ trợ có nằm trong context không: tách lỗi truy hồi khỏi lỗi sinh |
| Faithfulness | chỉ từ nhãn người; chưa có nhãn thì "chưa đo" |
| Latency | p50/p95 từng bước và end-to-end (ở `offline` không đại diện thực tế) |
| Recall, MRR, nDCG | không tính ở đây; lấy từ đánh giá retrieval của Người 3 |

Giá trị không xác định (mẫu số bằng 0) là `null` kèm lý do, không bao giờ bị báo thành 0 hay 1. Các cohort (`calibration`, `development`, `test`, `hard`) được tóm tắt riêng; dòng gộp được gắn nhãn "descriptive only".

## Chế độ `llm` và tầng miễn phí

- Gọi cách nhau tối thiểu `60 / requests_per_minute` giây; lỗi 429 được thử lại tối đa một lần sau 30 giây, mọi lần thử lại đều được ghi vào `llm_usage`.
- Chạm `--max-requests` hoặc `--max-total-tokens` thì dừng, ghi `aborted_budget` và vẫn công bố phần đã có.
- Các ca fault-injection (`raise`, `cite_index`) luôn dùng LLM giả có kịch bản, vì chúng kiểm tra cách pipeline xử lý lỗi, không kiểm tra model.
- Tầng miễn phí của nhà cung cấp có thể dùng nội dung gửi lên để cải thiện sản phẩm: chỉ dùng dữ liệu tổng hợp.

## Variant B và C

Runner có sẵn `VariantConfig` và `RerankerPort`. Khi chưa có reranker, B và C ghi `not_run (reranker unavailable)`; **không bao giờ** dùng kết quả của A thay thế. Giữ nguyên dataset, seed, model và prompt để so sánh công bằng; không tuyên bố C tốt hơn B nếu số liệu không chứng minh.

Model BGE nằm trong môi trường của Retrieval, nên B và C chạy theo ba bước. Chat xuất đúng các cặp câu hỏi và đoạn trong pool tổng hợp. Retrieval chấm mỗi cặp một lần bằng cả B (BGE gốc) và C (projection đã tinh chỉnh). Chat phát lại điểm đó qua `ScoreTableReranker`, hoà điểm thì xếp theo corpus id như Retrieval.

```powershell
uv run python -m app.evaluation.cli export-pairs --output C:\path\pairs.json
# trong môi trường C của Retrieval (xem docs/runbooks/linh-c.md):
python -m evaluation.reranking.score_pairs C:\path\pairs.json $BASE $HEAD_C $SHA256 C:\path\scores.json
uv run python -m app.evaluation.cli run --variant C --mode llm --split all --reranker-scores C:\path\scores.json --output C:\path\new-dir
```

File điểm ghi fingerprint của dataset; điểm của dataset khác hoặc thiếu cặp nào thì Chat dừng thay vì đoán.

## Kiểm thử

```powershell
uv run --extra dev python -m pytest tests/evaluation -q
uv run --extra dev ruff check app/evaluation tests/evaluation
```

`answer_relevance.py` còn là khung chưa cài đặt: handbook mục 7.8 không yêu cầu chỉ số này.
