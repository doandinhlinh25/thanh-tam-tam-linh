# D03 — PDF extraction

## Điều kiện bắt đầu

Chỉ bắt đầu sau D02 được duyệt và có `APPROVED: D03` trong chuỗi tuần tự. Đọc MASTER-RULES. Xác nhận phạm vi/file được phép sửa và SHA hiện hành.

## Thực hiện

Triển khai hoặc hoàn thiện extraction theo kiến trúc hiện có, cho tài liệu PDF. Bảo toàn thứ tự nội dung, tiếng Việt/Unicode, page boundaries và thông tin trang cần cho `pageFrom/pageTo`. Xử lý file rỗng, PDF hỏng, không có text layer, trang trống và lỗi thư viện theo hành vi đã được contract duyệt. OCR chỉ làm nếu phạm vi được duyệt; nếu chưa có, đánh dấu giới hạn rõ ràng. Không nuốt lỗi im lặng, không làm lộ nội dung/secret trong log.

## Tiêu chí hoàn tất

Test phù hợp cho PDF text-layer và lỗi; kết quả extraction giữ được số trang; API pipeline có thể phân biệt lỗi/không hỗ trợ; không thay đổi contract chưa duyệt. Báo cáo file thay đổi, lý do, lệnh kiểm chứng/kết quả, giới hạn và SHA. Không bắt đầu D04.

## Gate COOK

Kết thúc `D03: PASS` hoặc `D03: BLOCKED/FAIL`; cập nhật tracker và chờ `APPROVED: D03` trước D04.

