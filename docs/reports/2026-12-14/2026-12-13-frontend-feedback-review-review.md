# Review PR 4 — Feedback review và consent shareForReview

**Ngày — 14/12/2026**

**Quyết định — APPROVE**

**Mã công việc — 2026-12-13-frontend-feedback-review**

## Tóm tắt

Đã tự đọc diff PR 4 so với mốc c50c34c3ebc41ef3e3e0e604ccc83df4e995ecca, gồm phần sửa tracked, tệp frontend mới và tài liệu. Phạm vi khớp T1–T8 của kế hoạch B. Không thấy thay đổi backend, hợp đồng, migration, dependency hay cấu hình Gateway dùng chung. Các lỗi R5–R10 từ vòng trước có xử lý tương ứng trong mã và hồi quy Playwright.

Không thấy lỗi Critical hoặc High chưa xử lý. Lượt Review đã bổ sung xác minh AC04 qua hai phiên Kong sau khi reload. Thao tác chỉ đổi rating đã giữ nguyên feedback ID, comment và khả năng hiển thị theo consent cũ. Mẫu sau đó được rút và khôi phục về riêng tư. Báo cáo Test được cập nhật thành PASS với bằng chứng trong ac04-review-check.log. Quyết định cuối là APPROVE.

## Phát hiện

### M1 — Medium — Concern — Đã đóng trong Review

**Vị trí** — AC04 trong báo cáo Test; kịch bản local-review.sh; payload rating tại apps/web/src/features/feedback/api/feedbackApi.ts:71–96.

**Ban đầu** — Unit/API và fixture đã kiểm tra payload chỉ gồm rating. Vòng Kong cuối của Test ban đầu chỉ chia sẻ rồi rút, chưa reload học viên và xác nhận trên phiên người duyệt rằng comment và consent cũ được giữ.

**Xác minh bổ sung** — Trong lượt Review, cùng build được kiểm tra bằng hai phiên Chromium qua Kong. Sau khi chia sẻ comment, học viên tải lại trang rồi chỉ đổi rating. POST trả 200 với body chỉ có rating. Giảng viên đọc lại cùng feedback ID ở rating mới, cùng comment cũ và mục tiếp tục hiển thị theo consent. Học viên sau đó xóa comment và rút chia sẻ. Danh sách mới có tổng 0, detail cũ trả 404. Có đúng ba POST feedback, không có ghi ngoài dự kiến, mẫu được khôi phục riêng tư. Nhật ký tại .test-data/pr4/test-2026-12-14-feedback/ac04-review-check.log.

**Kết luận** — Khoảng trống xác minh đã đóng. Không còn khuyến nghị chặn liên quan AC04.

### S1 — Low — Suggestion — Có thể kiểm tra tính nhất quán của tỷ lệ thống kê

**Vị trí** — apps/web/src/features/feedback/api/feedbackApi.ts:86–96.

**Phát hiện** — Bộ giải mã kiểm tra tổng tích cực/cần cải thiện, miền của positiveRate và null, nhưng chưa kiểm tra positiveRate bằng positive / total, hoặc null khi total bằng 0. API Chat hiện tính tỷ lệ từ cùng bộ đếm nên phản hồi chuẩn là nhất quán.

**Ảnh hưởng** — Nếu có phản hồi API sai định dạng nhưng các trường vẫn nằm trong miền hợp lệ, trang có thể hiển thị phần trăm lệch với số lượng, hoặc hiện 0% cho danh sách rỗng. Chưa có bằng chứng dịch vụ hiện tại tạo ra phản hồi như vậy.

**Khuyến nghị** — Cân nhắc dùng phép kiểm tra nhất quán giống apps/web/src/features/workspace/api/workspaceApi.ts:76–79 và thêm ca với tỷ lệ sai nhưng nằm trong khoảng 0–1. Đây là đề xuất chất lượng dữ liệu, không chặn quyết định.

## Đối chiếu tiêu chí

| AC | Kết quả Review | Bằng chứng |
| --- | --- | --- |
| AC01 | Đạt | Ba cờ, demo, ẩn danh, loopback, origin và ánh xạ lượt mẫu được kiểm tra trong workspaceConfig và feedbackIntent. Build mặc định không chứa mapping. |
| AC02 | Đạt | WorkspacePage chọn luồng theo membership đã giải mã. Lịch sử học viên có phân trang và biểu mẫu chỉ gắn vào câu trả lời trợ lý. Chat xác minh chủ sở hữu. |
| AC03 | Đạt | buildFeedbackRequest bắt buộc rating, giới hạn nhận xét theo điểm mã Unicode và chỉ gửi chỉnh sửa được chọn. Vitest xác minh biên. |
| AC04 | Đạt | Kiểm tra bổ sung hai phiên qua Kong sau reload. POST chỉ rating; feedback ID, comment cũ và hiển thị theo consent được giữ. Sau khi rút, danh sách 0, detail cũ 404. |
| AC05 | Đạt | Gửi share yêu cầu preview của lượt mẫu đúng liên kết. Hủy hoặc sửa làm hết xác nhận. E2E xác minh keyboard và payload. |
| AC06 | Đạt | Gửi false bỏ snapshot chia sẻ. Luồng Kong xác minh danh sách mới rỗng và detail cũ 404. Omission/clear của comment có unit test riêng. |
| AC07 | Đạt | UI chỉ mở share cho turn mẫu course_only hợp lệ và nguồn official trong giới hạn. Chat giữ quyền quyết định cuối. Integration Chat chạy trong môi trường tạm. |
| AC08 | Đạt | ReviewPage phân trang, lọc theo môn, rating, ngày và tìm kiếm. API xác minh tổng, page và positiveRate trong miền. Lỗi thống kê nêu ở S1. |
| AC09 | Đạt | Detail được đọc mới, mã và môn được đối chiếu. Lỗi quyền/rút làm ẩn dữ liệu cũ. E2E và Kong kiểm tra 403/404 và 404 sau rút. |
| AC10 | Đạt | Query key chứa user/tenant/course/phạm vi. Yêu cầu cũ bị hủy hoặc không được áp dụng sau khi chuyển. Khóa write giữ qua đổi hội thoại và demo. |
| AC11 | Đạt trong môi trường thử | Tầng HTTP giới hạn gateway, dùng cookie/no-store, X-Tenant-Id và CSRF. Log Kong xác nhận Origin và header, không có dữ liệu mẫu trong URL/storage/console. |
| AC12 | Đạt | Pending lock tồn tại qua remount, cooldown giữ theo endpoint, nhấp đúp không tạo POST thứ hai, không tự phát lại khi kết quả chưa rõ. E2E bao phủ các hồi quy R5–R9. |
| AC13 | Đạt | Q/A, nguồn, mã học viên và nhận xét render dạng text. Không tạo liên kết tải. Fixture kiểm tra markup và nội dung dài. |
| AC14 | Đạt với giới hạn | Keyboard, focus, trạng thái, contrast và ba kích thước được kiểm tra. Log Orca có trong Cook cuối, chưa xác nhận âm thanh trực tiếp trong Test. |
| AC15 | Đạt | Hai phiên local, mã HTTP, trạng thái mẫu, dịch vụ và RAM được ghi lại. Chat readiness chưa sẵn sàng cho LLM nhưng không cản luồng review mẫu. |

## Đánh giá diff và kiểm thử

- Giới hạn tính độc lập — Review được thực hiện trong cùng task đã chạy Test và Cook. Diff và mã nguồn được đọc lại trực tiếp, nhưng không có người đánh giá thứ hai hoặc phiên reviewer riêng.
- Trạng thái là HEAD c50c34c với thay đổi PR 4 chưa commit và không có staging. git diff --check và git diff --cached --check đạt. SHA-256 của 27 tệp web khớp manifest Test ở lần kiểm tra cuối. Không có implementation nào được sửa trong Review.
- R5 và R6: feedbackApi singleton giữ khóa write và Retry-After qua remount provider, phạm vi được khóa theo user, tenant và path. feedback.fixture.spec.ts kiểm tra điều hướng qua demo, khóa đúng câu trả lời và thử lại chỉ sau hạn.
- R7: AnswerFeedback bỏ click thứ hai trong một chuỗi double-click. E2E trả thành công nhanh, xác minh mỗi hành động chỉ có một POST và giữ vị trí cuộn.
- R8: dayBoundary kiểm tra chuỗi ngày, năm, chuyển qua nửa đêm và miền ISO sau chuyển múi giờ. Fixture kiểm tra đầu/cuối năm tại Asia/Ho_Chi_Minh và America/Los_Angeles.
- R9: workspaceRequest giữ HTTP 429 và Retry-After khi phần JSON lỗi hoặc thiếu fieldErrors. Fixture kiểm tra draft được giữ và POST không tự chạy lại.
- R10: thao tác lưu trực tiếp điều hướng tiêu điểm tới trạng thái, khôi phục tiêu điểm nếu người dùng chưa di chuyển và giữ nơi mới khi người dùng đã chuyển. E2E kiểm tra Enter ở ba độ rộng.
- Bằng chứng Test gồm 288 Vitest, 67 Playwright và 48 lượt feedback chạy lặp. Chat đạt 28 ca trong môi trường tạm. Workspace Node gốc đạt build/typecheck và 94 bài test sau khi build các package nội bộ. Bốn bài Node bị skip theo cấu hình ban đầu được chạy lại sau Docker build và đều đạt. OPA không cài. Báo cáo Test tách các lần gọi helper sai đường dẫn đã chạy lại thành công khỏi lỗi sản phẩm.
- Không coi test mô phỏng là bằng chứng quyền phía server. Chat integration dùng MongoDB tạm và một số dependency giả lập. Vòng Kong live xác nhận luồng mẫu thật sự chia sẻ, đổi riêng rating vẫn giữ dữ liệu cũ, rồi rút thành công.

## Rủi ro còn lại

- Chat live trả 200, Chat readiness trả 503 do config LLM chưa có, trong khi MongoDB đạt. Retrieval và worker không chạy. Vì vậy có thể thử trực quan luồng phản hồi mẫu trên web local, nhưng không thể xác nhận toàn bộ pipeline hỏi đáp AI sẵn sàng.
- Mở share vẫn chỉ được bật trong build local trên loopback với mapping mẫu. Không mở danh sách lượt mẫu cho môi trường dùng chung. Quyền đọc/ghi cuối vẫn do Chat và Tenant quyết định.
- Xung đột ghi qua nhiều tab hoặc sau reload thuộc phạm vi hoãn đã được duyệt. Chưa nghe trực tiếp đầu ra Orca.
- Ở lần kiểm tra cuối, RAM khả dụng là 12/22 GiB, swap dùng 0. Đây là phép đo tải nhẹ, không phải kiểm tra chịu tải.

## Quyết định cuối

**APPROVE.** Không còn lỗi Critical hoặc High chưa xử lý. AC04 đã được xác minh trực tiếp qua hai phiên Kong trong lượt Review và ghi lại trong báo cáo Test cùng ac04-review-check.log. S1 là đề xuất Low không chặn. Chat readiness 503 do thiếu cấu hình LLM, vì vậy trạng thái sẵn sàng của pipeline AI chưa được xác nhận. Review và Test được thực hiện trong cùng task, chưa có reviewer thứ hai. Không stage, commit, push hoặc mở PR.
