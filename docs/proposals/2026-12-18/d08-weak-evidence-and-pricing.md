# Đề xuất: Quy tắc evidence yếu (D08) và bảng giá tính chi phí

- Trạng thái: Phần B (bảng giá) `APPROVED` bởi chủ repo, 2026-12-18 (Tam xác nhận). Phần A (D08) `PROPOSED`.
- Người soạn và người thực hiện: Người 04 (Chat/AI), 2026-12-18
- Người duyệt: Product/domain cho oracle (bộ nhãn); Người 03 cho ngữ nghĩa điểm retrieval/reranker; chủ dự án cho bảng giá và ngân sách
- Căn cứ: `document.pdf` §11 (BR-CHAT-03, AC-F-01), §13, §21; handbook §5 bước 5–6, §8.2; `docs/plans/2026-12-04/chat-eval-abc-t4.md` (D7, T11); handoff 2026-12-04 (gate F bị chặn vì "missing D08 oracle"); `services/chat-service/app/domain/entities/inference_usage.py`

---

## Phần A. D08: quy tắc evidence yếu

### A1. Hiện trạng

- `EvidenceGate` được khởi tạo trong `app/ai/pipeline.py` nhưng **không được gọi** trong `run()`. `min_confidence` mặc định là `None`.
- Chat hiện chỉ từ chối trong 3 trường hợp: (1) câu hỏi rỗng, (2) retrieval trả 0 candidate sau ACL thì không gọi LLM, (3) LLM tự từ chối (`semantic_refusal`).
- Điểm Variant A (dense) chưa có hướng và thang đo được duyệt (`dense-retrieval-variant-a.md`, `retrieval-evidence.yaml`). Vì vậy đặt ngưỡng trên điểm này lúc này là vô nghĩa (đúng như D7 đã hoãn).
- Reranker B (`bge-reranker-v2-m3`) đã có trong retrieval-service (PR #59), đang tắt mặc định. Chạy offline cho nDCG@8 bằng 0,905, trong khi A chỉ 0,334.

### A2. Định nghĩa oracle (thứ gate F đang thiếu)

**Oracle D08** là bộ câu hỏi đã gán nhãn `expected_outcome` ∈ {`answered`, `insufficient_evidence`}, kèm chunk hỗ trợ (`relevance ≥ 2`). Một người phía nghiệp vụ duyệt nhãn, và một người thứ hai chấm chéo một mẫu (handbook §6). Nhãn do LLM tự tạo mà chưa ai kiểm thì không được tính.

- Câu "không trả lời được" bao gồm: ngoài môn học, thuật ngữ gần giống nhưng khác định nghĩa, tài liệu đã xoá, câu nhiều ý mà chỉ có bằng chứng cho một phần (handbook §8.2 mục 7).
- Kích thước tối thiểu đề xuất: 150 câu, trong đó khoảng 30% là câu không trả lời được, chia `calibration` / `dev` / `test` theo tỉ lệ 70/15/15 theo tài liệu (không chia ngẫu nhiên từng câu).
- Có thể dùng `synthetic-chat-v0.1` làm khung, nhưng phải thêm dữ liệu thật và nhãn người duyệt.

### A3. Quy tắc đề xuất, theo hai giai đoạn

**Giai đoạn 1 (MVP, áp dụng ngay, không có ngưỡng số):**

1. Có 0 evidence sau ACL: trả `insufficient_evidence`, không gọi LLM (đã có).
2. Có evidence: gọi LLM với prompt bắt buộc trích dẫn. Nếu LLM từ chối thì trả `insufficient_evidence` (đã có).
3. Câu trả lời không có citation hợp lệ: retry tối đa một lần. Nếu vẫn sai thì trả `insufficient_evidence` với `reason = citation_invalid` (§11 bước 7). **Phải sửa trước:** `parse_answer` đang ném `LLM_INVALID_RESPONSE` khi gặp câu từ chối không có `[n]` (`dataset_card.md`), làm một câu từ chối đúng bị tính thành lỗi kỹ thuật.
4. Lỗi kỹ thuật (retrieval 5xx, timeout, quota) **không bao giờ** được đổi thành `insufficient_evidence` (đã có test).

**Giai đoạn 2 (sau khi reranker B được bật trong luồng thật):**

1. Tín hiệu chính là `rerank_score` của top-1. Không coi điểm này là xác suất (handbook §5).
2. Chọn ngưỡng `τ` trên split `calibration`: lấy `τ` **lớn nhất** sao cho tỉ lệ từ chối nhầm câu trả lời được ≤ 5%. Lưới thử: 0,01 đến 0,50, bước 0,01.
3. Trên split `dev`, kiểm tra thêm tín hiệu biên top1 − top2. Chỉ thêm vào nếu cải thiện refusal accuracy ít nhất 3 điểm %.
4. **Đóng băng** `τ` cùng `reranker_version` trước khi chạy `test`. Chạy `test` đúng một lần và ghi vào manifest.
5. Nếu top-1 < `τ`: trả `insufficient_evidence` với `reason = weak_evidence`, không gọi LLM.
6. Khi reranker lỗi (`reranker_degraded = true`): **không** áp `τ`, quay về quy tắc giai đoạn 1.
7. `τ` gắn với `reranker_version`. Đổi model hoặc phiên bản thì phải hiệu chỉnh lại. Cấu hình bằng env `CHAT_EVIDENCE_MIN_RERANK_SCORE` (mặc định trống = tắt).

### A4. Tiêu chí đạt (đề xuất, chờ Product chốt)

| Chỉ số trên split `test` | Mục tiêu |
|---|---:|
| Từ chối đúng các câu không trả lời được | ≥ 90% |
| Từ chối nhầm câu trả lời được | ≤ 10% |
| `answered` có ít nhất 1 citation hợp lệ | 100% (BR-CHAT-02) |
| Câu bị gate chặn mà vẫn gọi LLM | 0 (BR-CHAT-03) |
| Lỗi kỹ thuật bị tính là `insufficient_evidence` | 0 |

### A5. Câu hỏi mở cho D08

| # | Câu hỏi | Ai trả lời | Đề xuất |
|---|---|---|---|
| D08-1 | Ai duyệt nhãn oracle và người chấm chéo là ai? | Product/domain | Một giảng viên duyệt, một thành viên nhóm chấm chéo 20% |
| D08-2 | Chấp nhận mục tiêu ở bảng A4? | Product | Như bảng |
| D08-3 | `rerank_score` có cố định thang (sigmoid 0–1) và thứ tự giữa các lần chạy không? | Người 03 / Retrieval | Có, ghi vào `retrieval-evidence.yaml` |
| D08-4 | Áp giai đoạn 1 ngay, chưa cần đợi reranker? | Tam | Có |

---

## Phần B. Bảng giá tính chi phí

### B1. Bảng giá đề xuất `pricing-2026-12-18`

Giá niêm yết, gói trả phí, USD trên 1 triệu token, đọc ngày 2026-12-18. Model đang dùng thật là `gemini-2.5-flash` qua Google AI Studio, gọi qua endpoint tương thích OpenAI (`LLM_PROVIDER=openai`, `LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/`), theo `docs/reports/2026-12-06/2026-12-06-chat-eval-abc-variant-a.md`. Giá trị mặc định `gpt-4o` trong `.env.example` chỉ là placeholder.

| Provider | Model | Input | Cached input | Output (gồm thinking) |
|---|---|---:|---:|---:|
| google | `gemini-2.5-flash` (**đang dùng**) | 0,30 | 0,03 | 2,50 |
| google | `gemini-2.5-flash-lite` | 0,10 | 0,01 | 0,40 |
| openai | `gpt-4o` | 2,50 | 1,25 | 10,00 |
| openai | `gpt-4o-mini` | 0,15 | 0,075 | 0,60 |
| openai | `text-embedding-3-small` | 0,02 | không áp dụng | không áp dụng |
| openai | `text-embedding-3-large` | 0,13 | không áp dụng | không áp dụng |

Nguồn giá: OpenAI lấy từ https://developers.openai.com/api/docs/pricing. Giá Gemini 2.5 Flash **chưa xác minh được trên trang chính thức**: trang giá của Google AI Studio hiện không còn mục này, nên con số lấy từ một bảng tổng hợp bên thứ ba (morphllm.com). Bảng đó còn ghi rằng từ 2026-12-01 Google chuyển request `gemini-2.5-flash` sang model mới và tính theo giá model mới. Tuy nhiên bản trang deprecations của Google mà mình đọc được (lưu ngày 2026-11-02) vẫn ghi "No shutdown date announced". Trước khi chốt, cần đối chiếu với trang Billing của AI Studio.

**Hiện trạng:** dự án đang dùng tầng miễn phí (`docs/reports/2026-12-06/2026-12-06-chat-eval-abc-variant-a.md`), nên chi phí thật hiện bằng 0. Khi còn ở tầng miễn phí (`LLM_BILLING_TIER=free`), ghi `costStatus = "free_tier"`. Lúc này `costEstimate` là số tiền **sẽ phải trả nếu dùng giá trả phí**, còn số tiền bị tính thật là 0. Có số này thì đặt được trần ngân sách cho lúc chuyển sang trả phí.

Tầng miễn phí của AI Studio có chi phí 0 nhưng bị giới hạn lượt gọi, và Google có thể dùng dữ liệu gửi lên để cải thiện sản phẩm. Vì vậy không dùng tầng miễn phí cho tài liệu tenant thật trên production. Bảng giá này áp dụng cho tầng trả phí.

Thinking tokens của Gemini 2.5 Flash được tính theo giá output. Do đó `outputTokens` phải lấy cả phần thinking nếu provider trả về; cần kiểm tra adapter.

Reranker `bge-reranker-v2-m3` chạy trên máy của mình nên không tính theo token. Chi phí hạ tầng đưa vào phần phân bổ tháng, không tính vào từng câu hỏi.

Model không có trong bảng thì ghi `costStatus = "unpriced"` và không tự đoán giá.

### B2. Công thức (khớp với các trường hiện có trong `InferenceUsage`)

```
costEstimate = inputTokens × giá_input / 1e6
             + outputTokens × giá_output / 1e6
```

- `currency = "USD"`, `pricingVersion = "pricing-2026-12-18"`, làm tròn đến 6 chữ số thập phân.
- `costStatus`:
  - `known`: tầng trả phí, có đủ token và model nằm trong bảng.
  - `free_tier`: tầng miễn phí, `costEstimate` tính theo giá trả phí.
  - `unpriced`: model không có trong bảng.
  - `unknown`: thiếu số token.
- Chưa tính giá cached input, vì adapter chưa đọc số token cached (nên số ước tính có thể hơi cao). Chưa làm trạng thái `estimated` cho trường hợp provider timeout trước khi trả usage; để giai đoạn sau.
- Bảng giá là bảng có phiên bản trong `services/chat-service/app/services/pricing.py`. Không sửa file cũ, đổi giá thì tạo phiên bản mới. Bản ghi cũ giữ nguyên `pricingVersion` của nó.
- Chi phí embedding lúc ingest do Document ghi theo cùng bảng giá (Người 03).

### B3. Ước tính chi phí một câu hỏi

Giả định: 8 chunk × 512 token, cộng prompt hệ thống và câu hỏi khoảng 700 token, tổng input khoảng 4.800 token. Output trung bình khoảng 400 token, tối đa 2.048.

| Model | Trung bình / câu | Trường hợp xấu nhất / câu | 1.000 câu |
|---|---:|---:|---:|
| `gemini-2.5-flash` (**đang dùng**) | ~0,0024 USD | ~0,0066 USD | ~2,4 USD |
| `gemini-2.5-flash-lite` | ~0,0006 USD | ~0,0013 USD | ~0,6 USD |
| `gpt-4o` | ~0,016 USD | ~0,033 USD | ~16 USD |
| `gpt-4o-mini` | ~0,001 USD | ~0,002 USD | ~1 USD |
| Embedding câu hỏi | < 0,000003 USD | | không đáng kể |
| Ingest 1 PDF 300 trang (khoảng 200.000 token) | ~0,004 USD | | |

Đây là ước tính, cần đo lại từ `model_usage` sau pilot. Chỉ số chính cần theo dõi là "chi phí trên mỗi câu trả lời có trích dẫn" (§21).

### B4. Câu hỏi mở cho bảng giá

| # | Câu hỏi | Ai trả lời | Đề xuất |
|---|---|---|---|
| P-1 | Production giữ `gemini-2.5-flash` (đang dùng) hay chuyển model? | Chủ dự án | Giữ `gemini-2.5-flash` ở tầng trả phí. Xác minh giá và hạn ngừng hỗ trợ trên AI Studio trước khi chốt. |
| P-1b | Giá thật của `gemini-2.5-flash` trên tài khoản AI Studio là bao nhiêu? | Tam | Xem trang Billing, rồi cập nhật bảng B1 |
| P-2 | Báo cáo bằng USD hay quy đổi VND? | Chủ dự án | Lưu USD, hiển thị VND theo tỉ giá cấu hình |
| P-3 | Ai cập nhật bảng giá khi provider đổi giá? | Người 04 | Người 04, kiểm tra mỗi quý |
