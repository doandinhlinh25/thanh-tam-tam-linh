# Review lại PR 4 sau khi sửa R1–R4 · 13/12/2026

**REQUEST CHANGES · 13/15 tiêu chí đạt.** AC12 còn lỗi ghi chồng sau khi đi qua bản demo trong cùng tab. Một yêu cầu chia sẻ cũ có thể có hiệu lực sau khi học viên đã thấy thông báo rút thành công. AC08 còn lỗi khi nhập thừa một chữ số ở năm. Bốn kịch bản ban đầu của R1–R4 đều đã qua kiểm tra hồi quy. Hai đường đi mới của R1 và R2 cần xử lý tiếp.

[Phương án B](2026-12-13-frontend-feedback-review-brainstorm.md) · [Kế hoạch](../../plans/2026-12-13/frontend-feedback-review.md) · [Test](2026-12-13-frontend-feedback-review-test.md) · [Bàn giao](../../handoffs/2026-12-13-frontend-feedback-review.md) · [Hướng dẫn thử](../../engineering/frontend-feedback-review.md)

## Phát hiện theo mức độ

Các vị trí frontend dưới đây tính từ `apps/web/`. Ca bổ sung chạy trên Chromium với ứng dụng đã build và toàn bộ HTTP được mô phỏng. Không ghi dữ liệu qua Kong trong Review.

### R5 · High · Confirmed defect — Mất khóa ghi khi đi qua bản demo

**Vị trí** — `src/features/feedback/api/feedbackApi.ts:61–62,123–144`, `src/app/App.tsx:209–215`, `src/features/auth/model/AuthSessionProvider.tsx:11,19–25` và `src/features/auth/pages/AccountPage.tsx:20,24`.

**Lỗi và ảnh hưởng** — Mỗi đối tượng `AuthSession` giữ một API riêng qua `WeakMap`. Mở `/demo/login` gỡ provider xác thực. Khi quay lại, provider tạo đối tượng mới dù tài khoản và phiên phía máy chủ vẫn như cũ. POST trước đó vẫn chạy, còn API mới không thấy khóa. Hai lệnh trái nhau trên cùng câu trả lời có thể khiến lựa chọn chia sẻ cuối cùng trái với ý định rút của học viên. Rủi ro trong bản B giới hạn ở lượt mẫu với thao tác chia sẻ. Việc ghi chồng mức hoặc nhận xét cũng có thể xảy ra với các lần lưu khác.

**Tái hiện**

1. Dùng phiên học viên, mở mẫu 1, chọn mức và xác nhận chia sẻ. Giữ POST `true` trước khi mô phỏng áp dụng thay đổi. Đi qua **Tài khoản → Mở phản hồi** và chọn lại cùng lượt. Biểu mẫu vẫn khóa đúng.
2. Đi qua **Tài khoản → Xem bản demo**, chờ danh sách tài khoản demo hiển thị, dùng Back về tài khoản. Chọn **Mở phản hồi**, cùng tổ chức và cùng lượt. Không đăng xuất, không đổi người, không tải lại trang. `performance.timeOrigin` không đổi. Lúc này chọn được mức và gửi `false` ngay.
3. Cho lệnh rút hoàn tất, làm mới danh sách giảng viên. Sau đó cho áp dụng lệnh chia sẻ ban đầu và làm mới lần nữa. Lặp lại ở 390, 768 và 1.440 px. Cả ba lần đều gửi `[true, false]`, áp dụng `[false, true]`. Danh sách giảng viên từ 0 lên 1 dòng. Màn hình học viên vẫn hiện “Đã lưu riêng tư và rút chia sẻ nếu có.”

Hai POST chồng nhau đã được xác nhận trực tiếp ở trình duyệt. Thứ tự áp dụng được điều khiển trong bộ nhớ. Chưa ép ghi đảo thứ tự trên MongoDB. Trong kho, `services/chat-service/app/repositories/mongodb/feedback_repository.py:42–44,58–61,83–85,105–106` cập nhật cùng bản ghi theo người dùng, tổ chức và tin nhắn bằng `$set`. Không có số thứ tự ý định từ giao diện.

**Đề nghị** — Tách nơi giữ khóa và hạn chờ khỏi vòng đời của provider. Có thể truyền cùng một `FeedbackRequests` thuộc phiên bản ứng dụng đang mở vào các client được tạo lại. Giữ khóa theo tài khoản, tổ chức và đường dẫn. Chỉ giữ trạng thái chờ và hạn cần thiết trong bộ nhớ, không giữ CSRF hoặc nội dung phản hồi. Giữ Auth và demo tách biệt. Thêm ca Playwright đi qua demo thật sự, kiểm tra câu trả lời khác vẫn dùng được và chỉ cho rút bằng thao tác mới sau khi lệnh đầu kết thúc.

### R6 · Medium · Confirmed defect — Hạn chờ 429 mất theo provider

**Vị trí** — `src/features/feedback/api/feedbackApi.ts:61–67,136–144` và `src/features/feedback/api/feedbackRequests.ts:11–14,28–55`.

**Lỗi và ảnh hưởng** — Cùng nguyên nhân vòng đời với R5. Sau khi trở về từ demo, cả ghi và đọc có thể lặp trước hạn dịch vụ yêu cầu. Trường hợp GET danh sách phát sinh ngay sau khi chọn lại tổ chức.

**Bằng chứng** — Trả 429 với `Retry-After: 30` và cấu trúc lỗi hợp lệ. Kiểm tra nút bị khóa trước khi qua demo như R5. Đo khoảng cách giữa hai lần gọi cùng yêu cầu. POST lưu riêng tư lặp sau 330 ms, GET danh sách sau 205 ms và GET chi tiết sau 314 ms. Mỗi ca dùng cùng tài khoản, tổ chức và tham số như trước.

**Đề nghị** — Dùng chung thời hạn cùng với khóa ở R5. Bổ sung ba ca đi qua demo cho POST, danh sách và chi tiết. Kiểm tra trước và sau hạn, không tự phát lại POST và không khóa tài khoản khác.

### R7 · Medium · Confirmed defect — Nhấp đúp tạo hai POST nếu lần đầu trả về nhanh

**Vị trí** — `src/features/feedback/components/AnswerFeedback.tsx:61–67,79–83,98–101`, `src/features/feedback/api/feedbackRequests.ts:44–61` và `src/features/feedback/components/AnswerFeedback.test.tsx:72–80`.

**Lỗi và ảnh hưởng** — Khi POST kết thúc, nút hoạt động lại ngay. Nhấp thứ hai trong cùng thao tác có thể ghi lần nữa, làm thay đổi thời điểm cập nhật và tăng số yêu cầu. AC12 trong mục 7 của Brainstorm yêu cầu nhấp đôi chỉ ghi một lần.

**Bằng chứng** — Chọn mức và để trống nhận xét. Trả 200 sau 25 ms. Dùng `locator.dblclick({ delay: 90 })` trên **Chỉ lưu đánh giá** và **Lưu riêng tư và rút chia sẻ nếu có**. Ở cả ba độ rộng, mỗi nút nhận hai sự kiện `click.detail` bằng 1 rồi 2 và phát hai POST, tổng cộng 6/6 trường hợp. Ca hiện tại giữ lần gửi đầu chưa hoàn tất trong cả hai lần nhấn. Khi lần đầu còn chờ, khóa hoạt động đúng.

**Đề nghị** — Bỏ qua nhấp chuột tiếp theo thuộc cùng chuỗi nhấp trên hai nút này, kể cả hành vi submit mặc định. Giữ phím Enter, thao tác chủ động mới và hành động đổi sang rút ngay sau khi chia sẻ. Thử cả phản hồi nhanh và chậm.

### R8 · Low · Confirmed defect — Nhập thừa chữ số năm gây lỗi khi lọc

**Vị trí** — `src/features/feedback/pages/ReviewPage.tsx:12–16,22,50–54,65–70`.

**Lỗi và ảnh hưởng** — Trường ngày chấp nhận năm có năm chữ số. Hàm chuyển mốc ngày gọi `toISOString()` với ngày không hợp lệ. Người duyệt vẫn thấy kết quả của bộ lọc trước mà không thấy cảnh báo.

**Bằng chứng** — Trên Chromium, để trống ngày bắt đầu và nhập `20266-12-13` vào **Đến ngày**. Trường hợp này tái hiện cả khi gõ phím trong định dạng tháng/ngày/năm và khi dùng `fill`. `validity.valid` là `true`, nút **Áp dụng** bật. Ở 390, 768 và 1.440 px đều có `RangeError: Invalid time value`, 0 GET mới và 0 thông báo lỗi. Sửa thành `2026-12-13` phát đúng một GET. Thử riêng ô **Từ ngày** cũng thấy lỗi.

**Đề nghị** — Giới hạn ngày trong miền mà API chấp nhận, kiểm tra cả đầu ngày kế tiếp và thời điểm sau chuyển múi giờ trước khi tạo ISO. Báo lỗi tại trường ngày, ngăn áp dụng khi sai và bổ sung ca nhập thừa số cho cả hai đầu khoảng.

### R9 · Low · Confirmed defect — Mất hạn chờ nếu phần lỗi 429 thiếu trường

**Vị trí** — `src/features/workspace/api/workspaceRequest.ts:43–58` và `src/features/feedback/api/feedbackRequests.ts:54–55`.

**Lỗi và ảnh hưởng** — Khi `successful=false` và `data=null` nhưng `error.fieldErrors` bị thiếu, hàm kiểm tra dữ liệu ném lỗi mới làm mất HTTP status và hạn đã đọc. Đây là phản hồi ngoài hợp đồng `contracts/openapi/common.yaml:10–18`. Chưa quan sát thấy Chat local trả về dạng này.

**Bằng chứng** — Trả 429 cùng `Retry-After: 30`. Với lỗi chuẩn hoặc JSON chỉ chứa `message`, nút bị khóa, số POST là 1. Bỏ riêng `fieldErrors` trong lỗi chuẩn, giao diện báo chưa rõ kết quả, bật lại nút ngay và cho gửi POST thứ hai mà không cần điều hướng.

**Đề nghị** — Với HTTP 429, giữ trạng thái và hạn từ HTTP ngay cả khi phần JSON không đọc được theo schema. Không tin các trường chưa xác thực. Thêm ca so sánh ba dạng lỗi trên ở lớp dùng chung.

### R10 · Low · Suggestion — Duy trì tiêu điểm sau hai thao tác lưu trực tiếp

**Vị trí** — `src/features/feedback/components/AnswerFeedback.tsx:51–56,83,98–101,113–115`.

**Quan sát và ảnh hưởng** — Ở ba độ rộng, dùng Enter trên nút chỉ lưu hoặc rút khiến tiêu điểm về `BODY` khi fieldset bị khóa và vẫn ở đó sau 200. Người dùng mất dấu viền tiêu điểm. Tab tiếp theo vẫn đi tới nút kế tiếp, thông báo có `role=status`. Trả tiêu điểm cho nút mở hộp thoại theo R3 đã hoạt động.

**Đề nghị** — Cân nhắc dùng cùng cơ chế chuyển tiêu điểm sang trạng thái chờ rồi trả về nút đã dùng nếu người dùng chưa di chuyển. Không tự lấy lại tiêu điểm từ vị trí mới.

## Đối chiếu tiêu chí của phương án B

| Mã | Kết luận | Căn cứ |
| --- | --- | --- |
| AC01 | Đạt | `workspaceConfig.ts:2–33` kiểm tra ba cờ, loopback, cùng origin và năm mã mẫu. `feedbackIntent.ts:14–29` kiểm tra lại trước khi ghi. `flags.log` ghi 0 yêu cầu khi tắt từng cờ hoặc ẩn danh. Demo không tự gọi API phản hồi. |
| AC02 | Đạt | `WorkspacePage.tsx` tách vai trò sau khi kiểm tra thành viên. `StudentFeedbackPage.tsx:20–69` tách hai con trỏ, chỉ tạo biểu mẫu cho trợ lý. Đối chiếu hai trang mô phỏng và kiểm tra chủ sở hữu của Chat. |
| AC03 | Đạt | `AnswerFeedback.tsx:46–49,83–95` và bộ tạo JSON cùng đếm điểm mã Unicode. Kiểm tra lại 2.000 và 2.001 ký tự, lỗi trường và giữ nháp. |
| AC04 | Đạt | `feedbackIntent.ts:26–35` bỏ hẳn hai trường khi chỉ đổi mức. Vòng tuần tự qua Kong giữ chia sẻ và nhận xét sau khi đổi mức. Lần ghi đầu riêng tư được kiểm tra bằng MongoDB tạm. |
| AC05 | Đạt | `AnswerFeedback.tsx:116–139` xác nhận mẫu kèm nội dung, nguồn, người xem và cảnh báo về trường cũ. Hủy hoặc sửa không gửi. |
| AC06 | Đạt theo vòng ghi tuần tự | POST `false` xóa bản chụp. Đọc kế tiếp trả 404 và danh sách trống. Chỉ xóa nhận xét khi chọn rõ. R5 phát sinh khi có lệnh ghi khác còn chờ, được tính ở AC12. |
| AC07 | Đạt | `sampleQuestion` kiểm tra lượt, môn, vai trò, nguồn và giới hạn 20. Chat kiểm tra quyền và liên kết. Lỗi xác nhận không sinh POST thay thế. |
| AC08 | **Chưa đạt** | R8 làm bộ lọc ngày không áp dụng và không báo lỗi khi nhập thừa chữ số. Các ca ngày bình thường, khoảng đảo ngược, hai môn, tìm kiếm, trang trống và tỷ lệ 0% hoặc null đều đạt. |
| AC09 | Đạt | `feedbackApi.ts:99–106` khớp mã và môn. `ReviewPage.tsx:32–41,94–97` không dùng dòng cũ thay chi tiết. Kiểm tra 403/404, thử lại, đóng bằng nút, Escape và ngoài hộp thoại. |
| AC10 | Đạt | Khóa truy vấn theo người, tổ chức, môn và tham số. GET có signal và POST bỏ qua kết quả khi gỡ biểu mẫu. Chuyển tài khoản, môn, tổ chức, hội thoại và trang không hiện thông báo cũ. R5 liên quan đến quyền gửi tiếp trên cùng mục. |
| AC11 | Đạt trong môi trường thử | `withCsrf` kiểm tra đúng tài khoản. `workspaceRequest.ts:31–42` kiểm tra tenant và CSRF. `sendHttp` dùng cookie, chặn chuyển hướng. Nhật ký Kong và trình duyệt khớp đường dẫn, no-store và kiểm tra lưu trữ. |
| AC12 | **Chưa đạt** | R5, R6, R7 và R9. Ca trong cùng provider với POST đang chờ, mất mạng, lỗi 401 và các lỗi dịch vụ có cấu trúc chuẩn vẫn đạt. |
| AC13 | Đạt | `ReviewPage.tsx:101–110` hiển thị văn bản, mã học viên, phân loại, nhận xét và nhãn lịch sử có số trang từ `sources_view`. Không dựng liên kết tải. |
| AC14 | Đạt với giới hạn đã ghi | R3, R4 đã sửa. Xác nhận, Hủy và Escape trả tiêu điểm đúng ở ba độ rộng. Lỗi đưa tới thông báo. R10 là cải tiến với hai nút không mở hộp thoại. Nhật ký Orca có dao động. |
| AC15 | Đạt | Báo cáo Test ghi riêng HTTP, mẫu, RAM, trạng thái dịch vụ và kiểm tra mô phỏng. Review xác nhận lại bản đang phục vụ và tình trạng cuối theo cách chỉ đọc. |

## Phạm vi, kiến trúc và kiểm thử

- Đọc `git diff c50c34c...HEAD`, `git diff --cached`, `git diff` và tệp mới tại `feat/frontend-feedback-review`. HEAD vẫn là `c50c34c3ebc41ef3e3e0e604ccc83df4e995ecca`. Chưa có commit sau mốc này, staging trống. Có 14 tệp web sửa, 13 tệp web mới và 7 tệp tài liệu. SHA-256 của `web.sha256` là `f50e5f9df927317f71913b9a634768fd9db8e6ceec827296c93ee44b350605cd`. Cả 27 tệp và diff khớp bản Test.
- Công việc phù hợp T1–T8. `feedbackRequests.ts` tách thêm sau Review đầu để quản lý yêu cầu. Giữ luồng demo riêng, tái sử dụng tầng HTTP, query và thành phần giao diện. Không thay hợp đồng, dịch vụ, thư viện hoặc cấu hình Kong chung. Không có migration. Không thấy mã gỡ lỗi, thông tin đăng nhập thật hay thay đổi ngoài nhiệm vụ trong phần triển khai.
- Lịch sử lấy 20 mục, danh sách 10 mục. Chỉ giữ các trường cần hiển thị của từng dòng, lấy số liệu cùng danh sách và đọc chi tiết khi mở. Phản hồi danh sách của Chat vẫn truyền nội dung hỏi đáp theo hợp đồng. Dùng `gcTime: 0`, không thăm dò nền. Khóa ghi được giải phóng trong `finally`, hẹn giờ có dọn hạn. Vấn đề còn lại là phạm vi sống của bộ nhớ này ở R5–R6.
- Đã đối chiếu lệnh và nhật ký ở `.test-data/pr4/test-review-w6JA8n`. Tổng 381/381 của Test gồm 285 Vitest, 58 Playwright (37 workspace, 14 Auth, 7 demo), 10 ca Node của web và 28 ca Chat (22 + 6). 30 lượt chạy lặp được tính riêng. Typecheck, hai bản build và Docker đều đạt. Hai vòng Kong của Test ghi nhận 6 và 2 POST 200. Một số phụ thuộc của Chat được mô phỏng khi chạy cô lập.
- Review chạy lại `retry.sh`, `cooldown.sh`, `fields.sh`, `extra-fixtures.sh`, `course-switch.sh` (bỏ thao tác chụp ảnh) và `status.sh`, đều trả 0. Các ca mới dựa vào phần khởi tạo Playwright trong `synthetic-layout.sh` và `build-sample`, thay đổi thời điểm áp dụng POST, trạng thái 429 và thao tác ngay trong bộ nhớ. Không ghi tệp thử mới. Các ca gốc của R1–R4 có kiểm tra số lần gọi, khóa, mô tả, nội dung và tiêu điểm. `feedback.fixture.spec.ts:168–248` chưa đi qua demo và ca nhấp lặp trong unit test chưa thử máy chủ phản hồi nhanh. Các kết quả bổ sung giải thích khác biệt với kết luận 15/15 của Test.
- Orca lần đầu thiếu lời đọc tên hộp thoại, lần sau đạt. Có lời báo kết quả lặp dù chỉ một POST. Tên truy cập và tiêu điểm đúng trong vòng so sánh với PR 3 và bản PR 4 trước. Chưa xác định nguyên nhân hoặc nghe trực tiếp. Không kết luận tương thích mọi trình đọc màn hình.

## Môi trường và giới hạn

[Mở web local](http://localhost:5174/login) trả 200. HTML, CSS và JS trùng bản mẫu. Máy còn 11/22 GiB RAM khả dụng, 10 container dùng khoảng 957 MiB lúc kiểm tra. Auth, Tenant, Document trả 200 cả live và ready. Chat live 200, ready 503 với `config=fail` và `mongodb=ok`. `Settings.is_ready()` kiểm tra cấu hình LLM. Retrieval và worker chưa chạy. Đủ tài nguyên cho luồng phản hồi đã thử, chưa đo tải AI. Hai lượt mẫu hiện riêng tư, 0 bản chụp, không còn nhận xét thử.

Giữ thử nghiệm trên hai mẫu cô lập. Đợi thao tác ghi hoàn tất trước khi sang demo. API chưa đọc lại được lựa chọn cũ của học viên. Xung đột nhiều tab và qua tải lại toàn trang nằm ngoài B. Gateway chung còn thiếu tuyến so với bản local. Chưa có cơ sở mở chia sẻ thật hoặc xác nhận sẵn sàng triển khai.

## Kết luận vòng này

**REQUEST CHANGES.** R5 mức High chưa có biện pháp xử lý được chấp nhận. Đề xuất quay lại `$cook` để sửa R5–R9 và thêm ca hồi quy, cân nhắc R10. Sau đó chạy lại `$test` và `$review`. Vòng này chỉ cập nhật báo cáo và bàn giao. Bản Review đầu được giữ nguyên bên dưới để tra cứu.

---

## Lưu trữ vòng Review trước khi sửa R1–R4

# Review PR 4 — Xem phản hồi và quyền chia sẻ của học viên

**REQUEST CHANGES · 13/12/2026 · 13/15 tiêu chí đạt.** AC12 và AC14 chưa đạt. Ưu tiên chặn hai yêu cầu ghi đồng thời cho cùng câu trả lời trong một tab. Nếu lệnh chia sẻ cũ được xử lý sau lệnh rút, học viên có thể nhìn thấy thông báo riêng tư trong lúc giảng viên vẫn đọc được phản hồi.

[Phương án B](2026-12-13-frontend-feedback-review-brainstorm.md) · [Kế hoạch đã duyệt](../../plans/2026-12-13/frontend-feedback-review.md) · [Báo cáo Test](2026-12-13-frontend-feedback-review-test.md) · [Bàn giao](../../handoffs/2026-12-13-frontend-feedback-review.md)

## Phát hiện theo mức độ

### R1 · High · Confirmed defect — Có thể gửi hai lệnh ghi cùng một câu trả lời khi quay lại hội thoại

**Vị trí** — `apps/web/src/features/feedback/components/AnswerFeedback.tsx:34–46,57–78` và `apps/web/src/features/feedback/pages/StudentFeedbackPage.tsx:32–39,62–65`.

**Lỗi và ảnh hưởng** — `sending` và `pending` chỉ tồn tại trong một lần hiển thị biểu mẫu. Đổi hội thoại gỡ biểu mẫu nhưng POST vẫn chạy. Khi quay lại, biểu mẫu mới cho phép ghi lên cùng phản hồi. Kiểm tra `mounted` ngăn thông báo cũ hiện lại nhưng cả hai lệnh vẫn được gửi. Mức đánh giá, nhận xét hoặc quyền chia sẻ cuối cùng có thể trái với lựa chọn mới nhất của học viên. Cả hai thao tác diễn ra trong cùng một tab, thuộc phạm vi AC12 và T4.

**Bằng chứng trên Chromium**

1. Giữ POST `shareForReview=true` sau khi học viên xác nhận mẫu 1. Khi còn ở biểu mẫu, nút lưu riêng tư bị khóa.
2. Trong cùng tab, chọn hội thoại 2, quay lại 1 rồi chọn lại mức đánh giá. Nút lưu riêng tư đã mở. Bấm nút, quan sát hai POST cùng đường dẫn `/api/v1/messages/a-1/feedback`. Lần thứ hai có `false` trong lúc lần đầu vẫn đang chờ. Lặp lại với hai lần lưu riêng tư cũng ghi nhận hai POST trùng nhau.
3. Cho mô phỏng áp dụng `false` trước, sau đó mới áp dụng `true`. Lần làm mới của giảng viên chuyển từ trống sang có phản hồi. Học viên vẫn thấy “Đã lưu riêng tư và rút chia sẻ nếu có.” Tổng cộng 2 POST và 3 GET danh sách, không có lỗi trang hay yêu cầu ngoài mô phỏng.

Đã xác nhận hai POST chồng nhau ở frontend. Kết quả ghi đảo thứ tự được mô phỏng bằng trạng thái trong bộ nhớ. Chưa ép tình huống này trên MongoDB thật. Thứ tự HTTP trả về riêng lẻ không chứng minh thứ tự ghi. `services/chat-service/app/repositories/mongodb/feedback_repository.py:42–44,58–61,83–85,105–106` cập nhật cùng bản ghi theo tenant, người dùng và tin nhắn, không đối chiếu thứ tự ý định trên giao diện. Việc tạo mới bản chia sẻ hiện chỉ bật cho lượt mẫu.

**Đề nghị** — Giữ khóa ghi trong bộ nhớ theo phiên, tài khoản, tenant và mã tin nhắn, ở nơi tồn tại qua lần đổi hội thoại, trang và môn. Kiểm tra trước khi gửi và giải phóng đúng khóa khi yêu cầu kết thúc. Cho phép đi xem lượt khác, chỉ chặn ghi cùng lượt đang chờ. Giữ nguyên cơ chế bỏ kết quả cũ và không tự phát lại POST. Thêm kiểm thử giữ lệnh đầu, đổi rồi quay lại, xác nhận chỉ có một POST cho đến khi lệnh đầu kết thúc. Sau đó cho phép rút bằng một thao tác mới.

### R2 · Medium · Confirmed defect — Giao diện gửi lại trước hạn Retry-After

**Vị trí** — `apps/web/src/features/feedback/components/AnswerFeedback.tsx:38–52,66–70` và `apps/web/src/features/feedback/pages/ReviewPage.tsx:21–30,40–51,68–71,84–93`.

**Lỗi và ảnh hưởng** — `workspaceRequest.ts:43–45` đọc đúng hạn chờ. Với POST, hạn nằm trong biểu mẫu đang mở. Với GET, chỉ nút **Thử lại** dùng hạn đó. Thay đổi giao diện có thể lập tức tạo lại chính yêu cầu đang bị giới hạn, khiến người dùng nhận thêm lỗi 429.

**Bằng chứng** — Mỗi ca dùng 429 với `Retry-After: 15` và xác nhận nút gửi hoặc thử lại ban đầu đã bị khóa.

| Thao tác trong cùng phiên mô phỏng | Yêu cầu lặp quan sát được |
| --- | --- |
| Sau khi chỉ lưu mức, chọn hội thoại 2 rồi quay lại 1 và lưu cùng mức | POST cùng tin nhắn sau 175 ms. Lặp lại sau 160 ms ở lần kiểm tra thứ hai. |
| Ngay khi danh sách đầu tiên trả 429, nhấn **Áp dụng** với bộ lọc trống | Hai GET giống hệt nhau với `?page=1&pageSize=10` trong khoảng kiểm tra 231 ms. Khóa truy vấn ban đầu thiếu `student`, lần áp dụng thêm chuỗi rỗng. |
| Chi tiết trả 429, nhấn Escape rồi mở lại đúng dòng | Hai GET cùng `/feedback/f1` trong 170 ms. |

**Đề nghị** — Lưu hạn trong bộ nhớ theo phiên và yêu cầu tương ứng, dùng chung cho mọi cách gửi lại. Chuẩn hóa bộ lọc trống theo dữ liệu thực sự gửi. Kiểm tra cả trước khi phát yêu cầu và khi bật nút. Tránh lưu nội dung nhận xét hoặc từ khóa lâu dài. Bổ sung ba ca trên, kiểm tra ngay trước và sau hạn, bảo đảm hết hạn không tự gửi POST và việc mở chi tiết hợp lệ vẫn đọc mới.

### R3 · Medium · Confirmed defect — Mất tiêu điểm sau khi xác nhận chia sẻ thành công

**Vị trí** — `apps/web/src/features/feedback/components/AnswerFeedback.tsx:54–64,84,106,111,123–128` và `apps/web/e2e/feedback.fixture.spec.ts:69–82`.

**Lỗi và ảnh hưởng** — Khi xác nhận, `changed()` gỡ hộp thoại và biểu mẫu bị vô hiệu hóa trong lúc gửi. Sau thành công chỉ có thông báo trạng thái. Người dùng bàn phím mất vị trí tại câu trả lời vừa thao tác.

**Bằng chứng** — Đặt tiêu điểm vào **Xem lại và chia sẻ**, Enter, Tab hai lần tới **Đồng ý chia sẻ**, Enter. Đợi POST 200 mô phỏng, thông báo thành công và thêm 200 ms. Ở cả 390, 768 và 1.440 px, `document.activeElement` là `BODY`. Tab tiếp theo đi tới **Trang sau** khi có phân trang. Hủy và Escape đều trả tiêu điểm đúng trong lần chạy đối chứng. Ca hiện có kiểm tra tiêu điểm khi hủy nhưng chỉ kiểm tra thông báo khi xác nhận.

**Đề nghị** — Đóng hộp thoại đúng vòng đời, duy trì điểm tập trung khi chờ và trả tiêu điểm về nút mở khi nút hoạt động lại sau thành công. Tránh giành tiêu điểm nếu người dùng đã chuyển nơi khác. Giữ tiêu điểm tại thông báo lỗi khi thất bại. Thêm kiểm thử xác nhận bằng bàn phím ở ba độ rộng.

### R4 · Low · Confirmed defect — Thiếu giải thích thời điểm rút chia sẻ có hiệu lực

**Vị trí** — `apps/web/src/features/feedback/components/AnswerFeedback.tsx:97–102` và [kế hoạch mục 4](../../plans/2026-12-13/frontend-feedback-review.md#học-viên-và-dữ-liệu-gửi).

**Lỗi và ảnh hưởng** — Học viên không được giải thích trước khi rút rằng người duyệt có thể vẫn nhìn thấy nội dung đã mở. Điều này dễ dẫn đến kỳ vọng nội dung biến mất ngay trên mọi màn hình.

**Bằng chứng** — Nút ghi rõ thao tác rút. Đoạn mô tả chỉ nói về trạng thái cũ và mức đánh giá mới. [Hướng dẫn thử local](../../engineering/frontend-feedback-review.md) đã nêu giới hạn này. AC06 về lần đọc tiếp theo đạt trong vòng tuần tự qua Kong.

**Đề nghị** — Thêm giải thích ngắn cạnh nút và kiểm tra nội dung trước khi gửi. Có thể dùng “Từ lần tải tiếp theo, người duyệt sẽ không còn thấy phản hồi này. Việc rút chia sẻ không thu hồi nội dung họ đã đọc.”

## Đối chiếu tiêu chí

| Mã | Kết quả | Căn cứ và giới hạn |
| --- | --- | --- |
| AC01 | Đạt | `workspaceConfig.ts` kiểm tra ba cờ, loopback, origin và ánh xạ. `sampleQuestion` kiểm tra lại lượt khi tạo yêu cầu. Bốn ca tắt cờ hoặc ẩn danh không gọi lịch sử hay phản hồi. |
| AC02 | Đạt | `WorkspacePage` phân vai theo membership đã giải mã. `StudentFeedbackPage` dùng hai con trỏ độc lập và chỉ gắn biểu mẫu cho trợ lý. Chat kiểm tra chủ hội thoại. |
| AC03 | Đạt | Biểu mẫu và `buildFeedbackRequest` cùng kiểm tra đánh giá, giới hạn 2.000 ký tự Unicode và chuỗi trắng. Đã có ca hai phía biên. |
| AC04 | Đạt | Nhánh `rating` trả về ngay, bỏ nhận xét và consent. Đã đối chiếu hai POST qua Kong và trường hợp bản ghi mới trong kiểm thử Chat cô lập. |
| AC05 | Đạt | Lượt mẫu đúng liên kết được xem lại cùng người xem, nguồn, mức, nhận xét và cảnh báo về lý do cũ. Hủy hoặc sửa làm mất xác nhận. Lỗi tiêu điểm sau ghi thuộc AC14. |
| AC06 | Đạt khi ghi tuần tự | Qua Kong, sau `false` lần đọc mới có tổng 0 và chi tiết 404. Nhận xét còn nguyên đến khi chủ động xóa. R1 ảnh hưởng thứ tự ghi khi chồng yêu cầu. R4 là thiếu sót về giải thích. |
| AC07 | Đạt | Kiểm tra loại hội thoại, môn, ánh xạ và tối đa 20 nguồn chính thức. Chat kiểm tra liên kết. Không tự chuyển sang ghi riêng tư sau lỗi. |
| AC08 | Đạt | Danh sách được phân trang, kiểm tra môn, số liệu và biên ngày địa phương. `feedback_review_service.py:116–153` khớp bộ lọc, cách tính trang và tỷ lệ. Có ca trang rỗng sau rút và tỷ lệ chưa có dữ liệu. |
| AC09 | Đạt | Đọc chi tiết mới, khớp mã và môn. `errorUpdateCount` giữ ẩn danh sách sau lỗi ngay cả lúc thử lại. Review chạy lại 6 tổ hợp 403/404, mỗi lần đóng có đúng một GET danh sách. |
| AC10 | Đạt | Khóa truy vấn tách tài khoản, tenant, môn và đối tượng. Hủy GET và bỏ thông báo, lỗi phiên đến muộn sau khi chuyển phạm vi. R1 là việc cho ghi lần nữa khi quay lại đúng đối tượng. |
| AC11 | Đạt trong phạm vi B | `withCsrf` kiểm tra phiên và tài khoản. `workspaceRequest` dùng gateway, cookie, tenant và `no-store`. Ca thiếu CSRF dừng trước khi ghi. Kiểm tra trước không thấy dấu nhận xét mẫu trong URL điều hướng, lưu trữ hay console. |
| AC12 | **Chưa đạt** | R1 và R2. Đã phân biệt các lỗi chính và chặn nhấp đôi trên cùng biểu mẫu. Khóa ghi và hạn chờ không bao phủ các thao tác quay lại hoặc gửi lại cùng truy vấn. |
| AC13 | Đạt | JSX hiển thị mã học viên và nhãn nguồn lịch sử bằng văn bản. Không tạo liên kết tự tải. Ca chuỗi đánh dấu và văn bản dài đã đạt. |
| AC14 | **Chưa đạt** | R3 tái hiện ở cả ba độ rộng sau xác nhận thành công. Kết quả đúng khi Hủy, Escape và khi dòng đã rút biến mất vẫn giữ nguyên. |
| AC15 | Đạt | Báo cáo Test phân biệt hai phiên qua Kong với dữ liệu mô phỏng, ghi lại từng bước và số đo. Review kiểm tra lại bản web và sức khỏe dịch vụ. |

## Phạm vi và độ tin cậy của bằng chứng

- Nhánh `feat/frontend-feedback-review` tại `c50c34c3ebc41ef3e3e0e604ccc83df4e995ecca`. `git diff c50c34c...HEAD` và `git diff --cached` trống. Đã đọc diff chưa stage, 12 tệp web mới, tài liệu, [hợp đồng Chat](../../../contracts/openapi/chat.yaml) và [quy tắc review](../../architecture/feedback-review-v1.md). Cả 14 tệp web sửa và 12 tệp web mới thuộc T1–T8. Không thấy thay đổi backend, migration, hạ tầng chung, phụ thuộc hoặc mã gỡ lỗi ngoài phạm vi.
- Giao diện dùng lại phiên, điều hướng, thư viện truy vấn và thành phần UI chung. Học viên đọc 20 mục mỗi lần, người duyệt đọc 10 dòng và chỉ tải chi tiết khi mở. Danh sách vẫn nhận câu trả lời qua mạng theo hợp đồng nhưng bộ chuyển đổi chỉ giữ trường cần hiển thị. Chưa đo tải lớn.
- Với `D=.test-data/pr4/retest-sITAfG`, `sha256sum --check --quiet "$D/web.sha256"` và `git diff | cmp - "$D/tracked.diff"` đều trả 0. Mã SHA-256 tổng hợp của 26 tệp là `b994008c43d9a3b52785598a41827cf0e5cb5e12157d95f84ba4189b9bbe0e30`. Đã đối chiếu nhật ký TypeScript, hai bản build, 282 Vitest, 53 Chromium và 28 Chat đạt ở vòng Test. Review không chạy lại toàn bộ 363 ca hay ghi vào dữ liệu local.
- `timeout 40s bash "$D/retry.sh"` và `timeout 22s bash "$D/cooldown.sh"` đều trả 0. Hủy trả tiêu điểm đúng 3/3. Đóng khi đang thử lại giữ ẩn dòng cũ 6/6. Khi giữ nguyên biểu mẫu, sau 1,4 giây trên hạn 2 giây nút vẫn khóa, chỉ có một POST.
- Các bước R1–R3 dùng Playwright Chromium với bản mẫu `index-VgjF8XjG.js` và bộ mô phỏng của `retry.sh`. Đã chặn toàn bộ yêu cầu trong trình duyệt và thay đổi phản hồi trong bộ nhớ cho từng ca. Các bước tái hiện ở trên chưa nằm trong bộ kiểm thử của kho. `AnswerFeedback.test.tsx:66–74` gỡ biểu mẫu mà không mở lại. `feedback.fixture.spec.ts:134–142` chỉ kiểm tra ngay sau 429. Các ca mới nên được đưa vào bộ hồi quy khi sửa.

## Bản thử và rủi ro còn lại

- [Web local](http://localhost:5174/login) trả 200. Đối chiếu HTML, JS và CSS đang phục vụ với bản mẫu khớp từng byte. `free -h` còn 10 GiB RAM khả dụng trên 22 GiB. `docker compose -p minhtam-pr4 ps -a` và `docker stats --no-stream` cho thấy 10 container chạy, dùng khoảng 0,94 GiB lúc kiểm tra. Phù hợp để thử nhẹ với hai phiên theo bằng chứng Test.
- Auth, Tenant và Document trả 200 ở cả hai đường dẫn kiểm tra sức khỏe. Chat live 200, ready 503, `config=fail` và `mongodb=ok`. Vẫn thiếu cấu hình LLM. Retrieval và worker chưa chạy. Chưa xác minh tải AI hay gateway dùng chung. Giữ giới hạn hai lượt mẫu local vì hợp đồng chưa cho học viên đọc lại consent, nhận xét và lý do cũ. Xử lý xung đột giữa nhiều tab nằm ngoài PR 4.
- Lời đọc tên hộp thoại của Orca từng không ổn định trong vòng Test. R3 dựa trên tiêu điểm DOM và thao tác bàn phím trực tiếp, độc lập với nhật ký đọc. Chưa kiểm tra tổ hợp trình duyệt và trình đọc màn hình khác.

## Quyết định

**REQUEST CHANGES.** R1 mức High chưa được xử lý. AC12 và AC14 chưa đạt. Đề xuất quay lại `$cook` xử lý R1–R4 và thêm ca hồi quy theo kế hoạch B, sau đó `$test` và `$review` lại. Chỉ cập nhật báo cáo này và phần Review trong bàn giao. Giữ nguyên mã, bản web đang chạy và báo cáo Test.
