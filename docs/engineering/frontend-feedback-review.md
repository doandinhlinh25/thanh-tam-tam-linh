# Thử phản hồi học tập trên máy phát triển

## Thử bằng hai phiên

1. Mở [trang đăng nhập local](http://localhost:5174/login) trong hai cửa sổ dùng hai phiên cookie độc lập, chẳng hạn một cửa sổ thường và một cửa sổ riêng tư. Dùng tài khoản mẫu học viên ở cửa sổ thứ nhất, giảng viên ở cửa sổ thứ hai. Chọn **Mở phản hồi**, chọn cùng tổ chức và môn học ở cả hai bên. Nếu vừa cập nhật bản build, tải lại trang.
2. Học viên chọn hội thoại mẫu và mức đánh giá. **Chỉ lưu đánh giá** giữ nhận xét và quyền chia sẻ hiện có. Một phản hồi mới chưa chia sẻ sẽ không xuất hiện ở phía giảng viên. Nếu đang sửa nhận xét, chọn cách lưu có nhận xét hoặc hủy thay đổi.
3. Dùng nhận xét giả. Chọn **Xem lại và chia sẻ**, kiểm tra câu hỏi, câu trả lời, môn, nguồn, nội dung đi kèm rồi chọn **Đồng ý chia sẻ**. Giảng viên chọn **Làm mới** và mở chi tiết. Khi chưa có lượt chia sẻ phù hợp, danh sách có thể trống.
4. Học viên mở lại hội thoại, đổi mức, chọn **Chỉ lưu đánh giá**. Giảng viên làm mới và đối chiếu mức mới cùng nhận xét cũ.
5. Học viên chọn mức đánh giá và **Lưu riêng tư và rút chia sẻ nếu có**. Giảng viên mở lại chi tiết cũ hoặc làm mới danh sách. Lần đọc mới sẽ không có mục đã rút. Việc rút không xóa phản hồi của học viên và không thu hồi nội dung người khác đã đọc. Chỉ đánh dấu xóa nhận xét khi muốn xóa thực sự.

Mỗi lần ghi đều cần mức đánh giá. Hệ thống không đọc được trạng thái chia sẻ trước đây từ lịch sử. Thông báo lưu chỉ xác nhận thao tác vừa gửi. Nếu mất kết nối giữa chừng, kết quả ghi có thể chưa xác định. Giao diện không tự gửi lại.

Trong cùng một tab, mở **Tài khoản → Xem bản demo**, dùng nút Quay lại rồi chọn **Mở phản hồi** và cùng tổ chức. Nếu vẫn đang lưu, câu trả lời đó sẽ bị khóa cho đến khi thao tác kết thúc. Bạn vẫn có thể đánh giá câu trả lời khác. Nhấp đúp vào nút chỉ lưu hoặc rút chia sẻ chỉ gửi một lần.

Khi dịch vụ trả HTTP 429 kèm thời hạn chờ hợp lệ, giao diện giữ thời hạn cho từng yêu cầu ghi, tải danh sách và mở chi tiết, kể cả khi đi qua demo. Hết hạn, chủ động bấm thử lại. Khóa ghi và thời hạn tách theo tài khoản, tổ chức và yêu cầu trong bộ nhớ của trang. Tải lại toàn bộ trang hoặc dùng nhiều tab vẫn có thể gây xung đột.

Để thử bằng bàn phím, dùng Enter trên từng nút lưu trực tiếp. Với **Xem lại và chia sẻ**, dùng Tab tới **Đồng ý chia sẻ** rồi nhấn Enter. Tiêu điểm chuyển đến thông báo đang lưu, sau đó về nút đã dùng khi thành công nếu bạn chưa chuyển sang điều khiển khác. Nếu ghi thất bại, kiểm tra thông báo lỗi và bản nháp.

Khi lọc danh sách giảng viên, nhập năm có bốn chữ số. Ngày cuối được tính hết ngày theo múi giờ trình duyệt. Nếu khoảng ngày bị đảo hoặc mốc thời gian sau khi chuyển sang UTC vượt năm 0001–9999, giao diện báo lỗi tại trường ngày và khóa **Áp dụng**. Sửa ngày hoặc **Xóa bộ lọc** để tiếp tục.

## Cấu hình và hợp đồng

- Mặc định tắt. Khi build cho môi trường đã có các route công khai, bật `VITE_REAL_AUTH_ENABLED`, `VITE_DOCUMENT_READS_ENABLED` và `VITE_FEEDBACK_REVIEW_ENABLED`. Biến Vite được đưa vào tài nguyên web khi build. Giữ `VITE_FEEDBACK_SAMPLE_TURNS` trống ở mọi môi trường dùng chung. Không đưa bí mật vào biến Vite.
- Chỉ với dữ liệu giả cô lập, xác minh web chạy trên loopback, proxy cùng origin đi tới đúng Kong local và Chat có `FEEDBACK_REVIEW_ENABLED` để đọc. Đối chiếu các mã từ dữ liệu mẫu với cặp hỏi đáp có liên kết đã biết. Đặt `VITE_FEEDBACK_SAMPLE_TURNS` lúc build bằng một mảng JSON gồm các đối tượng có đúng năm khóa `tenantId`, `courseId`, `conversationId`, `questionId`, `answerId`. Hai mã đầu có 24 chữ số hex thường. Mã tin nhắn cần duy nhất. Thiếu ánh xạ, sai phạm vi, thiếu tin nhắn trên trang hiện tại hoặc nguồn không hợp lệ thì không có thao tác chia sẻ.
- Trên máy đã chuẩn bị cho PR 4, tệp local `.test-data/pr4/seed.cjs` xác định cặp mẫu. Web của nhóm `minhtam-pr4` đọc trực tiếp `apps/web/dist`. Từ `apps/web`, chạy `npm run build -- --outDir ../../.test-data/pr4/build-sample` với các biến local ở trên. Kiểm tra kết quả, sao lưu `dist`, chép tài nguyên mới rồi thay `index.html` cuối cùng. Không thay cả thư mục đang được gắn. Các tệp local không thuộc Git.
- Để ngừng chia sẻ mẫu, bỏ danh sách mẫu rồi build lại. Để tắt cả trang, tắt `VITE_FEEDBACK_REVIEW_ENABLED` và build lại. Có thể khôi phục bản web đã kiểm tra bằng tài nguyên và trang chỉ mục đã sao lưu. Không dùng lại bản nháp tự gửi `false`. Thay giao diện không hoàn tác POST.

Mọi đường dẫn dưới đây đi qua Kong với tiền tố `/api/v1`. Xem [hợp đồng Chat](../../contracts/openapi/chat.yaml) và [quy tắc đọc](../architecture/feedback-review-v1.md).

| Giao diện | Yêu cầu | Hành vi |
| --- | --- | --- |
| Chọn phạm vi | `GET /tenants`, `GET /tenants/{tenantId}/courses` | Dùng các trang được cấp quyền của workspace. |
| Hội thoại của học viên | `GET /conversations` và `GET /conversations/{conversationId}` | Dùng `course_id` khi chọn môn, con trỏ riêng từng danh sách và 20 mục mỗi trang. |
| Đánh giá câu trả lời | `POST /messages/{messageId}/feedback` | Cookie, tenant, Origin và CSRF. `rating` bắt buộc. Bỏ `shareForReview` để giữ, `false` để rút, `true` để chia sẻ mẫu sau xác nhận. Bỏ `comment` để giữ, chuỗi rỗng để xóa. |
| Xem phản hồi | `GET /tenants/{tenantId}/feedback` | 10 mục mỗi trang, số liệu cùng bộ lọc. Khoảng ngày tính theo thời gian tạo và múi giờ của trình duyệt, đến trước đầu ngày tiếp theo. |
| Mở chi tiết | `GET /tenants/{tenantId}/feedback/{feedbackId}` | Đọc mới theo quyền hiện tại. Mã học viên, nhãn nguồn và số trang chỉ mô tả lần trả lời đã chia sẻ. |

## Điều kiện tích hợp

Cấu hình Kong tại mốc PR 3 còn thiếu route chọn phạm vi, lịch sử và gửi phản hồi. Môi trường thử bổ sung route riêng. Nhóm Tenant và Gateway cần xác nhận các route chung. Chat phải kiểm tra liên kết, quyền, nguồn và chủ sở hữu khi ghi. Cờ đọc và giới hạn phía giao diện không thay thế phân quyền server. Trước khi mở chia sẻ thật, nhóm Chat cần bảo đảm học viên xác nhận đúng phần được chia sẻ, kể cả nhận xét và lý do cũ. Không dùng thông tin người thật để thử.

## Kiểm tra

Chạy từ `apps/web`. Bộ Playwright workspace dùng phản hồi mô phỏng. Cần thêm vòng thử hai phiên qua Kong để xác nhận dữ liệu thực tế của môi trường local.

```bash
npm run typecheck
npm test -- --run
npm run test:e2e
npm run test:e2e -- --config playwright.auth.config.ts
npm run test:e2e -- --config playwright.workspace.config.ts
npm run build -- --outDir ../../.test-data/pr4/build-check
```
