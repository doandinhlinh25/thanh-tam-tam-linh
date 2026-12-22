# Quyết định nhãn F · 22/12/2026

## Sáu câu test

[Phiếu đối chiếu](linh-test-review.csv) giữ nguyên điểm và hard negative từ
[phiếu AI độc lập](../linh-e1-blind-ai.csv) ngày 21/12, tạo trước khi đọc nhãn của Tâm.
Ngày 22/12 chạy lại `python -X utf8 -m evaluation.review_sheet`, chỉ lấy split test,
ghép bằng query_id và corpus_id, bổ sung trang và lý do sau khi đối chiếu. Đây là
chấm bằng AI. Không ghi tên Linh làm người chấm tay và không tính bản bổ sung
là người chấm thứ hai.

- 60/60 cặp hợp lệ, 10 đoạn mỗi câu. vi-009, vi-012, vi-015, vi-018 có đáp án.
  vi-010 và vi-020 thiếu số liệu định lượng được hỏi.
- Đối chiếu qrels v0.2 cho kết quả trùng 50/60 điểm, 59/60 ở ngưỡng grade >= 2
  và 52/60 nhãn hard negative. Chỉ vi-012 với c-b1-test-05 đổi phía ở ngưỡng 2.
- Quyết định cho đợt nhãn tiếp theo là 1 cho vi-012/test-05 vì tháp kiểm thử có
  nhắc kiểm thử tích hợp nhưng không cho biết nó phát hiện lỗi tại giao diện.
  Giữ điểm v0.2 cho chín cặp còn lại lệch một bậc 0/1, và giữ trường hard negative
  của v0.2. Bảng CSV lưu hai bên trước phân xử để kiểm toán.

## Chốt q-013

**Chọn scenario_application, bỏ multi_evidence khi phát hành bản nhãn kế tiếp.**
Câu này thuộc development. Một đoạn c-b1-test-04 trang 4 đã đủ cả hai ý,
gồm thử truy cập chéo tenant và khẳng định không có bản ghi trái quyền nào được trả.
Chốt grade 3 cho test-04. Đoạn test-05 trang 5 mô tả tháp kiểm thử, không phải bằng
chứng cho cách ly tenant, chốt 0 thay vì 2. Giữ nguyên các cặp còn lại.
Không sửa byte của v0.2 vì các báo cáo A/B/C đã ghim fingerprint và cần tái lập.
Các quyết định trên chưa được tính vào số liệu v0.2 và chưa phát hành v0.3.
