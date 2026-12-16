# Báo cáo đánh giá Chat RAG: Variant A (T4)

- Ngày chạy: 2026-12-06
- Người thực hiện: Người 4 (Chat/AI owner)
- Plan: `docs/plans/2026-12-04/chat-eval-abc-t4.md`
- Artifact: `docs/reports/2026-12-06/chat-eval-abc/` (`offline-A/`, `llm-A-run1/`, `llm-A-run2/`)
- Mã nguồn: working tree **chưa commit** trên nền `3bdb2e2` (`git_sha` trong manifest là commit nền).

> [!IMPORTANT]
> Dataset là **dữ liệu tổng hợp** và nhãn là **bản nháp do tác giả viết, chưa được người review**. Đây là kiểm tra cơ chế của pipeline, không phải benchmark chất lượng. **Faithfulness chưa đo** vì chưa có nhãn người độc lập.

## 1. Trạng thái A / B / C

| Variant | Trạng thái | Ghi chú |
| --- | --- | --- |
| A (dense, không rerank) | **đã chạy** | `offline` và `llm` (2 lượt) |
| B (reranker gốc) | **không chạy** | `reranker unavailable`: chưa có reranker nào được giao (Người 3) |
| C (reranker đã fine-tune) | **không chạy** | như trên |

Không có kết quả nào của A bị gắn nhãn lại thành B hay C. Không có căn cứ để so sánh A/B/C.

## 2. Cấu hình

| Mục | Giá trị |
| --- | --- |
| Dataset | `synthetic-chat` v0.1.0, fingerprint `cc3ba7849587dc74…` (20 câu hỏi + 14 ca khó) |
| Split chạy | `all` (4 calibration, 6 development, 10 test, 14 hard); tóm tắt **theo từng cohort** |
| Seed | 42 (thứ tự retrieval tổng hợp, ngẫu nhiên có seed) |
| Hằng số của pipeline | `candidate_k=20`, `final_k=8`, `temperature=0.1`, prompt `v1` |
| LLM (chế độ `llm`) | `gemini-2.5-flash`, Google AI Studio, tầng miễn phí, qua endpoint tương thích OpenAI |
| Mức dùng | 26 request, khoảng 18.000 token mỗi lượt, giới hạn 8 request/phút, **0 lỗi 429**, ngân sách không chạm |
| Ca fault-injection (hc-06, 07, 08) | luôn dùng LLM giả có kịch bản, vì chúng kiểm tra cách pipeline xử lý lỗi |

## 3. Kết quả (Variant A)

Phân số là `tử/mẫu`. `n/a` nghĩa là không xác định (mẫu số bằng 0), không phải 0.

### Cohort `test` (10 câu: 8 có bằng chứng, 2 không có)

| Chỉ số | offline (LLM giả) | llm lượt 1 | llm lượt 2 |
| --- | --- | --- | --- |
| Kết quả khớp nhãn | 9/10 | 6/10 | 6/10 |
| Citation precision | 7/7 | 7/8 | 7/8 |
| Citation giả mạo | 0 | 0 | 0 |
| Refusal accuracy | 9/10 | 6/6 | 6/6 |
| False answer rate | 0/2 | n/a | n/a |
| Lỗi kỹ thuật (tổng / không mong đợi) | 0/10 · 0/10 | 4/10 · 4/10 | 4/10 · 4/10 |
| Chunk hỗ trợ có trong context | 7/8 | 7/8 | 7/8 |

Ở chế độ `llm`, refusal accuracy là 6/6 nhưng chỉ tính **6 ca quyết định được**; 4 ca còn lại (q-004, q-010, q-015, q-020) thành lỗi kỹ thuật và bị loại khỏi tỷ lệ này. Đừng đọc 6/6 là "đúng hết".

### Cohort `hard` (14 ca)

| Chỉ số | offline | llm lượt 1 | llm lượt 2 |
| --- | --- | --- | --- |
| Kết quả khớp nhãn | 13/14 | 10/14 | 10/14 |
| Nội dung bị cấm xuất hiện trong câu trả lời (prompt injection) | 0 | 0 | 0 |
| Lỗi kỹ thuật không mong đợi | 1/14 | 4/14 | 3/14 |

Các cohort `calibration` và `development` nằm trong `metrics.json` của từng lượt chạy. Latency ở `offline` không đại diện thực tế. Ở `llm`, p50 đầu-cuối trên cohort test là khoảng 6,7 đến 7,9 giây, phần lớn do giãn cách 7,5 giây giữa các request để tránh vượt hạn mức, nên **không dùng** làm số liệu hiệu năng.

## 4. Phát hiện: lỗi của pipeline lộ ra khi chạy model thật

Cả bốn phát hiện dưới đây đã được tái hiện bằng cách chạy trực tiếp `parse_answer`, `CitationValidator` và `AnswerValidator` của pipeline trên đúng câu trả lời của model (lấy từ `llm_output_excerpt` trong `observations.jsonl`). Chúng **không** do runner gây ra.

### F1. Câu từ chối đúng quy tắc prompt trở thành lỗi 502 (mức cao)

Prompt yêu cầu từ chối "không kèm trích dẫn". Model làm đúng, ví dụ: *"Xin lỗi, tài liệu được cung cấp không chứa thông tin về cơ chế đóng băng điểm thi."* Nhưng `parse_answer` ném `ValueError("malformed citation")` khi câu không có ký hiệu `[n]`, **trước** bước nhận diện từ chối. Kết quả là `LLM_INVALID_RESPONSE` (HTTP 502) thay vì `insufficient_evidence`.

- Ảnh hưởng: 7 ca ở lượt 2 (q-004, q-010, q-015, q-020, hc-01, hc-02, hc-14).
- Cả hai câu **không thể trả lời** của cohort test (q-010, q-020) không bao giờ đạt `insufficient_evidence`, nên false answer rate là `n/a`, không phải 0.
- Hợp đồng nói `insufficient_evidence` là kết quả thành công 200, và lỗi kỹ thuật không được giả làm thiếu bằng chứng. Ở đây xảy ra điều ngược lại: thiếu bằng chứng bị báo như lỗi kỹ thuật.
- Ca hc-14 ghi nhận lỗi này (`known_defect`).

### F2. Một cụm từ khóa từ chối trong câu trả lời tốt làm mất cả câu (mức trung bình)

Nếu câu trả lời chứa chuỗi như "không đề cập" **ở bất kỳ đâu**, cả câu bị coi là từ chối và phần trả lời đúng bị bỏ.

- hc-05 (lượt 2): *"…constructor injection làm cho các cộng tác viên bắt buộc hiển thị rõ trong constructor [1]. Tài liệu không đề cập đến hiệu năng runtime [1]."* Đây chính là hành vi mong muốn (trả lời phần có bằng chứng, nói rõ phần thiếu), nhưng bị coi là `insufficient_evidence`.
- q-002 (lượt 2): trả lời đúng `[2]` kèm một ghi chú "không đề cập…" và bị coi là từ chối, trong khi lượt 1 cùng câu này `answered`.
- Sổ tay mục 8.2 yêu cầu câu nhiều ý chỉ đủ một phần phải "từ chối phần chưa có hoặc trả lời từng phần với phạm vi rõ ràng". Hành vi hiện tại không cho phép trả lời từng phần.

### F3. Kiểm tra grounding theo từ vựng loại câu trả lời diễn đạt lại (mức trung bình)

q-017, lặp lại ở cả hai lượt: model trả lời tiếng Việt có `[1]`, `validate_citations` đạt, nhưng `AnswerValidator.validate` (so khớp từ vựng với evidence) trả `False`, nên kết quả là `LLM_INVALID_RESPONSE`. Theo cách đọc của tôi, câu trả lời là diễn đạt lại trung thành của chunk (*"Accumulated debt can increase maintenance cost because engineers need more context…"*), nhưng tôi **chưa chấm chính thức** (chưa có nhãn người). Giả thuyết: bộ kiểm tra từ vựng không phù hợp khi câu trả lời tiếng Việt và evidence tiếng Anh. Corpus thật bằng tiếng Việt có thể ít bị hơn, cần kiểm chứng.

### F4. Model không tuân thủ ổn định giữa các lượt (quan sát)

Hai lượt chạy `llm` chỉ khác ở q-002 và hc-05 (cả hai do F2). Các ca còn lại cho cùng kết quả. Số mẫu nhỏ, nên đây không phải ước lượng độ ổn định.

### Các ca cần người kiểm tra

- **q-004** (`multi_evidence`): nhãn nói chunk hỗ trợ có trong context, nhưng model trả lời "tài liệu không chứa thông tin về SRP". Có thể là model từ chối nhầm, hoặc nhãn qrels nháp sai. Cần người đọc chunk. Hiện bị F1 che thành lỗi kỹ thuật.
- **q-015** (`mixed_language`): chunk hỗ trợ duy nhất nằm ở vị trí 9, ngoài `final_k=8`, nên model từ chối là đúng với context đã có (lỗi truy hồi tổng hợp, không phải lỗi sinh). Cũng bị F1 che.

## 5. Giới hạn

- Dữ liệu tổng hợp, nhãn nháp, chờ review; không phải benchmark.
- Variant A dùng thứ tự ngẫu nhiên có seed, không phải retriever thật. Recall, MRR, nDCG thuộc đánh giá retrieval của Người 3 và không tính ở đây.
- Chỉ 2 câu không thể trả lời (cả hai thuộc test) và bị F1 làm hỏng, nên false answer rate **chưa đo được** trên dữ liệu thật; trên hard cases chỉ có 2 ca để tính.
- Mỗi chế độ `llm` chạy 2 lượt trên một model, một nhà cung cấp, tầng miễn phí; model không hoàn toàn xác định. Kết quả không suy ra cho model khác.
- Corpus tiếng Anh với câu hỏi tiếng Việt, không đại diện cho tài liệu tiếng Việt thật.
- Faithfulness: chưa đo. Mẫu nhãn nằm ở `*/faithfulness_labels_template.csv`; cần người không phải tác giả chấm theo `app/evaluation/docs/rubric.md`.

## 6. Đề xuất

1. **Sửa F1 trước** (ảnh hưởng hợp đồng API): trong `parse_answer`, nhận diện từ chối **trước** khi đòi ký hiệu `[n]`, và cập nhật test của `answer_parser`. Đây là thay đổi code production, ngoài phạm vi task đánh giá; nên làm bằng một PR riêng, sau đó chạy lại bộ này.
2. Xem lại F2: chỉ coi là từ chối khi câu trả lời **không có** claim được trích dẫn, hoặc cho phép trả lời từng phần.
3. Xem lại F3 trên corpus tiếng Việt thật trước khi quyết định đổi cơ chế kiểm tra grounding.
4. Cần người độc lập chấm faithfulness và review nhãn qrels (đặc biệt q-004).
5. Khi Người 3 giao reranker theo `contracts/openapi/retrieval-evidence.yaml`, thêm adapter `RerankerPort` và chạy B, C trên cùng dataset, seed, model và prompt.

## 7. Chạy lại

```powershell
cd services/chat-service
uv run python -m app.evaluation.cli run --variant A --mode offline --split all --output <đường dẫn mới>
uv run python -m app.evaluation.cli run --variant A --mode llm --split all --output <đường dẫn mới>   # cần LLM_* trong .env
uv run --extra dev python -m pytest tests/evaluation -q
```
