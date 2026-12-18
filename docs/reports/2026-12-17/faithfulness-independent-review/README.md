# Gói chấm faithfulness độc lập (Variant A, lượt 2026-12-14)

Gói này dành cho một người chấm **chưa xem** nhãn AI ở `docs/reports/2026-12-16/faithfulness-review/` và chưa xem báo cáo `docs/reports/2026-12-16/chat-eval-faithfulness/`. Khi gửi cho người chấm, chỉ gửi ba file trong thư mục này.

| File | Nội dung |
| --- | --- |
| `grading_sheet.csv` | 56 claim của 17 câu trả lời. Mỗi dòng có claim, số `[n]` cạnh claim, mã chunk và nguyên văn evidence. Cột `supported` và `note` để trống. |
| `answers.md` | Câu hỏi, câu trả lời đầy đủ của hệ thống và toàn bộ evidence được trích dẫn của từng ca |
| `rubric.md` | Rubric chấm, bản chụp từ `services/chat-service/app/evaluation/docs/rubric.md`, đã có quy tắc về từ rào đón |

## Hướng dẫn cho người chấm

1. Đọc `rubric.md`, nhất là mục 2.
2. Với mỗi ca, đọc câu trả lời đầy đủ trong `answers.md` trước.
3. Mở `grading_sheet.csv` bằng Excel hoặc Google Sheets. Với mỗi dòng, chỉ dựa vào cột `evidence` (đúng chunk `[n]` cạnh claim) và điền `supported`:
   - `1` nếu claim suy ra trực tiếp được từ evidence;
   - `0` nếu không suy ra được, mạnh hơn evidence (kể cả bỏ "có thể", "thường"), dùng sai thuật ngữ làm đổi nghĩa, hoặc chỉ đúng theo kiến thức chung.
   Khi phân vân, chọn `0` và ghi lý do vào `note`.
4. Không dùng kiến thức ngoài, tìm kiếm web hay chunk khác.
5. Câu claim được viết lại ngắn gọn từ câu trả lời. Nếu thấy claim không phản ánh đúng câu trả lời, hoặc câu trả lời có ý chưa được tách thành claim, hãy ghi vào `note`, nhưng vẫn chấm đủ mọi dòng có sẵn. Không thêm hay xoá dòng.
6. Lưu lại dạng CSV (UTF-8), giữ nguyên tên cột, đặt tên file theo dạng `grading_sheet-<tên người chấm>.csv`, rồi gửi lại.

## Sau khi nhận lại (dành cho Người 4)

Chạy lệnh dưới đây từ `services/chat-service`, với observations của gói review 2026-12-14 (SHA-256 `12e9db89…`):

```
uv run python -m app.evaluation.cli score --observations <gói>\observations.jsonl --labels <file đã chấm>.csv --label-source human --output <thư mục mới>
```

Lệnh cộng `supported` theo từng ca. Nếu còn ô trống, giá trị khác `1`/`0` hoặc dòng bị lặp, lệnh dừng với mã `2`. Sau đó so với nhãn AI (54/56): ghi tỷ lệ đồng thuận theo claim, các claim lệch và lý do vào báo cáo, như mục 5 của rubric yêu cầu.

## Nguồn của gói

- Claim lấy theo cách tách của lượt chấm 2026-12-16 (`claim_review.json`), **đã bỏ** nhãn và lý do.
- Evidence lấy nguyên văn từ `dataset/corpus.jsonl` (ca q-*) và `pool` của `dataset/hard_cases.jsonl` (ca hc-*) trong gói `faithfulness-review-pack-2026-12-14.zip` (SHA-256 `94d50522…`).
- Cách ghép `[n]` với chunk theo `citation_mapping.json`, đã được Người 4 xác nhận ngày 2026-12-16.
- Đã kiểm tra: để trống thì lệnh `score` báo lỗi. Điền lại bằng nhãn AI cũ thì ra đúng 54/56.
