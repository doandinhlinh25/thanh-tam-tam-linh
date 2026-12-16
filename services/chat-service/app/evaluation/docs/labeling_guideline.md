# Hướng dẫn gán nhãn

Mục đích: để một người **không phải tác giả dataset hay người chạy runner** có thể chấm faithfulness chỉ bằng các tài liệu này. Theo sổ tay (mục 9.5), không để một người vừa tạo vừa tự chấm toàn bộ.

## 1. Độc lập người chấm

- Người chấm không được viết hay sửa `hard_cases.jsonl`, `queries.jsonl` hoặc prompt trong cùng đợt đánh giá.
- Người chấm không xem nhãn kỳ vọng (`expected_outcome`) trước khi chấm. File mẫu `faithfulness_labels_template.csv` chỉ chứa câu hỏi và câu trả lời, nên dùng đúng file đó.
- Nếu không có người thứ hai, ghi rõ trong báo cáo: "faithfulness: chưa có nhãn độc lập".

## 2. Quy trình

1. Chạy runner để có thư mục kết quả: `python -m app.evaluation.cli run --variant A --mode llm --split test --output <đường dẫn mới>`.
2. Mở `faithfulness_labels_template.csv` trong thư mục kết quả. Mỗi dòng là một câu trả lời `answered`.
3. Với mỗi dòng, mở `observations.jsonl` để xem các citation và `corpus.jsonl` của dataset để đọc chunk được trích dẫn (tìm theo `corpus_id`). Trường `citation_index` của mỗi citation là số `[n]` tương ứng trong câu trả lời; lượt chạy cũ không có trường này thì phải ghi rõ giả định khi ghép.
4. Đếm `claims_total` và `claims_supported` theo [rubric.md](rubric.md).
5. Điền hai cột đó. Để trống cả hai cột nếu bỏ qua dòng (dòng trống được bỏ qua).
6. Lưu file ra ngoài thư mục kết quả đã công bố (ví dụ `labels-<người chấm>.csv`) và chạy lại với nhãn:
   `python -m app.evaluation.cli run ... --labels labels-<người chấm>.csv --resume-from <kết quả cũ>/observations.jsonl --output <đường dẫn mới khác>`.
   Hoặc tính lại chỉ số mà không gọi LLM: `python -m app.evaluation.cli score --observations <kết quả cũ>/observations.jsonl --labels labels-<người chấm>.csv --label-source human --output <đường dẫn mới khác>` (dùng `--label-source ai-proposed` nếu nhãn do AI đề xuất).

## 3. Định dạng file nhãn

```csv
case_id,claims_supported,claims_total
q-004,3,3
q-005,1,2
```

- `case_id` phải thuộc một câu trả lời `answered` trong lần chạy; nhãn của ca khác cohort hoặc không phải `answered` bị bỏ qua.
- `claims_total` ≥ 1 và `0 ≤ claims_supported ≤ claims_total`; số liệu sai làm lệnh dừng với lỗi rõ ràng.
- Mỗi `case_id` chỉ xuất hiện một lần.

## 4. Quy tắc dữ liệu

- Chỉ chấm dữ liệu tổng hợp của dataset này. Không đưa câu hỏi hay tài liệu thật của sinh viên/giảng viên vào quy trình.
- Không dán API key hay nội dung `.env` vào file nhãn, ghi chú hoặc báo cáo.
- Nhãn trong dataset (qrels, `expected_outcome`) là bản nháp do tác giả viết và đang chờ review. Nếu bạn thấy một nhãn sai, ghi vào `error_analysis.md` và báo người sở hữu dataset; đừng sửa file dataset (manifest sẽ từ chối vì hash không khớp).

## 5. Báo cáo kết quả chấm

Ghi vào phần "Human analysis" của `error_analysis.md`:

- Số câu đã chấm, số claim, `faithfulness`, độ phủ nhãn.
- Các ca claim không được hỗ trợ và nguyên nhân (model bịa, diễn đạt quá mạnh, citation trỏ sai chunk).
- Tỷ lệ đồng thuận nếu có hai người chấm (rubric mục 5).
