# D04 — Chunking và metadata

## Điều kiện bắt đầu

Chỉ sau `APPROVED: D03`, và prompt D03 đã kết thúc. Không chạy task hay test khác song song.

## Thực hiện

Theo contract và tokenizer/giới hạn model đã được duyệt, chia nội dung extraction thành chunk có quy tắc tái lập. Ưu tiên ranh giới đoạn/tiêu đề khi khả thi; bảo toàn page range, document ID/version, tenant/course và các metadata cần thiết. Tạo chunk ID ổn định trong cùng input/version hoặc ghi rõ quy tắc ID. Chống chunk rỗng/trùng và xử lý tài liệu ngắn.

512 tokens/64 overlap là ví dụ cần benchmark/duyệt, không mặc định áp dụng. Không đưa metadata ACL từ nguồn không đáng tin vào thành quyền có thẩm quyền.

## Tiêu chí/gate

Có kiểm chứng page mapping, metadata, tính ổn định, boundary, input rỗng/ngắn và cấu hình theo contract. Báo cáo diff/test/kết quả/SHA. Kết thúc `D04: PASS` hoặc `BLOCKED/FAIL`; chờ `APPROVED: D04` trước D05.

