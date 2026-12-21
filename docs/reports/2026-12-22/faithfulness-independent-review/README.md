# Gói chấm faithfulness độc lập (Variant A, lượt 2026-12-22, Nemotron)

Gói này dùng để chấm mù lượt chạy mới của Chat với model `nvidia/nemotron-3.5-super-vl:free` qua OpenRouter. Người chấm chưa xem nhãn nào của lượt này, vì lượt này chưa có nhãn. Khi gửi cho người chấm, chỉ gửi ba file trong thư mục này.

| File | Nội dung |
| --- | --- |
| `grading_sheet.csv` | 56 claim của 18 câu trả lời. Mỗi dòng có claim, số `[n]` cạnh claim, mã chunk và nguyên văn evidence. Cột `supported` và `note` để trống. |
| `answers.md` | Câu hỏi, câu trả lời đầy đủ của hệ thống và toàn bộ evidence được trích dẫn của từng ca |
| `rubric.md` | Bản chụp của `services/chat-service/app/evaluation/docs/rubric.md` tại thời điểm soạn gói |

## Hướng dẫn cho người chấm

1. Đọc `rubric.md`, nhất là mục 2.
2. Với mỗi ca, đọc câu trả lời đầy đủ trong `answers.md` trước.
3. Mở `grading_sheet.csv` bằng Excel hoặc Google Sheets. Với mỗi dòng, chỉ dựa vào cột `evidence` (đúng chunk `[n]` cạnh claim) và điền `supported`:
   - `1` nếu claim suy ra trực tiếp được từ evidence;
   - `0` nếu không suy ra được, mạnh hơn evidence (kể cả bỏ "can", "may"), dùng sai thuật ngữ làm đổi nghĩa, hoặc chỉ đúng theo kiến thức chung.
   Khi phân vân, chọn `0` và ghi lý do vào `note`.
4. Không dùng kiến thức ngoài, tìm kiếm web hay chunk khác.
5. Claim được viết lại ngắn gọn từ câu trả lời. Nếu claim không phản ánh đúng câu trả lời, hoặc câu trả lời có ý chưa được tách thành claim, ghi vào `note` nhưng vẫn chấm đủ mọi dòng. Không thêm hay xoá dòng.
6. Lưu lại dạng CSV (UTF-8), giữ nguyên tên cột, đặt tên `grading_sheet-<tên người chấm>.csv`, rồi gửi lại.

## Sau khi nhận lại (dành cho Người 4)

Từ `services/chat-service`:

```
uv run python -m app.evaluation.cli score --observations ..\..\docs\reports\2026-12-22\chat-eval-llm-A-nemotron\observations.jsonl --labels <file đã chấm>.csv --label-source human --output <thư mục mới>
```

`observations.jsonl` của lượt này có SHA-256 `36d44b010c78ec707d703cf3e31633113b6662bfc43eec05451b43f7d1460114`. Lệnh cộng `supported` theo từng ca. Còn ô trống, giá trị khác `1`/`0` hoặc dòng lặp thì lệnh dừng với mã `2`.

## Nguồn của gói

- Lượt chạy: [chat-eval-llm-A-nemotron](../chat-eval-llm-A-nemotron/), 34 ca, 18 ca `answered`.
- Claim do Claude tách từ câu trả lời, chưa có nhãn hay lý do. Tam nên xem nhanh cách tách trước khi gửi đi.
- Cách ghép `[n]` với chunk: theo thứ tự `[n]` xuất hiện lần đầu trong câu trả lời, giống `CitationValidator.build_citations` và cách đã xác nhận ngày 2026-12-16.
- Evidence lấy nguyên văn từ `corpus.jsonl` (ca q-*) và `pool` của `hard_cases.jsonl` (ca hc-*) trong `synthetic-chat-v0.1`.
- Đã kiểm: để trống thì `score` dừng với mã `2`; điền toàn `1` thì ra 56/56.
- Ca cần người chấm để ý: q-017 bỏ "can" của nguồn (rubric coi là không supported), q-008 dịch "delivers" thành "phân công", q-012 chỉ đúng nếu đọc kèm câu hỏi.
