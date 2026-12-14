# Brainstorm phần 4 — Xem phản hồi và quyền chia sẻ của học viên

Ngày 13/12/2026 · Mốc PR 3 `c50c34c` · [Kết quả Scout](2026-12-13-frontend-feedback-review-scout.md) · [Bàn giao](../../handoffs/2026-12-13-frontend-feedback-review.md)

**Đang chờ duyệt hướng B.** Trong PR frontend, tách ba thao tác của học viên. Có thể thử đủ vòng chia sẻ và rút lại với dữ liệu mẫu trên máy. Trước khi cho phép chia sẻ dữ liệu thật, cần xử lý nguy cơ đưa nhận xét hoặc lý do cũ vào bản chia sẻ mà học viên chưa xem lại.

## 1. Vấn đề cần giải quyết

> PR 3 đã xong hãy tiếp tục 4. Nối feedback review và consent shareForReview.
> và hãy kiểm tra ram có tải được không và các service đã hoàn thiện chưa để bật lên cho mình test trực quan
>
> nhớ chạy phần 4 phải bắt đầu $scout trước

Học viên cần biết ai có thể xem phần nào của cuộc trò chuyện và có thể đổi ý. Giảng viên, chủ tổ chức và quản trị viên cần xem phản hồi đúng môn mình được phép truy cập. Điểm khó nhất là lúc mở lại một câu trả lời. Cả lịch sử lẫn kết quả ghi hiện đều thiếu trạng thái chia sẻ đã lưu.

Ví dụ, hôm qua học viên đã chia sẻ nhận xét “Ví dụ chưa rõ”. Hôm nay họ chỉ đổi mức đánh giá. Bản nháp khởi tạo ô đồng ý ở trạng thái bỏ chọn và nhận xét trống, rồi gửi cả hai giá trị. Chat sẽ rút chia sẻ và xóa nội dung cũ. Theo chiều ngược lại, một lần đồng ý chia sẻ có thể làm lộ nhận xét riêng tư từ hôm qua nếu hôm nay học viên để nguyên trường nhận xét. Hai trường hợp này cần hai cách xử lý khác nhau.

## 2. Mục tiêu và ngoài phạm vi

- **Đã xác nhận.** Nối luồng xem phản hồi và `shareForReview`, xác định điều kiện thử trực quan trên máy theo yêu cầu trên.
- **Đề xuất.** Tận dụng lịch sử hội thoại của học viên và workspace thật của PR 3. Cho phép xem theo quyền, tìm kiếm, xem chi tiết, lưu đánh giá, chủ động chia sẻ hoặc rút lại. Giữ giao diện demo độc lập.
- **Đề xuất ngoài phạm vi PR frontend.** Sinh câu trả lời mới, tải tệp nguồn, giao việc xử lý phản hồi, tra cứu danh tính, sửa dịch vụ khác hoặc triển khai môi trường chung. Nếu cần mở rộng Chat, giao phần hợp đồng cho nhóm Chat và xác nhận lại phạm vi.

## 3. Yêu cầu chức năng và phi chức năng

### Đã xác nhận từ yêu cầu, hợp đồng và mã hiện có

Các đường dẫn API công khai dưới đây dùng tiền tố `/api/v1`. Mốc đối chiếu là PR 3, trừ mục ghi rõ bản nháp.

| Mã | Ràng buộc | Bằng chứng trong kho |
| --- | --- | --- |
| F1 | Chủ hội thoại đọc danh sách và tin nhắn bằng `GET /conversations` và `GET /conversations/{conversationId}`, phân trang theo con trỏ. Chỉ gửi đánh giá cho câu trả lời của trợ lý thuộc chính mình. | `contracts/openapi/chat.yaml` dòng 337, 396, 942–960. `services/chat-service/app/services/{conversation_service,feedback_service}.py` |
| F2 | `POST /messages/{messageId}/feedback` yêu cầu `rating` là `positive` hoặc `negative`. `comment` tối đa 2.000 ký tự. Bỏ `shareForReview` giữ lựa chọn cũ, bản ghi mới mặc định riêng tư. `true` yêu cầu chia sẻ và `false` rút chia sẻ, xóa bản chụp. | `contracts/openapi/chat.yaml` dòng 499, 997–1011. `services/chat-service/app/repositories/mongodb/feedback_repository.py` dòng 44–97 |
| F3 | Chia sẻ cần quyền `feedback:write` hiện tại, hội thoại `course_only` đang hoạt động, đúng chủ sở hữu, tổ chức, môn và liên kết đến đúng câu hỏi. Tối đa 20 trích dẫn, từng nguồn phải là `official`. Chat xác minh khi ghi. | `services/chat-service/app/api/controllers/feedback_controller.py` dòng 29–48, 70–81 và kho dữ liệu ở F2 |
| F4 | Đọc danh sách, chi tiết và thống kê tại `/tenants/{tenantId}/feedback`, `/tenants/{tenantId}/feedback/{feedbackId}` và `/tenants/{tenantId}/feedback-summary`. Danh sách đã chứa số liệu và nội dung hỏi đáp. Chi tiết dùng cùng kiểu dữ liệu. | `contracts/openapi/chat.yaml` dòng 23, 105, 187. `services/chat-service/app/api/controllers/feedback_review_controller.py` dòng 110–146 |
| F5 | Chủ tổ chức, quản trị viên và giảng viên có tư cách thành viên hợp lệ chỉ được đọc các môn trong phạm vi hiện hành. Học viên không có quyền đọc danh sách quản trị. Chỉ trả mã học viên, bản chụp hỏi đáp, mô tả nguồn và thông tin phản hồi. | `docs/architecture/feedback-review-v1.md`, `services/tenant-service/services/reporting-authorization.service.ts` và `services/chat-service/app/services/feedback_review_service.py` |
| N1 | Trình duyệt gọi Kong bằng phiên cookie, gửi `X-Tenant-Id` đúng tổ chức. Khi ghi, gửi CSRF theo phiên và để trình duyệt đặt Origin. Không lưu thông tin xác thực vào localStorage. | `docs/documents/assignments/01-frontend-Thanh.md`, `services/chat-service/app/dependencies.py` dòng 69–136 và `apps/web/src/features/auth/model/authSession.ts` |
| N2 | Phản hồi API review dùng `no-store`. Chat kiểm tra lại quyền trước khi trả dữ liệu. `FEEDBACK_REVIEW_ENABLED` mặc định tắt và chỉ kiểm soát các API đọc review nêu ở F4. | `services/chat-service/app/core/config.py` và hai controller ở F3, F4 |

**Giới hạn hợp đồng ảnh hưởng trực tiếp tới thiết kế**

- `FeedbackResult` chỉ trả mã phản hồi, mã tin nhắn, đánh giá và thời điểm tạo. `ChatMessage` thiếu cả phản hồi đã lưu lẫn liên kết tới câu hỏi. Không thể dùng danh sách quản trị để suy ra lựa chọn cá nhân. Xem `contracts/openapi/chat.yaml` dòng 942–960 và 1036–1050.
- `feedback_service.py` giữ `comment` và `reason` cũ khi trường đó vắng mặt. Chuỗi rỗng có thể thay thế nhận xét cũ. `feedback_review_service.py` lấy đánh giá, lý do và nhận xét hiện hành cùng bản chụp hỏi đáp. Do đó khi một mục đang được chia sẻ, đổi nhận xét cũng đổi phần người duyệt đọc được. `FeedbackRequest` chính chưa khai báo `reason` dù handler Python hỗ trợ. Frontend không tự gửi trường này.
- Bản nháp `apps/web/src/features/feedback/components/AnswerFeedback.tsx` dòng 23–45 và `feedback/api/feedbackApi.ts` luôn gửi hai trường trên giao diện. Chữ “Đã chia sẻ” trong bản nháp dựa vào yêu cầu vừa gửi. Khi mở lại, không có bằng chứng cho biết trạng thái hiện tại.

### Đề xuất cho giao diện thật

**Học viên** chọn tổ chức và môn, mở hội thoại của mình, chọn câu trả lời rồi chọn mức đánh giá. Khi chưa đọc được lựa chọn cũ, hiển thị “Chưa biết trạng thái chia sẻ trước đây”. Mỗi lần gửi cần một hành động rõ ràng theo bảng sau.

| Hành động | Dữ liệu gửi ngoài `rating` | Thông tin trước khi gửi |
| --- | --- | --- |
| Chỉ lưu đánh giá | Bỏ hẳn `shareForReview` và `comment`. Nếu đang sửa nhận xét, yêu cầu chọn cách lưu nội dung hoặc hủy sửa. | Phản hồi mới sẽ riêng tư. Nếu từng chia sẻ và chưa rút, người duyệt sẽ thấy đánh giá mới. |
| Lưu riêng tư và rút chia sẻ nếu có | `shareForReview: false`. Chỉ gửi `comment` khi chủ động thay hoặc xóa. | Lần đọc tiếp theo sẽ không còn mục này. Việc rút không xóa phản hồi cá nhân hay thu hồi nội dung đã đọc. API hiện yêu cầu chọn lại đánh giá nếu chưa biết giá trị cũ. |
| Xem lại và chia sẻ | Chỉ gửi `shareForReview: true` sau xác nhận. Thay đổi nội dung sau xác nhận phải được xem lại. | Nêu môn, người có quyền xem, mã học viên, câu hỏi, câu trả lời, nguồn, đánh giá, lý do và nhận xét. Văn bản tự nhập có thể chứa thông tin nhận dạng. Chặn chia sẻ dữ liệu thật nếu chưa xác minh được nội dung cũ sẽ đi kèm. |

**Người duyệt** chọn tổ chức và môn được phép, áp dụng bộ lọc, đọc số liệu và mở từng mục. Dùng số liệu trong danh sách cho cùng bộ lọc. Khi mở chi tiết, đọc lại từ Chat để kiểm tra quyền và việc rút chia sẻ. Chỉ hiện nhãn nguồn lịch sử và số trang do API cung cấp. Hiển thị văn bản thuần, không tạo liên kết tải tệp. Không lưu câu hỏi, nhận xét hoặc bộ lọc nhạy cảm trong lịch sử điều hướng, bộ nhớ lâu dài hay nhật ký ứng dụng.

**Trạng thái chung** gồm tắt tính năng, đang tải, chưa có hội thoại, chưa có phản hồi, không có kết quả lọc, mất quyền, lỗi có thể thử lại, đang lưu, đã ghi nhận và chưa xác định kết quả ghi. Tách dữ liệu trong bộ nhớ theo tài khoản, tổ chức, môn, bộ lọc và đối tượng đang xem. Khi đổi phạm vi, đóng chi tiết, xóa dữ liệu cũ khỏi giao diện và bỏ qua kết quả đến muộn. Dùng nhãn rõ nghĩa, thông báo cho trình đọc màn hình và điều hướng đầy đủ bằng bàn phím.

### Giả định cần kiểm chứng

- Hai hội thoại mẫu cô lập có thể dùng để kiểm tra vòng ghi và đọc qua Kong mà không cần sinh câu trả lời mới. Scout mới xác minh đăng nhập và đọc lịch sử.
- Môi trường tích hợp sẽ có các route chọn tổ chức, môn, đọc lịch sử và ghi phản hồi tương thích. Hiện cấu hình local có bổ sung riêng, xem `docs/engineering/frontend-dashboard-documents.md` dòng 21–25 và mục 4 của Scout.

## 4. Các phương án và đánh đổi

Cả ba phương án dùng chung màn hình đọc theo quyền của PR 3 và API review của Chat. Khác biệt nằm ở cách học viên kiểm soát việc ghi.

- **A. Chọn lại mỗi lần.** Mỗi lần gửi phải chọn một trong hai cách lưu riêng tư hoặc chia sẻ. Không chọn sẵn ô nào. Mọi lần ghi đều truyền boolean.
- **B. Tách ba hành động theo hợp đồng hiện tại.** Dùng bảng ở mục 3. Cho phép thử thao tác chia sẻ trong môi trường cô lập có dữ liệu giả đã biết. Mặc định tắt khả năng gửi `true` ở môi trường dùng dữ liệu thật cho tới khi Chat bảo đảm nội dung chia sẻ. Các luồng đọc, chỉ đánh giá và rút chia sẻ có thể kiểm chứng độc lập.
- **C. Mở rộng hợp đồng Chat ngay trong phạm vi phần 4.** Đề nghị Chat trả cho chính chủ đánh giá, nhận xét, lý do, trạng thái chia sẻ, nội dung dự kiến chia sẻ và phiên bản. Khi ghi, kiểm tra phiên bản, xác nhận trạng thái đã lưu và hỗ trợ rút riêng mà không cần nhập lại đánh giá. Đây là đề xuất cần thống nhất với nhóm Chat, chưa có trong OpenAPI.

| Tiêu chí | A | B | C |
| --- | --- | --- | --- |
| Độ phức tạp | Thấp, hai lựa chọn | Vừa, phân biệt bỏ trường với thay đổi có chủ ý | Cao, thêm trạng thái đọc, ghi và xung đột |
| Bảo trì | Ít mã, dễ lẫn rút với sửa | Một quy tắc tạo dữ liệu gửi cho từng hành động | Đồng bộ phiên bản hợp đồng giữa Chat và web |
| Tương thích | Dùng API sẵn có, bỏ mất khả năng giữ nguyên | Khớp cả ba giá trị hợp đồng | Cần hợp đồng mở rộng và tương thích với client cũ |
| Riêng tư | Có thể rút ngoài ý muốn hoặc lộ nội dung cũ | Giữ lựa chọn khi chỉ đánh giá. Chia sẻ thật còn phụ thuộc Chat | Có thể xem trước và phát hiện thay đổi từ tab khác nếu Chat xác minh tại lúc ghi |
| Trải nghiệm và tiếp cận | Ít nút, phải quyết định lại mỗi lần | Ba nhãn hành động rõ ràng, chưa biết trạng thái cũ | Đọc được lựa chọn cũ, cần xử lý tải và xung đột |
| Hiệu năng | Một lần ghi | Một lần ghi, không dò trạng thái từ danh sách quản trị | Tăng lượng dữ liệu lịch sử hoặc cần đọc thêm khi mở biểu mẫu |
| Chi phí | Thấp nhất | Vừa, kiểm thử từng loại yêu cầu và môi trường | Cao nhất, cần phối hợp Chat, hợp đồng và kiểm thử liên dịch vụ |
| Rủi ro triển khai | Cao khi sửa mục cũ | Có thể bật sai môi trường hoặc gửi lại dữ liệu cũ nếu thiếu kiểm thử | Phụ thuộc tiến độ Chat và kiểm tra nhất quán lúc ghi |

## 5. Khuyến nghị

**Chọn B cho PR frontend và buổi thử trên máy.** Đây là cách đơn giản nhất để giữ nguyên lựa chọn khi chỉ sửa đánh giá, đồng thời kiểm chứng được ba loại yêu cầu trên API hiện tại. A chỉ phù hợp nếu sản phẩm chủ đích yêu cầu chọn lại quyền chia sẻ sau mọi lần sửa và đã kiểm soát được nội dung cũ. Chọn C nếu mục tiêu nghiệm thu ngay đợt này gồm chia sẻ dữ liệu thật, hiển thị trạng thái sau tải lại hoặc rút độc lập với đánh giá.

**Điều kiện đề xuất trước khi mở chia sẻ thật.** Nhóm Chat cần bảo đảm người gửi biết và xác nhận đúng nội dung được chia sẻ. Có thể trả bản xem trước cho chính chủ và kiểm tra phiên bản khi ghi, hoặc bảo đảm server loại mọi nhận xét và lý do chưa được đồng ý khỏi bản chia sẻ. Cần kiểm chứng cả trường hợp hai tab cùng sửa. Tắt nút trên web chỉ giới hạn luồng giao diện. Cờ đọc review của Chat không chặn thao tác ghi. Không dùng cờ frontend làm cơ chế phân quyền.

**Điều kiện môi trường.** Nhóm Tenant và Gateway cần cung cấp các route công khai còn thiếu ở mốc PR 3. Nhóm Chat xác nhận quyền đọc, quyền ghi, điều kiện nguồn và cấu hình sẵn sàng của dịch vụ. Nhóm frontend kiểm tra qua Kong với tài khoản mẫu từng vai trò. Kết quả dùng route local phải ghi rõ phạm vi. Không suy ra khả năng phục vụ tải AI từ số đo khi chỉ mở trang và xem lịch sử.

## 6. Trường hợp biên và lỗi

| Tình huống | Hành vi đề xuất |
| --- | --- |
| Không có đánh giá, nhận xét quá dài, chuỗi trống | Chặn dữ liệu sai trước khi gửi. Không coi ô trống chưa sửa là yêu cầu xóa. Cho phép xóa khi người dùng chọn rõ. |
| Hội thoại cá nhân, kết hợp, thiếu môn, nguồn lạ hoặc quá 20 nguồn | Không đề nghị chia sẻ. Vẫn cho lưu riêng tư nếu được phép. Không tự dựng cặp hỏi đáp theo thứ tự. Không có trích dẫn không tự động chứng minh đủ điều kiện. |
| Mục cũ thiếu liên kết hoặc mất quyền trong lúc gửi | Nếu Chat từ chối, giải thích ngắn gọn và giữ nội dung sửa trong đúng phạm vi. Không tự gửi lại với `false`. |
| Gửi hai lần, hai tab, mất mạng sau POST | Chặn nhấp lặp trong lúc chờ. Không tự thử lại. Nếu không có xác nhận, báo chưa rõ kết quả. B không phát hiện được xung đột ghi giữa hai tab. |
| Đổi tài khoản, tổ chức, môn, hội thoại hoặc bộ lọc | Hủy đọc cũ hoặc bỏ kết quả đến trễ. Không chuyển biểu mẫu và thông báo sang đối tượng khác. Không giả định đổi trang sẽ hoàn tác POST. |
| Phiên hoặc quyền thay đổi | `401 SESSION_INVALID` yêu cầu kiểm tra lại phiên một lần. `403 FEATURE_DISABLED` khác với thiếu quyền. Khi bị từ chối hoặc chi tiết trả 404, ẩn dữ liệu cũ và làm mới danh sách nếu còn quyền. |
| Giới hạn lưu lượng, dịch vụ lỗi hoặc dữ liệu sai cấu trúc | Tôn trọng `Retry-After` khi có 429. Với 503/504 cho thử lại thao tác đọc. Không đăng xuất vì lỗi phụ thuộc, không thay dữ liệu thiếu bằng số 0 hoặc dữ liệu demo. |
| Tìm kiếm và phân trang | `q` và `student` tối đa 100 ký tự mỗi trường. Ngày có múi giờ, tính từ đầu khoảng đến trước cuối khoảng theo `createdAt`. `page` từ 1 đến 10.000, `pageSize` từ 1 đến 100. Đổi bộ lọc về trang 1. Xử lý trang trống sau khi rút. |
| Danh sách lớn, văn bản dài hoặc nguồn thiếu | Đọc theo trang và chỉ giữ trường cần thiết. Danh sách đã truyền cả hỏi đáp qua mạng. Hỗ trợ câu hỏi 8.000 và câu trả lời 16.000 ký tự, tên nguồn dài, thiếu ngày và tỷ lệ trống. |

## 7. Tiêu chí nghiệm thu đề xuất cho B

Các mục dưới đây là tiêu chí để kiểm tra sau khi duyệt và triển khai. Chưa có kết luận đạt cho phần 4.

| Mã | Quan sát cần đạt | Cách kiểm chứng |
| --- | --- | --- |
| AC01 | Tắt tính năng, dùng demo hoặc chưa đăng nhập không phát sinh yêu cầu phản hồi thật. Môi trường dùng dữ liệu thật chưa đủ điều kiện không phát `true`. | Theo dõi yêu cầu mạng theo từng cấu hình và tuyến. |
| AC02 | Học viên chỉ thấy hội thoại của mình, có thể tải thêm, chỉ đánh giá tin nhắn trợ lý. Học viên không xem được trang quản trị. | Tài khoản mẫu, hai trang lịch sử, dữ liệu trống và vai trò khác nhau. |
| AC03 | Bỏ trống đánh giá hoặc nhập quá 2.000 ký tự không gửi. Nhận xét đúng 2.000 ký tự hợp lệ. | Kiểm thử biểu mẫu và dữ liệu gửi tại hai biên. |
| AC04 | Mở lại mục đã chia sẻ, chỉ sửa đánh giá thì POST chỉ có `rating`. Nhận xét cũ còn nguyên và mức đánh giá mới xuất hiện khi đọc lại. Mục mới chỉ gửi đánh giá vẫn riêng tư. | So sánh dữ liệu gửi và kết quả đọc ở phiên người duyệt. |
| AC05 | Chỉ xác nhận rõ trên mẫu hợp lệ mới gửi `true`. Hủy xác nhận hoặc sửa sau khi xác nhận không gửi. Hiển thị các loại nội dung đi kèm và người được xem. | Kiểm tra giao diện, yêu cầu và chi tiết bằng hai phiên riêng. |
| AC06 | Gửi `false` trên mục đã chia sẻ làm mục biến mất khỏi lần đọc danh sách và thống kê tiếp theo, chi tiết trả 404. Không xóa nhận xét nếu không yêu cầu. | Thử vòng chia sẻ, rút và đọc lại qua Kong trên dữ liệu mẫu. Kiểm tra riêng trường hợp chủ động xóa. |
| AC07 | Không tự gửi `true` với hội thoại cá nhân, kết hợp, nguồn không hợp lệ hoặc quá giới hạn. Chat từ chối cặp hỏi đáp không xác minh được. Không phát sinh POST thay thế. | Mẫu kiểm thử cho từng phạm vi, 20 và 21 nguồn, dữ liệu cũ và lỗi xác minh. |
| AC08 | Người duyệt chỉ thấy đúng môn. Lọc theo môn, từ khóa, mã học viên, đánh giá và thời gian cho số liệu đúng. Trang trống và tỷ lệ chưa có dữ liệu được phân biệt. | Đối chiếu hai môn và các trang, biên ngày, bộ lọc sai, số lần gọi danh sách và thống kê. |
| AC09 | Mở chi tiết đọc mới đúng mã phản hồi và môn. Mất quyền hoặc rút giữa hai lần đọc sẽ không hiện dữ liệu từ danh sách thay cho chi tiết. | Đổi quyền hoặc rút trước khi mở, thử dữ liệu sai mã và lỗi 403/404. |
| AC10 | Chuyển tài khoản, tổ chức, môn hoặc hội thoại khi chờ không làm hiện kết quả của phạm vi cũ. | Trì hoãn phản hồi đọc và ghi, trả kết quả sai thứ tự. |
| AC11 | Chỉ gọi đường dẫn công khai qua Kong, đúng tenant và phiên. Thiếu CSRF phải ngăn ghi. Không lộ nội dung trong lưu trữ lâu dài hoặc nhật ký frontend. | Kiểm tra đường dẫn, tiêu đề đã che thông tin nhạy cảm và bộ nhớ trình duyệt. |
| AC12 | Phân biệt phiên hết hạn, tắt review, thiếu quyền, 429, 503/504 và lỗi dữ liệu. Nhấp đôi chỉ ghi một lần. Mất kết nối khi ghi không báo thành công hoặc tự gửi lại. | Mô phỏng từng lỗi, đếm yêu cầu và kiểm tra thông báo. |
| AC13 | Chỉ hiển thị mã học viên và nguồn lịch sử, không dựng danh tính hay liên kết tải. Văn bản giống HTML hiển thị nguyên văn. | Dữ liệu mẫu có chuỗi đánh dấu, thiếu nguồn, nhãn dài và ngày trống. |
| AC14 | Ở độ rộng 390, 768 và 1.440 px có thể đọc nội dung dài và dùng đủ thao tác. Tab đi đúng thứ tự, Escape đóng hộp thoại, tiêu điểm trở về nút mở. Thông báo lỗi và kết quả đọc được bằng công nghệ hỗ trợ. | Kiểm tra bàn phím, tên truy cập, thông báo và bố cục ở từng kích thước. |
| AC15 | Ghi rõ phần nào đã chạy qua Kong local, phần nào dùng mô phỏng và phần nào chưa thử được. Có số đo RAM, trạng thái dịch vụ và kết quả riêng của vòng ghi, xem, rút. | Đối chiếu kiểm tra sức khỏe, tài nguyên và phiên trình duyệt dùng dữ liệu mẫu. |

## 8. Quyết định còn mở

**Người dùng chọn phạm vi phần 4.** Đề xuất B nếu ưu tiên thử trực quan ngay trên máy và giữ PR này ở frontend. Chọn C nếu cần xử lý đầy đủ trạng thái đã lưu và chia sẻ thật ngay trong phần 4, vì cần phối hợp thêm với Chat. Có thể điều chỉnh yêu cầu hoặc quay lại Scout nếu có hợp đồng mới. Chỉ chuyển sang `$plan` sau khi người dùng duyệt hướng.
