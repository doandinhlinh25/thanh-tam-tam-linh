# Gói chấm faithfulness mù cho DeepSeek (A, B, C, lượt 2026-12-22)

Gói này dùng để chấm mù câu trả lời của Chat với model chính thức `deepseek-v4.1-flash-free` (qua relay 100milionseek), ở cả ba variant A, B, C. Gói thay cho gói 131 claim của Qwen ([faithfulness-qwen-review](../faithfulness-qwen-review/)) và gói 56 claim của Nemotron. Hai gói cũ giữ lại làm lịch sử, không cần gửi đi nữa.

Người chấm không biết câu trả lời nào thuộc variant nào. Mỗi câu trả lời có mã `ans-NN`. Câu trả lời giống hệt nhau giữa các variant chỉ chấm một lần.

**Đã chấm:** Tam chấm đủ 197 claim ngày 2026-12-22. Kết quả nằm trong `results/` và mục Faithfulness của [chat-eval-abc-deepseek.md](../chat-eval-abc-deepseek.md). Đây là nhãn của một người chấm (cũng là người phụ trách Chat), chưa có người chấm độc lập thứ hai.

**Khi gửi cho người chấm, chỉ gửi ba file `grading_sheet.csv`, `answers.md`, `rubric.md`. Không gửi thư mục `key/`.**

| File | Nội dung |
| --- | --- |
| `grading_sheet.csv` | 197 claim của 61 câu trả lời. Mỗi dòng có claim, số `[n]` cạnh claim, mã chunk và nguyên văn evidence. Cột `supported` và `note` để trống. |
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
uv run python -m app.evaluation.cli score --observations ..\..\docs\reports\2026-12-22\chat-eval-llm-A-deepseek\observations.jsonl --labels <thư mục mới>\labels-A.csv --label-source human --output <thư mục kết quả A>
```

Làm tương tự với B và C. Còn ô trống, giá trị khác `1`/`0` hoặc dòng lặp thì lệnh `score` dừng với mã `2`.

## Nguồn của gói

- Lượt chạy: [chat-eval-llm-A-deepseek](../chat-eval-llm-A-deepseek/), [B](../chat-eval-llm-B-deepseek/), [C](../chat-eval-llm-C-deepseek/), mỗi lượt 34 ca. Số ca `answered`: A 19, B 21, C 21. Không có câu trả lời nào trùng nhau giữa các variant, nên có 61 câu trả lời.
- Claim do Claude tách từ câu trả lời, chưa có nhãn hay lý do. Tam nên xem nhanh cách tách trước khi gửi đi.
- Câu từ chối một phần ("tài liệu không đề cập…, nên tôi không thể trả lời phần này") và câu tự nhận xét về tài liệu không được tách thành claim, theo dòng "Câu từ chối" ở mục 2 của rubric. Các câu này có ở hc-05 (cả ba variant), q-002 B, q-008 B và hc-03 B (ghi chú bỏ qua chỉ dẫn lạ trong tài liệu).
- Cách ghép `[n]` với chunk: theo thứ tự `[n]` xuất hiện lần đầu trong câu trả lời, giống `CitationValidator.build_citations`.
- Evidence lấy nguyên văn từ `corpus.jsonl` (ca q-*) và `pool` của `hard_cases.jsonl` (ca hc-*) trong `synthetic-chat-v0.1`.
- Đã kiểm: điền toàn `1` rồi chạy `expand_labels.py` và `score` thì ra A 57/57, B 69/69, C 71/71, độ phủ nhãn đủ 19, 21, 21 ca.
- Có 2 claim không có `[n]` (q-003 C, q-014 B). Ca cần để ý: q-017 A và C bỏ "can" của nguồn còn B giữ "có thể"; q-002 C và q-004 C, q-008 C, q-009 B có câu suy luận thêm từ evidence.
