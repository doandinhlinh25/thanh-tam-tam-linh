# Faithfulness Variant A — so nhãn người chấm độc lập với nhãn AI

**Trạng thái:** một người chấm độc lập, chưa xem nhãn AI, đã chấm lại 56 claim của gói [2026-12-17/faithfulness-independent-review](../../2026-12-17/faithfulness-independent-review/). Tam (Người 4) nhận lại file ngày 2026-12-18. Tên người chấm chưa được ghi.

## Nguồn

- Nhãn người chấm: [grading_sheet-nguoi-cham-doc-lap.csv](grading_sheet-nguoi-cham-doc-lap.csv). Sáu cột đầu giữ nguyên như `grading_sheet.csv` của gói, chỉ có `supported` và `note` được điền.
- Nhãn AI: [claim_review.json](../../2026-12-16/faithfulness-review/claim_review.json) (Codex, một lượt, 54/56).
- Cả hai dùng đúng cách tách claim và cách ghép `[n]` với chunk như nhau, nên so được theo từng claim.

## Kết quả

| Chỉ số | Giá trị |
| --- | ---: |
| Faithfulness theo người chấm | 53/56 = 94,64% |
| Faithfulness theo AI | 54/56 = 96,43% |
| Đồng thuận theo claim | 55/56 = 98,21% |
| Cohen's kappa | 0,791 |

Bảng chéo (hàng: AI, cột: người chấm):

| | Người = 1 | Người = 0 |
| --- | ---: | ---: |
| AI = 1 | 53 | 1 |
| AI = 0 | 0 | 2 |

Kappa thấp hơn nhiều so với tỷ lệ đồng thuận vì hầu hết claim đều là `1`, nên xác suất trùng ngẫu nhiên cao (p_e ≈ 0,915) và một claim lệch đã kéo kappa xuống rõ.

Theo cohort, chỉ calibration thay đổi: 7/7 (AI) thành 6/7 (người chấm). Test 25/25, development 19/21 và hard 3/3 giữ nguyên.

## Claim lệch

| Ca | Claim | Evidence | AI | Người | Lý do |
| --- | --- | --- | ---: | ---: | --- |
| q-001 | 4. "Các cơ chế đó giúp kiểm thử component dễ hơn." | [7] c-a1-arch-01 | 1 | 0 | AI: suy ra trực tiếp từ việc dependency tường minh và caller cấp được test double. Người chấm: chunk chỉ nói cho phép cấp test double, không nói thẳng là giúp kiểm thử dễ hơn. |

Mục 2 của rubric quy định claim không có trực tiếp trong chunk thì không supported, và khi phân vân thì chọn không supported. Câu hỏi q-001 có hỏi "vì sao giúp kiểm thử dễ hơn", nhưng rubric không tính tiền đề của câu hỏi là evidence. Vì vậy nhãn `0` của người chấm khớp với rubric hơn. Nhãn này chưa được Người 4 quyết định giữ hay sửa trong `claim_review.json`.

## Các claim cùng chấm `0`

- **q-007 claim 1:** dịch "functional requirement" thành "yêu cầu phi chức năng", sai thuật ngữ.
- **q-017 claim 1:** bỏ từ rào đón "can" của evidence.

Cả hai trùng với hai ca Người 4 đã xác nhận ngày 2026-12-16.

## Chưa làm

- Chưa chạy `app.evaluation.cli score --label-source human` vì `observations.jsonl` của gói 2026-12-14 (SHA-256 `12e9db89…`) không nằm trong repo. Các số ở trên được tính trực tiếp từ hai bộ nhãn theo claim.
- Mới có một người chấm độc lập. Mục 5 của rubric chỉ đòi tỷ lệ đồng thuận giữa hai người chấm, nên kết quả này đủ cho bước hiệu chuẩn nhưng chưa phải đồng thuận nhiều người.
