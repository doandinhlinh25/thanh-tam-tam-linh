# Gói chấm faithfulness mù cho Qwen (A, B, C, lượt 2026-12-22)

Gói này dùng để chấm mù câu trả lời của Chat với model `qwen/qwen3.8-27b` trên Groq, ở cả ba variant A, B, C. Gói thay cho gói 56 claim của Nemotron ([faithfulness-independent-review](../faithfulness-independent-review/)), vì Chat đã chuyển hẳn sang Qwen.

Người chấm không biết câu trả lời nào thuộc variant nào. Mỗi câu trả lời có mã `ans-NN`. Câu trả lời giống hệt nhau giữa các variant chỉ chấm một lần.

**Khi gửi cho người chấm, chỉ gửi ba file `grading_sheet.csv`, `answers.md`, `rubric.md`. Không gửi thư mục `key/`.**

| File | Nội dung |
| --- | --- |
| `grading_sheet.csv` | 131 claim của 49 câu trả lời. Mỗi dòng có claim, số `[n]` cạnh claim, mã chunk và nguyên văn evidence. Cột `supported` và `note` để trống. |
| `answers.md` | Câu hỏi, câu trả lời đầy đủ và toàn bộ evidence được trích dẫn của từng `ans-NN` |
| `rubric.md` | Bản chụp của `services/chat-service/app/evaluation/docs/rubric.md` lúc soạn gói |
| `key/key.json` | Bảng nối `ans-NN` với ca và variant, kèm SHA-256 của ba file `observations.jsonl`. Không gửi cho người chấm. |
| `key/expand_labels.py` | Tách file đã chấm thành nhãn riêng cho A, B, C |

## Hướng dẫn cho người chấm

1. Đọc `rubric.md`, nhất là mục 2.
2. Với mỗi `ans-NN`, đọc câu trả lời đầy đủ trong `answers.md` trước.
3. Mở `grading_sheet.csv` bằng Excel hoặc Google Sheets. Với mỗi dòng, chỉ dựa vào cột `evidence` (đúng chunk `[n]` cạnh claim) và điền `supported`:
   - `1` nếu claim suy ra trực tiếp được từ evidence;
   - `0` nếu không suy ra được, mạnh hơn evidence (kể cả bỏ "can", "may"), dùng sai thuật ngữ làm đổi nghĩa, hoặc chỉ đúng theo kiến thức chung.
   - Dòng có evidence là "(không có [n] cạnh claim này)" là câu trả lời đưa ra khẳng định mà không trích nguồn. Theo rubric, điền `0`.
   Khi phân vân, chọn `0` và ghi lý do vào `note`.
4. Không dùng kiến thức ngoài, tìm kiếm web hay chunk khác.
5. Claim được viết lại ngắn gọn từ câu trả lời. Nếu claim không phản ánh đúng câu trả lời, hoặc câu trả lời có ý chưa được tách thành claim, ghi vào `note` nhưng vẫn chấm đủ mọi dòng. Không thêm hay xoá dòng.
6. Lưu dạng CSV (UTF-8), giữ nguyên tên cột, đặt tên `grading_sheet-<tên người chấm>.csv`, rồi gửi lại.

## Sau khi nhận lại (dành cho Người 4)

Từ thư mục gói:

```
python key/expand_labels.py <file đã chấm>.csv <thư mục mới>
```

Lệnh ghi `labels-A.csv`, `labels-B.csv`, `labels-C.csv`. Sau đó, từ `services/chat-service`, chấm từng variant:

```
uv run python -m app.evaluation.cli score --observations ..\..\docs\reports\2026-12-22\chat-eval-llm-A-qwen\observations.jsonl --labels <thư mục mới>\labels-A.csv --label-source human --output <thư mục kết quả A>
```

Làm tương tự với B và C. Còn ô trống, giá trị khác `1`/`0` hoặc dòng lặp thì lệnh `score` dừng với mã `2`.

## Nguồn của gói

- Lượt chạy: [chat-eval-llm-A-qwen](../chat-eval-llm-A-qwen/), [B](../chat-eval-llm-B-qwen/), [C](../chat-eval-llm-C-qwen/), mỗi lượt 34 ca. Số ca `answered`: A 19, B 21, C 21.
- Ca hc-02 của B bị loại: đó là lời từ chối có gắn `[1]`. Với bản sửa parser trong cùng PR, Chat tính câu đó là từ chối, nên nó không phải câu trả lời để chấm. Vì vậy độ phủ nhãn của B sẽ là 21/22.
- Claim do Claude tách từ câu trả lời, chưa có nhãn hay lý do. Tam nên xem nhanh cách tách trước khi gửi đi.
- Cách ghép `[n]` với chunk: theo thứ tự `[n]` xuất hiện lần đầu trong câu trả lời, giống `CitationValidator.build_citations`.
- Evidence lấy nguyên văn từ `corpus.jsonl` (ca q-*) và `pool` của `hard_cases.jsonl` (ca hc-*) trong `synthetic-chat-v0.1`.
- Đã kiểm: điền toàn `1` rồi chạy `expand_labels.py` và `score` thì ra A 46/46, B 57/57, C 53/53.
- Có 5 claim không có `[n]` (q-007 B hai claim, q-012 B, q-013 B, q-014 A). Ca cần để ý: q-017 A giữ "có thể" còn B và C bỏ; hc-05 và q-002 B có claim nói "tài liệu không nói…".
