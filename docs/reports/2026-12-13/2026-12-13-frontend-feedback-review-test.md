# PR 4 — Kiểm thử lại sau khi sửa R1–R4 ngày 13/12/2026

**PASS · 15/15 tiêu chí của phương án B.** Cả bốn lỗi của [vòng Review](2026-12-13-frontend-feedback-review-review.md) đều có kiểm tra hồi quy đạt. 381 ca thuộc các bộ kiểm thử của dự án đã đạt. Hai vòng thử riêng qua Kong local có tổng cộng 8 POST thành công. Một lần kiểm tra bổ sung bằng Orca thiếu lời đọc tên hộp thoại. Xem phần [Trợ năng](#trợ-năng) để biết cách tái hiện và giới hạn kết luận.

[Kế hoạch](../../plans/2026-12-13/frontend-feedback-review.md) · [Bàn giao](../../handoffs/2026-12-13-frontend-feedback-review.md) · [Hướng dẫn dùng hai phiên](../../engineering/frontend-feedback-review.md) · [Mở web local](http://localhost:5174/login)

## Bản kiểm thử

- Nhánh `feat/frontend-feedback-review`, HEAD `c50c34c3ebc41ef3e3e0e604ccc83df4e995ecca` trùng PR 3 trên remote. Cha `a5002d2` trùng `main` trên remote tại thời điểm đo. Chưa có nhánh PR 4 trên remote. Kiểm tra cả 14 tệp web có diff, 13 tệp web mới và 7 tệp tài liệu trong worktree. Staging trống.
- SHA-256 của `web.sha256` là `f50e5f9df927317f71913b9a634768fd9db8e6ceec827296c93ee44b350605cd`, khớp 27 tệp web của vòng Cook. Diff gồm cơ chế ghi qua phiên, các cờ cấu hình, trang theo vai trò, giao diện phản hồi, lớp API, kiểu hành động và bộ kiểm thử. Đối chiếu với `contracts/openapi/chat.yaml` và các ca tích hợp của Chat. Chỉ cập nhật báo cáo và bàn giao trong vòng này.
- Linux, Node 24.14.0, npm 11.9.0, Playwright 1.64.1 với Chromium, Orca 42.0 trong Xvfb và Docker. Thư mục bằng chứng riêng `D=.test-data/pr4/test-review-w6JA8n` tính từ gốc worktree. Trình duyệt có chụp ảnh và ghi nhật ký trợ năng chỉ dùng dữ liệu mô phỏng. Hai phiên local dùng tài khoản mẫu trong môi trường cô lập, không ghi ảnh, trace hay video đăng nhập.

## Kết quả theo mục 8 và 10 của kế hoạch

| Mã | Kết quả | Bằng chứng của bản vừa kiểm tra |
| --- | --- | --- |
| AC01 | pass | `flags.sh` tắt từng cờ Auth, Document và Feedback, rồi thử ẩn danh. Cả bốn trường hợp có 0 yêu cầu lịch sử hoặc phản hồi. Demo đạt. `feedbackIntent.test.ts` từ chối danh sách trống, sai, trùng, khác origin và ngoài loopback. Bản mặc định không chứa hai mã mẫu. |
| AC02 | pass | Hai lượt local có đúng một biểu mẫu cho câu trả lời trợ lý và không gọi danh sách quản trị từ phiên học viên. `extra-fixtures.sh` thử hai trang hội thoại và tin nhắn. `WorkspacePage.test.tsx` thử lịch sử trống. `chat-scope.sh` kiểm tra chủ sở hữu và tenant. |
| AC03 | pass | Nút lưu bị khóa trước khi chọn mức. `feedbackIntent.test.ts` nhận 1.999 và 2.000 ký tự, chặn 2.001 và khoảng trắng. `fields.sh` thử ký tự ngoài BMP ở ba độ rộng, lỗi 422 giữ nháp và có mô tả lỗi. |
| AC04 | pass | Sau khi tải lại, JSON chỉ có `rating`. Chi tiết giảng viên đổi mức và giữ nhận xét, quyền chia sẻ. `test_feedback_consent_legacy_private_opt_in_and_withdraw` kiểm tra đánh giá đầu tiên riêng tư trên MongoDB tạm. Hai mẫu local đã có đánh giá trước khi thử. |
| AC05 | pass | Bản xem lại khớp môn, người xem, hỏi đáp, nguồn và nhận xét. Escape và **Hủy** giữ nháp, không ghi. Thay nhận xét yêu cầu xác nhận lại. `local-full.sh` đối chiếu một POST `true` với danh sách và chi tiết. |
| AC06 | pass | Sau `false`, chi tiết cũ trả 404, danh sách và số liệu trống. Kiểm tra chỉ đọc cho thấy nhận xét còn nguyên và bản chụp đã bị xóa. Chỉ khi chủ động chọn xóa mới gửi chuỗi rỗng. |
| AC07 | pass | `feedbackIntent.test.ts` kiểm tra nguồn cá nhân, kết hợp, thiếu môn, sai liên kết, nguồn chưa xác minh và 0/20/21 nguồn. Chat kiểm tra liên kết chồng lấn, sai câu hỏi và nguồn không hợp lệ. 422 sau xác nhận không gửi lệnh thay thế. |
| AC08 | pass | Giảng viên local và ba vai trò duyệt trên Chromium mô phỏng. Kiểm tra hai môn, hai tổ chức, 11 dòng, trang cuối trống, ngày địa phương, khoảng đảo ngược, 100/101 ký tự mỗi ô, phân biệt 0% và chưa có tỷ lệ. Mỗi danh sách gồm số liệu, không gọi thêm API thống kê. |
| AC09 | pass | Đọc mới từng lần mở, chặn sai mã và môn. `retry.sh` đạt 6/6 tổ hợp 403/404 khi đóng giữa lần thử lại. Qua Kong, 404 thật rồi trì hoãn lần thử lại cho 0 dòng cũ và đúng một GET danh sách mới khi đóng. |
| AC10 | pass | `extra-fixtures.sh` thử đọc trễ khi đổi bộ lọc, trang, môn, tổ chức và hội thoại. POST 401 sau đổi hội thoại hoặc 200 sau đổi tài khoản không ghi đè phiên mới. Khi quay lại, kết quả của biểu mẫu đã gỡ không hiện lại. |
| AC11 | pass | `authSession.test.ts` và `workspaceApi.test.ts` chặn ghi sai tài khoản, thiếu tenant hoặc CSRF. Phiên local sử dụng cùng origin qua Nginx và Kong, có tiêu đề tenant, Origin và CSRF cho POST. Danh sách có `no-store`. Chuỗi đánh dấu nhận xét không xuất hiện ở URL trang, localStorage, sessionStorage hoặc console. 8 ca proxy và 2 ca bảo vệ đầu ra kiểm thử đạt. |
| AC12 | pass | **R1, R2** đạt qua `feedbackApi.test.ts`, `feedback.fixture.spec.ts`, `course-switch.sh` và `local-review.sh`. Đã thử nhấp lặp, 400/422, 401, 403/404, 429, 503/504, JSON hỏng và mất kết nối. Phiên hết hạn kiểm tra lại một lần. Không tự gửi lại hoặc báo lưu thành công khi kết quả chưa rõ. |
| AC13 | pass | Chromium hiện văn bản HTML, tên nguồn dài và mã học viên. Không tạo thẻ định dạng hoặc liên kết tải từ nội dung. Đã thử câu hỏi 8.000, câu trả lời 16.000 ký tự, nguồn trống và thiếu mốc thời gian. Chi tiết local khớp nhãn nguồn trả về. |
| AC14 | pass | **R3, R4** đạt ở 390, 768 và 1.440 px. Đã thử Tab, Shift+Tab, Enter, Escape, Hủy, nhãn, mô tả, tiêu điểm khi chờ, thành công và lỗi. Ảnh mô phỏng cho thấy đường viền tiêu điểm ở nút mở, mô tả rút và thông báo nằm trong khung. Lời đọc tự động của Orca có giới hạn ghi bên dưới. |
| AC15 | pass | `live.log`, `r1-r4-live.log` và `post-review.log` ghi các bước qua Kong, HTTP, số yêu cầu, RAM, dịch vụ và trạng thái riêng tư cuối. |

## Kiểm tra lại bốn lỗi

- **R1** — Giữ POST chia sẻ trong mô phỏng, chuyển hội thoại 1 → 2 → 1. Chỉ câu trả lời 1 bị khóa. Sau khi hoàn tất, phải chủ động rút mới có POST thứ hai. Thử chiều ngược lại với lệnh rút qua Kong và trì hoãn ở trình duyệt cũng đạt. Đổi từ tất cả môn sang một môn vẫn giữ khóa cho cùng câu trả lời.
- **R2** — Với hạn 15 giây, API chặn tại 14.999 ms, cho phép gửi chủ động từ 15.000 ms. Trên Chromium, quay lại hội thoại, áp dụng lại bộ lọc trống, trở về bộ lọc bị giới hạn và mở lại chi tiết đều không gửi sớm. Một ca riêng trả 429 trễ khi đã đổi môn, chuyển lại tất cả môn và đợi 4 giây. Chỉ có một POST trước khi người dùng thao tác tiếp.
- **R3** — Khi nhấn Enter xác nhận, thông báo đang lưu nhận tiêu điểm. Sau 200, tiêu điểm trở về **Xem lại và chia sẻ** nếu người dùng chưa chuyển đi. Chuyển sang ô chọn hội thoại trong lúc chờ vẫn giữ tiêu điểm tại ô đó. Lỗi 422 hoặc mất kết nối giữ nháp và đưa tiêu điểm đến thông báo.
- **R4** — Trước khi ghi, nút rút đã có mô tả về hiệu lực từ lần tải tiếp theo và việc không thu hồi nội dung đã đọc. Đã kiểm tra bằng tên truy cập, ảnh và nhật ký Orca. Chạy lại 15 ca trình duyệt phản hồi hai lần, đạt 30/30 lượt. Các lượt lặp không cộng vào tổng 381.

## Hai phiên qua Kong local

Dùng hai phiên Chromium độc lập trên `minhtam-pr4`, học viên 390 px và giảng viên 1.440 px. Nginx chuyển `/api/` tới Kong qua HTTPS có kiểm tra chứng chỉ. HTML, CSS và JS trả về trùng từng byte với bản mẫu vừa build `index-B1uSYdRe.js`. Không cần thay `dist`. Trước khi ghi đã kiểm tra hai lượt mẫu, mỗi lượt có một đánh giá riêng tư, 0 bản chụp, không có nhận xét cần giữ.

| Bước | Phản hồi đo được |
| --- | --- |
| Đăng nhập rồi chọn cùng tổ chức và môn | Hai yêu cầu đọc phiên trước đăng nhập trả 401 dự kiến. Lịch sử và danh sách sau đăng nhập trả 200, ban đầu 0 dòng. |
| Mẫu 1 chỉ đổi mức sang tích cực | POST 200, không gửi cờ chia sẻ. Tổng vẫn 0. Escape và Hủy chưa tạo thêm POST. |
| Xác nhận chia sẻ kèm nhận xét thử | POST 200, danh sách 200 có 1 tích cực, tỷ lệ 100%. Chi tiết 200 khớp hỏi đáp, mức, nhận xét và nguồn. |
| Tải lại rồi chỉ đổi mức sang chưa tốt | POST 200, danh sách 200 có 1 chưa tốt, tỷ lệ 0%. Chi tiết 200 còn nhận xét. Lọc tích cực ra 0, xóa bộ lọc về 1. |
| Rút, đóng lúc thử lại, kiểm tra nhận xét | POST 200, chi tiết 404, danh sách 200 trống. Nhận xét vẫn còn khi chưa chọn xóa. |
| Chủ động xóa nhận xét thử rồi lưu riêng tư mẫu 2 | Hai POST 200, danh sách vẫn trống. Kết thúc vòng đầu với 6 POST, không có lỗi trang hay yêu cầu ngoài dự kiến. |
| Vòng riêng xác nhận bằng phím rồi rút khi đổi hội thoại | Hai POST 200. Trong lúc trì hoãn gửi lệnh rút, mẫu 2 chỉnh được, mẫu 1 vẫn khóa. Khi nhả lệnh, mẫu 1 mở khóa. Chi tiết cũ 404, danh sách 200 về 0. |

Sau hai vòng, cả hai đánh giá đều riêng tư, mẫu 1 chưa tốt và mẫu 2 tích cực như ban đầu. Không còn nhận xét thử, mục chia sẻ hay bản chụp. Việc ghi thật có thể cập nhật thời điểm sửa. Không xóa bản ghi để tạo mẫu mới.

**Tài nguyên.** Vòng đầy đủ có 11/22 GiB RAM khả dụng trước và trong khi mở cả hai phiên. 10 container dùng tổng khoảng 939 MiB trước và 941 MiB trong vòng này. Vòng kiểm tra riêng còn 10 GiB khả dụng. Web `/login` trả 200. Auth, Tenant và Document trả 200 cả live và ready. Chat live 200, ready 503 với `config=fail` và `mongodb=ok`. `Settings.is_ready()` trong `services/chat-service/app/core/config.py` kiểm tra cấu hình LLM. Trạng thái này đã có trước lần sửa và không ngăn ghi, xem hay rút phản hồi. Retrieval và worker chưa chạy. Số đo chỉ áp dụng cho luồng phản hồi trên máy này.

## Trợ năng

Lần đầu `timeout 55s bash "$D/orca-confirm.sh"` trả 3 vì thiếu lời đọc **Xem lại phản hồi mẫu**. Để tái hiện, dùng Chromium trên Xvfb ở 390 px với dữ liệu giả, chọn mức, dùng Enter mở xem lại, Tab đến Hủy rồi mở lại và xác nhận. Trong nhật ký lần đầu, cây trợ năng có hai bản ghi tên và vai trò hộp thoại, nhưng phần `SPEECH OUTPUT` không có tên này. Phần giải thích rút và kết quả chia sẻ vẫn được ghi nhận. Chạy lại nguyên lệnh đạt, có tên cả hai lần mở. Có 2 rồi 3 dòng thông báo thành công cho một POST chia sẻ trong hai lượt chạy.

Đối chiếu cùng thao tác mở và đóng trên worktree PR 3 sạch tại `c50c34c` với hộp thoại tài liệu dùng chung `Modal`. PR 3 chưa có màn hình phản hồi. Ở hai vòng so sánh, tên truy cập và tiêu điểm đúng cả 20 lần. Nhật ký đọc tên hộp thoại tài liệu trên PR 3 ghi nhận 5/5 rồi 1/5. Hộp thoại phản hồi có 5/5 trên bản hiện tại và 5/5 trên bản lưu trước khi sửa R1–R4. Nhật ký của vòng Test trước cũng từng thiếu tên ở lần chạy đầu. Đây là hiện tượng không ổn định đã quan sát trước lần sửa, có thể liên quan đến thời điểm xử lý sự kiện trợ năng. Chưa đủ bằng chứng xác định nguyên nhân. Không thấy mất tiêu điểm sau xác nhận như R3. AC14 đạt theo tiêu chí thao tác, nhãn và thông báo truy cập được. Chỉ kiểm tra nhật ký của Orca, chưa nghe trực tiếp hoặc thử trình đọc khác.

## Lệnh và mã thoát

Các lệnh npm dưới đây chạy từ `apps/web` với `D=../../.test-data/pr4/test-review-w6JA8n`. Mỗi thư mục build tách khỏi `dist` đang phục vụ.

| Lệnh | Kết quả | Đo được |
| --- | --- | --- |
| `npm run typecheck` | pass · 0 | TypeScript đạt |
| `npm test -- --run` | pass · 0 | 285/285, 20 tệp |
| `npm run test:e2e` | pass · 0 | 7/7 demo và Auth tắt |
| `npm run test:e2e -- --config playwright.auth.config.ts` | pass · 0 | 14/14 Auth mô phỏng |
| `npm run test:e2e -- --config playwright.workspace.config.ts` | pass · 0 | 37/37, gồm 15 ca phản hồi |
| `npm run test:e2e -- --config playwright.workspace.config.ts feedback.fixture.spec.ts --repeat-each=2 --workers=3` | pass · 0 | 30/30 lượt kiểm tra độ ổn định |
| `npm run build -- --outDir "$D/build-check"` | pass · 0 | `index-Bxh-yLK_.js`, không có mã hội thoại local |
| Build mẫu bằng lệnh bên dưới | pass · 0 | `index-B1uSYdRe.js`, đúng hai mẫu |

```bash
VITE_PUBLIC_API_BASE_URL='' VITE_REAL_AUTH_ENABLED=true VITE_DOCUMENT_READS_ENABLED=true VITE_FEEDBACK_REVIEW_ENABLED=true VITE_FEEDBACK_SAMPLE_TURNS='[{"tenantId":"00000000000000000000a100","courseId":"00000000000000000000c100","conversationId":"conv-local-1","questionId":"q-1","answerId":"a-1"},{"tenantId":"00000000000000000000a100","courseId":"00000000000000000000c100","conversationId":"conv-local-2","questionId":"q-2","answerId":"a-2"}]' npm run build -- --outDir "$D/build-sample"
```

Các lệnh còn lại chạy từ gốc worktree với `D=.test-data/pr4/test-review-w6JA8n`. Kịch bản tạm và nhật ký ở trong `D`. Tệp `results` ghi trạng thái từng lượt.

| Lệnh | Kết quả | Đo được |
| --- | --- | --- |
| `git status --short --branch -uall`, `git diff`, `git diff --cached`, `git diff --stat`, `git diff --check`, `git diff --cached --check` và `timeout 30s git ls-remote --heads origin main feat/frontend-dashboard-documents feat/frontend-feedback-review` | pass · 0 mỗi lệnh | Xác minh nhánh, nội dung chưa commit và mốc PR 3 |
| `git ls-files -mo --exclude-standard -z -- apps/web \| sort -z \| xargs -0 -r sha256sum > "$D/web.sha256"`, `sha256sum --check --quiet "$D/web.sha256"` | pass · 0 | Danh sách mã băm khớp bản Cook |
| `docker build -t minhtam-web:pr4-test-w6ja8n --build-arg VITE_REAL_AUTH_ENABLED=true --build-arg VITE_DOCUMENT_READS_ENABLED=true --build-arg VITE_FEEDBACK_REVIEW_ENABLED=true --build-arg VITE_PUBLIC_API_BASE_URL= apps/web` | pass · 0 | Build image riêng, không cập nhật dịch vụ |
| `FE_GATEWAY_IMAGE=minhtam-web:pr4-test-w6ja8n node --test apps/web/test/gateway-deployment.test.mjs` | pass · 0 | 8/8, gồm Nginx trong container tạm, không bỏ qua ca nào |
| `node --test apps/web/test/live-auth-artifacts.test.mjs` | pass · 0 | 2/2 tình huống lỗi mô phỏng, kiểm tra đầu ra của trình chạy |
| `bash "$D/chat-check.sh"`, `bash "$D/chat-scope.sh"` | pass · 0 mỗi lệnh | 22/22 trong `tests/integration/test_feedback_review.py` và 6/6 ca liên quan đến chủ sở hữu, tenant, POST và CSRF |
| `bash "$D/flags.sh"` | pass · 0 | Ba lần build tắt từng cờ và thử ẩn danh |
| `bash "$D/extra-fixtures.sh"`, `bash "$D/fields.sh"`, `bash "$D/cooldown.sh"`, `bash "$D/retry.sh"` | pass · 0 mỗi lệnh | Đọc trễ, đổi phạm vi, trường nhập, hạn chờ, Hủy và đóng khi thử lại |
| `bash "$D/synthetic-layout.sh"`, `timeout 45s bash "$D/course-switch.sh"` | pass · 0 mỗi lệnh | Ảnh mô phỏng, đổi môn khi đang gửi, 429 trễ, mất kết nối, tiêu điểm bàn phím và ô tìm kiếm |
| `bash .test-data/pr4/cook-review-WPnX6a/status.sh`, `bash "$D/local-full.sh"`, `bash "$D/local-review.sh"`, `bash "$D/status.sh"` sau mỗi vòng | pass · 0 mỗi lệnh | Đúng bản web, đúng mẫu ban đầu, 6 rồi 2 POST và xác minh sau khi rút |
| `curl -sS -o /dev/null -w '%{http_code}\n' http://localhost:5174/login`, `free -h`, `docker compose -p minhtam-pr4 ps -a --format '{{.Service}} {{.State}} {{.Health}} {{.ExitCode}}'`, `docker stats --no-stream --format '{{.Name}} {{.MemUsage}}'` | pass · 0 mỗi lệnh | Web trả 200, 10 container chạy và hai tác vụ khởi tạo kết thúc với mã 0. Chat ready 503 được ghi riêng. |
| `timeout 55s bash "$D/orca-confirm.sh"` | **fail · 3**, sau đó **pass · 0** | Thiếu lời đọc tên hộp thoại ở lần đầu. Không thay điều kiện kiểm tra. |
| Build mẫu tại `../thanh-tam-tam-linh-fe-dashboard-documents/apps/web` theo lệnh trên với `D` tuyệt đối và `--outDir "$D/build-base"`, `timeout 65s bash "$D/orca-compare.sh"`, `timeout 65s bash "$D/orca-previous.sh"` | pass · 0 mỗi lệnh | PR 3 và hai bản PR 4 có tên truy cập và tiêu điểm đúng. Số lần đọc tên xem ở phần Trợ năng. |

**Cách tính tổng.** 285 Vitest + 58 Playwright + 10 ca Node của web + 28 Chat = 381. Hai kịch bản Chat dùng bộ công cụ tạm kiểm tra theo `uv.lock`, gắn mã nguồn chỉ đọc và chạy MongoDB 7.0.24 riêng trong mạng cô lập. Một số phụ thuộc HTTP của Chat được mô phỏng. Không cộng các lần chạy lặp, kiểm tra tạm, so sánh PR 3 hay kiểm tra bằng Orca vào tổng.

**Cảnh báo và phần chưa kiểm tra.** Vite cảnh báo không tự dọn thư mục build ngoài gốc. Docker cảnh báo tên biến `VITE_REAL_AUTH_ENABLED` ở ARG và ENV, giá trị là cờ boolean công khai. Chat có cảnh báo ngừng hỗ trợ API OpenTelemetry và Starlette. Web chưa khai báo lệnh lint hoặc format riêng. Không chạy bộ Node gốc hoặc OPA vì thay đổi chỉ thuộc web và tài liệu. Không chạy bộ Auth live độc lập, luồng đăng nhập thật ở đây dùng hai tài khoản mẫu qua Kong local. Kiểm tra phân tách tenant thuộc bộ Chat và mô phỏng, chưa có hai tenant qua Kong dùng chung. Chưa đo AI, xung đột giữa tab hoặc ghi đồng thời qua tải lại toàn trang. Chỉ bật chia sẻ trên hai lượt giả đã đối chiếu. Gateway dùng chung còn phụ thuộc các route khác với cấu hình local.

**Đề xuất** chuyển sang `$review` lại trên đúng bản `f50e5f9d…`. Giữ giới hạn chia sẻ theo phương án B và theo dõi lời đọc Orca.

---

## Lưu trữ các vòng Test trước khi sửa R1–R4

Các kết luận dưới đây áp dụng cho các bản cũ. Kết quả sau sửa ở đầu báo cáo.

# PR 4 — Kiểm thử lại phản hồi và quyền chia sẻ ngày 13/12/2026

**PASS · 15/15 tiêu chí trong phạm vi B.** Hai lỗi AC09 và AC14 của vòng trước đã được sửa. TypeScript, bản build mặc định, bản build mẫu và 363 ca tự động đều đạt. Đã thử thêm trên Chromium bằng hai phiên qua Kong local. Có một lưu ý về độ ổn định khi Orca đọc tên hộp thoại. Đề xuất chuyển sang `$review` và giữ chia sẻ giới hạn ở hai lượt mẫu.

[Kế hoạch, mục 8 và 10](../../plans/2026-12-13/frontend-feedback-review.md) · [Bàn giao](../../handoffs/2026-12-13-frontend-feedback-review.md) · [Thử hai phiên](../../engineering/frontend-feedback-review.md) · [Web local](http://localhost:5174/login)

## Phạm vi kiểm thử lại

- Nhánh `feat/frontend-feedback-review` ở `c50c34c3ebc41ef3e3e0e604ccc83df4e995ecca`, trùng PR 3 trên remote khi kiểm tra. Commit cha là `a5002d2`, trùng `main` trên remote. Đã kiểm tra diff, staging trống và 26 tệp web chưa commit, gồm 14 tệp sửa và 12 tệp mới. Không có thay đổi trong `services`, `contracts` hay `infrastructure`.
- SHA-256 của tập tệp web là `b994008c43d9a3b52785598a41827cf0e5cb5e12157d95f84ba4189b9bbe0e30`, khớp bản sửa sau Cook. Đối chiếu trước và sau bằng `git ls-files -m -o --exclude-standard -z -- apps/web | sort -z | xargs -0 -r sha256sum | sha256sum`. Không sửa mã sản phẩm, bộ test dự án, cấu hình dịch vụ hay bản đang phục vụ.
- Linux, Node 24.14.0, npm 11.9.0, Chromium của Playwright, Orca 42.0, Docker, Python 3.11.18. Vòng thật chỉ chạy trên dữ liệu giả của `minhtam-pr4` qua Nginx và Kong. Không lưu ảnh, video hay trace từ phiên đăng nhập thật. Các kiểm tra giao diện có ảnh và nhật ký Orca dùng API mô phỏng cô lập.

## Đối chiếu tiêu chí sau sửa

| Mã | Kết quả | Bằng chứng của vòng này |
| --- | --- | --- |
| AC01 | pass | `flags.sh` tắt lần lượt từng cờ và thử phiên ẩn danh. Cả bốn trường hợp có 0 yêu cầu phản hồi và lịch sử. Bản mặc định không chứa hai mã hội thoại mẫu. `feedbackIntent.test.ts` từ chối cấu hình sai, trùng, khác origin và ngoài loopback. |
| AC02 | pass | Học viên đọc hai hội thoại có một biểu mẫu cho mỗi câu trả lời, không gọi danh sách quản trị. `extra-fixtures.sh` đổi hai trang hội thoại và tin nhắn. `WorkspacePage.test.tsx` kiểm tra lịch sử trống. `chat-scope.sh` kiểm tra quyền chủ sở hữu và tenant. |
| AC03 | pass | `feedbackIntent.test.ts` và `AnswerFeedback.test.tsx` kiểm tra bắt buộc đánh giá, khoảng trắng, 1.999/2.000/2.001 ký tự. `fields.sh` chặn 2.001 ký tự ngoài BMP và cho gửi 2.000 ở cả ba độ rộng. |
| AC04 | pass | Qua Kong, hai POST chỉ gửi `rating`. Lần đầu vẫn riêng tư. Lần sau tải lại và đổi mức vẫn giữ đúng mã, nhận xét và consent. Với dữ liệu chưa từng ghi, `test_feedback_consent_legacy_private_opt_in_and_withdraw` trên MongoDB tạm xác nhận tổng 0 khi chỉ gửi mức. |
| AC05 | pass | Qua Kong, bản xem lại có người xem, câu hỏi, trả lời, nguồn và nhận xét mẫu. Escape và **Hủy** không ghi và giữ bản nháp. Sửa, mở lại, xác nhận mới phát sinh một POST `true`. `extra-fixtures.sh` kiểm tra lượt ngoài cấu hình. |
| AC06 | pass | Sau POST `false`, chi tiết cũ trả 404, danh sách và số liệu về 0. Đối chiếu chỉ đọc xác nhận bỏ trường `comment` giữ nguyên nhận xét riêng tư. Chọn xóa rõ ràng mới gửi chuỗi rỗng. |
| AC07 | pass | `feedbackIntent.test.ts` kiểm tra phạm vi cá nhân, kết hợp, thiếu môn, sai lượt, nguồn không rõ và 0/20/21 nguồn. `AnswerFeedback.test.tsx` không gửi phương án khác sau 422. Chat từ chối liên kết không hợp lệ và nguồn vượt giới hạn. |
| AC08 | pass | `feedbackApi.test.ts` và `ReviewPage.test.tsx` kiểm tra 100/101 ký tự, ngày biên, khoảng đảo, tổng và một GET. Mô phỏng ba vai trò duyệt, hai môn, 11 dòng và trang sau rỗng. Qua Kong phân biệt 100%, 0% và chưa có tỷ lệ khi lọc. |
| AC09 | pass | Đối chiếu mã và môn qua `feedbackApi.test.ts`. Năm ca `ReviewPage.test.tsx` bao gồm kết quả chi tiết đến muộn và thử lại thành công. Sáu tổ hợp 403/404 mô phỏng và 404 thật qua Kong đều không hiện lại dòng cũ. Mỗi lần đóng khi thử lại có đúng một GET danh sách. |
| AC10 | pass | `extra-fixtures.sh` giữ rồi trả muộn GET sau đổi hội thoại, trang, bộ lọc, môn và tenant. POST 401 sau đổi hội thoại không kiểm tra lại phiên khác. POST 200 sau đổi tài khoản không hiện thông báo cũ. |
| AC11 | pass | Kiểm tra cùng origin, tenant và có CSRF trên POST qua Kong, danh sách có `no-store`. Dấu nhận xét thử không xuất hiện trong URL điều hướng, localStorage, sessionStorage hay console. `authSession.test.ts`, `workspaceApi.test.ts` và `chat-scope.sh` kiểm tra thiếu CSRF và sai chủ thể ở từng lớp. |
| AC12 | pass | Mô phỏng 400, 401, 403, 404, 422, 429, 503, 504, JSON hỏng và mất kết nối. Nhấp lặp chỉ gửi một POST. Phiên hết hạn đang dùng kiểm tra lại một lần. `cooldown.sh` xác nhận còn khóa ở 1,4 giây khi phải chờ 2 giây. `fields.sh` xác nhận lỗi trường giữ nháp và cho sửa lại. |
| AC13 | pass | Chi tiết thật có mã học viên và nhãn nguồn. `feedback.fixture.spec.ts`, `fields.sh` và `extra-fixtures.sh` kiểm tra văn bản đánh dấu, hỏi 8.000, đáp 16.000 ký tự, thiếu ngày chia sẻ, nguồn dài hoặc trống. Không sinh thẻ HTML, liên kết hay nguồn giả. |
| AC14 | pass | 390, 768 và 1.440 px đạt kiểm tra tràn ngang, tương phản nhãn đã chọn, bàn phím, Escape và **Hủy**. Tiêu điểm về nút mở hoặc **Tìm phản hồi** khi dòng biến mất. Orca nhận tên, vai trò, tiêu điểm, thông báo ghi và lỗi. Có giới hạn về lời đọc tự động bên dưới. |
| AC15 | pass | Đã đo trước, trong và sau khi chạy hai phiên, kiểm tra sức khỏe và ghi lại kết quả từng bước dưới đây. |

## Vòng đầy đủ qua Kong local

Hai phiên Chromium độc lập, học viên 390 px và giảng viên 1.440 px, cùng tổ chức và môn mẫu. Mỗi mẫu đã có một đánh giá riêng tư. Mẫu 1 ban đầu ở mức chưa tốt, nhận xét trống. Mẫu 2 ở mức tích cực. Đầu và cuối đều có 0 mục chia sẻ, 0 bản chụp review. Mọi lần ghi đều qua giao diện. Chỉ đọc số đếm và đối chiếu điều kiện của hai mẫu trong MongoDB. Hai phản hồi 401 khi chưa đăng nhập là dự kiến.

| Bước | Phản hồi dịch vụ và kết quả quan sát |
| --- | --- |
| Mở lịch sử và danh sách | GET 200, tổng 0, chưa có tỷ lệ. Lịch sử khớp môn, mã cặp hỏi đáp và nguồn chính thức. |
| Mẫu 1, chỉ lưu tích cực | POST 200 chỉ có `rating`. Tổng 0. |
| Mở rồi hủy, sửa nháp, xác nhận chia sẻ | Cả hai cách hủy đều không ghi. POST 200 có `true` và nhận xét mẫu. Tổng 1, tích cực 1, tỷ lệ 100%. Chi tiết 200, nội dung khớp bản xem lại. |
| Tải lại, chỉ đổi mức sang chưa tốt | POST 200 chỉ có `rating`. Tổng 1, chưa tốt 1, tỷ lệ 0%. Chi tiết 200, giữ nguyên mã và nhận xét. |
| Lọc tích cực và xóa bộ lọc | Hai GET 200, tổng 0 rồi trở lại 1. |
| Rút chia sẻ, mở chi tiết cũ | POST 200 với `false` và không có `comment`. GET chi tiết trả 404. Nhận xét riêng tư còn nguyên và bản chụp đã bị loại bỏ. |
| **Thử lại** rồi Escape khi đang chờ | Chỉ trì hoãn lần GET thử lại trong trình duyệt. Không hiện số liệu cũ khi chờ, 0 dòng cả trong và sau lúc đóng. Đúng một GET danh sách tự động, hiển thị trống và tiêu điểm về ô tìm kiếm. Làm mới thủ công trả 200, tổng 0. |
| Xóa nhận xét do chính vòng thử tạo | Chọn xóa rồi lưu riêng tư. POST 200 với `comment` là chuỗi rỗng. Tổng 0. |
| Mẫu 2, lưu riêng tư | POST 200 với `false`. Tổng 0. Không có lỗi trang hoặc yêu cầu ngoài dự kiến. |

Vòng đầy đủ có **6 POST 200**. Tính thêm lần chạy dừng do lỗi kịch bản và bước khôi phục bên dưới, toàn bộ đợt kiểm thử có **10 POST 200** vào hai mẫu. Không xóa bản ghi. Các mốc cập nhật có thể thay đổi sau khi ghi lại.

### Tài nguyên và dịch vụ

| Thời điểm | RAM khả dụng trên 22 GiB | Tổng RAM của 10 container | Swap đã dùng |
| --- | --- | --- | --- |
| Ngay trước vòng đầy đủ | 11 GiB | 0,95 GiB | 239 MiB |
| Hai phiên đang mở sau khi chia sẻ | 10 GiB | 1,03 GiB | 239 MiB |
| Sau khi rút và kết thúc | 10 GiB | 0,96 GiB | 239 MiB |

- RAM đủ cho hai phiên thử phản hồi nhẹ. Chưa đo tải AI hoặc nhiều người dùng đồng thời. Web, Kong, Auth, Tenant và MongoDB báo healthy. OPA, Redis, S3, Document và Chat đang chạy. Hai tiến trình khởi tạo kết thúc mã 0. Nginx bật xác minh TLS đến Kong. HTML, JS và CSS khớp từng byte với bản mẫu vừa build. Trang đăng nhập trả 200.
- Auth, Tenant và Document trả 200 cho cả `/health/live` và `/health/ready` tại cổng nội bộ 8080. Chat tại 8000 trả live 200, ready 503 với `config=fail`, `mongodb=ok`. [Điều kiện readiness](../../../services/chat-service/app/core/config.py) yêu cầu cấu hình LLM. Tình trạng này có từ [Scout](2026-12-13-frontend-feedback-review-scout.md). Retrieval và worker chưa chạy. Luồng phản hồi mẫu ở trên vẫn hoạt động.

## Hồi quy, lỗi trong quá trình đo và giới hạn

- **AC09** từng làm hiện lại câu hỏi cũ nếu đóng lúc thử lại sau 403/404. Đã tái hiện đúng trình tự với bản mới. Dữ liệu cũ vẫn ẩn đến khi danh sách mới trả về. Trong mô phỏng, lần GET danh sách mới trả 403 nếu mất quyền hoặc 200 rỗng nếu rút. Trong vòng thật, Chat trả 404 cho chi tiết đã rút. Không tái hiện lỗi trên bản sửa.
- **AC14** từng mất tiêu điểm khi nhấn Enter tại **Hủy**. Cả ba kích thước đều trả tiêu điểm đúng và giữ nháp. Trong Xvfb với dữ liệu giả, Orca nhận đúng tên hộp thoại, nhận nút đóng rồi **Hủy** và ghi nhận tiêu điểm về nút mở. Lần kiểm tra lời đọc đầu tiên thiếu tên hộp thoại trong nhật ký phát lời dù cây trợ năng có tên và tiêu điểm đúng. Giữ nguyên điều kiện, chạy lại đạt. Trong lần đối chiếu riêng, có lời đọc tên ở 5/5 lần mở hộp thoại phản hồi và 0/5 lần mở hộp thoại tài liệu trên PR 3. Tên truy cập và tiêu điểm chính xác cả 10 lần. Đây là hai luồng khác nhau dùng chung `Modal`. Không đủ bằng chứng quy nguyên nhân cho PR 4. Có lần Orca ghi lặp lời báo lưu hoặc lỗi dù chỉ gửi một lần. Đánh giá AC14 theo thao tác, nhãn, tiêu điểm và thông báo truy cập được. Cần theo dõi tính ổn định của lời đọc. Đã xem nhật ký phát lời Orca, chưa nghe âm thanh hoặc kiểm tra trên trình đọc màn hình khác.
- **Kịch bản thử local** đầu tiên gửi nhận xét nhưng giữ điều kiện kiểm tra nhận xét trống của lần Cook. Sau hai POST thành công, kiểm tra chi tiết dừng dù GET trả 200. Kịch bản đã rút bằng POST thứ ba. Bước xác minh nhận xét trống thất bại vì rút vẫn giữ nhận xét. Bộ đối chiếu ban đầu thiếu ký hiệu chỉ chữ số nên chặn thao tác dọn. Xác nhận lại mẫu, thời điểm, nội dung thử và trạng thái riêng tư rồi xóa đúng nhận xét thử qua giao diện bằng POST thứ tư. Đã sửa riêng kịch bản ngoài dự án để so đúng nhận xét đã gửi ở cả JSON và giao diện. Vòng đầy đủ sau đó đạt. Không thay điều kiện kiểm thử trong kho.
- **Mốc đối chiếu** là bản build riêng từ `c50c34c` dùng cùng phụ thuộc và cờ. PR 3 không có trang `/workspace/feedback` cho cả hai vai trò. Trang tài liệu vẫn có hộp thoại dùng chung. Đã gỡ worktree tạm. Không phát hiện hồi quy trong bộ demo, đăng nhập, tài liệu hoặc dashboard.
- **Giới hạn** gồm 403 chi tiết chỉ mô phỏng ở giao diện, cách ly tenant và CSRF được kiểm ở lớp ứng dụng và các ca Chat cô lập. Chưa chạy nhiều tenant qua Kong dùng chung. Một số phụ thuộc của Chat dùng đối tượng thay thế. Cấu hình Kong local có route bổ sung. Vẫn thiếu API đọc lại consent, nhận xét và lý do cũ khi xác nhận. Chưa phát hiện xung đột ghi giữa các tab. Chưa mở chia sẻ dữ liệu thật.

## Lệnh và kết quả kiểm thử lại

Đặt `D=.test-data/pr4/retest-sITAfG` tại gốc worktree. Kịch bản bổ sung, nhật ký đã lược dữ liệu và đầu ra build nằm trong thư mục được Git bỏ qua này. Các kịch bản ghi chỉ dùng cho hai mẫu cô lập khi không có người khác đang thử. Các lệnh npm sau chạy tại `apps/web`, với `out=../../.test-data/pr4/retest-sITAfG`.

| Lệnh trong web | Trạng thái và mã thoát | Kết quả |
| --- | --- | --- |
| `npm run typecheck` | pass · 0 | TypeScript đạt |
| `npm test -- --run` | pass · 0 | 282/282, 20 tệp |
| `npm run test:e2e` | pass · 0 | 7/7 demo |
| `npm run test:e2e -- --config playwright.auth.config.ts` | pass · 0 | 14/14 Auth |
| `npm run test:e2e -- --config playwright.workspace.config.ts` | pass · 0 | 32/32 gồm 10 ca phản hồi |
| `npm run build -- --outDir "$out/build-check"` | pass · 0 | Mặc định, JS `index-Cv_JlgbF.js` |
| `npm run build -- --outDir "$out/build-sample"` với môi trường bên dưới | pass · 0 | JS `index-VgjF8XjG.js` |
| Lint và format | skip | Không có script trong manifest web |

Môi trường và lệnh build mẫu local

```bash
VITE_PUBLIC_API_BASE_URL='' VITE_REAL_AUTH_ENABLED=true VITE_DOCUMENT_READS_ENABLED=true VITE_FEEDBACK_REVIEW_ENABLED=true VITE_FEEDBACK_SAMPLE_TURNS='[{"tenantId":"00000000000000000000a100","courseId":"00000000000000000000c100","conversationId":"conv-local-1","questionId":"q-1","answerId":"a-1"},{"tenantId":"00000000000000000000a100","courseId":"00000000000000000000c100","conversationId":"conv-local-2","questionId":"q-2","answerId":"a-2"}]' npm run build -- --outDir ../../.test-data/pr4/retest-sITAfG/build-sample
```

| Lệnh tại gốc worktree | Trạng thái và mã thoát | Kết quả |
| --- | --- | --- |
| `git status --short --branch -uall`, `git diff`, `git diff --cached`, `git diff --check`, `git diff --cached --check`, `git ls-remote --heads origin main feat/frontend-dashboard-documents feat/frontend-feedback-review` | pass · 0 | Phạm vi đúng, staging trống, mốc nhánh từ xa khớp |
| `bash "$D/chat-check.sh"` và `bash "$D/chat-scope.sh"` | pass · 0 mỗi lệnh | 22/22 ca phản hồi và 6/6 ca chủ sở hữu, tenant, ghi và CSRF. Python dùng gói đã kiểm tra SHA-256 theo `uv.lock`, MongoDB 7.0.24 tạm biệt lập. |
| `bash "$D/flags.sh"` | pass · 0 | Ba bản tắt từng cờ và một phiên ẩn danh |
| `timeout 45s bash "$D/extra-fixtures.sh"`, `timeout 45s bash "$D/cooldown.sh"`, `timeout 45s bash "$D/fields.sh"` | pass · 0 mỗi lệnh | Đổi phạm vi, phân trang, lỗi và nhập liệu |
| `timeout 45s bash "$D/retry.sh"`, `timeout 45s bash "$D/synthetic-layout.sh"` | pass · 0 mỗi lệnh | 6/6 tổ hợp thử lại, 3/3 lần hủy. Đã xem ảnh mô phỏng của học viên và giảng viên. |
| `bash "$D/local.sh"`, `bash "$D/status.sh"` | fail · 1 mỗi lệnh | Kỳ vọng sai về nhận xét, đã rút chia sẻ |
| `bash "$D/clear-own.sh"`, `bash "$D/clear-verified.sh"` | fail · 1 rồi pass · 0 | Điều kiện nhận diện chặn ghi, sau khi sửa đã khôi phục nhận xét trống |
| `bash "$D/local-full.sh"`, `bash "$D/status.sh"` | pass · 0 mỗi lệnh | 6 lần ghi đạt, kiểm tra trạng thái trước và sau đạt |
| `free -h`, `docker compose -p minhtam-pr4 ps -a --format '{{.Service}} {{.State}} {{.Health}} {{.ExitCode}}'`, `docker stats --no-stream --format '{{.Name}} {{.MemUsage}}'`, `curl -sS -o /dev/null -w '%{http_code}\n' http://localhost:5174/login` | 0 mỗi lệnh | Tình trạng chi tiết trong bảng tài nguyên. Kết quả HTTP ready của Chat ghi riêng. |
| `git worktree add --detach /tmp/pr4-retest-E4YWoN/base c50c34c`, `npm run build -- --outDir "$D/build-base"` tại web của bản gốc với `D` tuyệt đối và cùng môi trường mẫu, `bash "$D/baseline.sh"`, `git worktree remove /tmp/pr4-retest-E4YWoN/base` | pass · 0 mỗi lệnh | Build khớp bản PR 3 trước đây. Không có luồng phản hồi để chạy trên mốc gốc. |
| `timeout 40s bash "$D/orca.sh"`, `timeout 40s bash "$D/orca2.sh"` | fail · 1 mỗi lệnh | Kịch bản tạm thiếu khối `try`, đường dẫn socket dài. Lần sau Chromium chọn Wayland trong môi trường X11. |
| `timeout 40s bash "$D/orca-x11.sh"` | pass · 0 | Sửa kịch bản, dùng X11 và đường dẫn ngắn. Kiểm tra bàn phím và sự kiện truy cập. |
| `timeout 40s bash "$D/orca-status.sh"` | fail · 3 rồi pass · 0 | Lần đầu thiếu lời đọc tên hộp thoại, lần sau cùng lệnh đạt cả tên, Hủy, lưu thành công và lỗi |
| `timeout 55s bash "$D/orca-compare.sh"` | pass · 0 | Đối chiếu tên truy cập và tiêu điểm 5 lần mỗi phiên bản. Lời đọc được tính riêng. |
| Các script npm gốc, OPA và Playwright đăng ký live riêng | skip | Không thay Node hoặc policy, không có `opa` trong PATH. Đã đăng nhập hai phiên trực tiếp, không cần đăng ký thêm. |

Vite cảnh báo thư mục ngoài gốc không tự dọn. Playwright cảnh báo cờ màu. Pytest báo cảnh báo ngừng hỗ trợ API của OpenTelemetry và Starlette. Môi trường màn hình ảo không nối âm thanh máy thật. Các cảnh báo này không chặn kiểm tra chức năng.

---

## Lưu trữ kết quả trước khi sửa AC09 và AC14

Phần dưới giữ nguyên báo cáo vòng trước trên bản `d81da541…` để đối chiếu. Kết luận hiện hành nằm ở đầu tệp.

# PR 4 — Kiểm thử phản hồi và quyền chia sẻ ngày 13/12/2026

**FAIL · 13/15 tiêu chí đạt.** Cần sửa AC09 và AC14 trước khi chuyển sang review. Các bộ kiểm thử sẵn có đạt 357/357 ca. Hai lỗi xuất hiện trong các tình huống bổ sung trên Chromium. AC09 được xác nhận thêm qua Kong local.

- [Kế hoạch đã duyệt, mục 8 và 10](../../plans/2026-12-13/frontend-feedback-review.md) · [Bàn giao](../../handoffs/2026-12-13-frontend-feedback-review.md) · [Hướng dẫn thử hai phiên](../../engineering/frontend-feedback-review.md)
- Nhánh `feat/frontend-feedback-review` ở `c50c34c3ebc41ef3e3e0e604ccc83df4e995ecca`. Kiểm tra bản chưa commit gồm 14 tệp web sửa và 12 tệp web mới, không có tệp trong staging. Đã đọc diff, tệp mới, hợp đồng Chat và mã xử lý liên quan. Không có thay đổi trong `services`, `contracts` hoặc `infrastructure`.
- Máy Linux dùng Node 24.14.0, npm 11.9.0, Chromium, Python 3.11 và Docker. Trình duyệt đọc bản mẫu local qua Nginx và Kong tại [trang đăng nhập](http://localhost:5174/login). Chỉ dùng dữ liệu giả. Không ghi trace, ảnh hay video của phiên đăng nhập local.
- SHA-256 của tập thay đổi web trước và sau kiểm tra là `d81da541af8bf69e0cd58a1c00af651070f8c91f35d5d9f9b25320ad934e46e2`. Lệnh tính là `git ls-files -m -o --exclude-standard -z -- apps/web | sort -z | xargs -0 -r sha256sum | sha256sum`.

## Hai lỗi cần sửa

### AC09 — Danh sách cũ hiện lại sau khi rút chia sẻ hoặc mất quyền

**Ưu tiên cao.** Dòng chứa câu hỏi, mã học viên, môn học, mức đánh giá và số liệu cũ có thể hiện lại sau khi dịch vụ đã trả 404 hoặc 403. Không quan sát thấy API cấp lại nội dung chi tiết đã rút.

1. Chia sẻ lượt mẫu rồi cho giảng viên mở danh sách. Giữ danh sách đó, cho học viên rút chia sẻ.
2. Giảng viên mở **Xem chi tiết** từ dòng cũ. GET trả 404. Giao diện báo lỗi và ẩn danh sách đúng lúc này.
3. Làm chậm lần GET chi tiết kế tiếp, bấm **Thử lại**, rồi nhấn Escape khi còn thông báo kiểm tra quyền.
4. Quan sát câu hỏi cũ trong danh sách. Bấm **Làm mới** để đọc lại trạng thái thật.

**Kết quả qua Kong.** Giao diện hiện lại một dòng trong lúc chờ và sau khi đóng. Không có GET tự động cho danh sách. Làm mới thủ công trả 200 với tổng 0. Chỉ can thiệp vào thời điểm chuyển yêu cầu thử lại. Phản hồi 404 ban đầu, POST rút và GET danh sách đều từ dịch vụ local.

**Kết quả mô phỏng.** Với từng mã 403 và 404 tại 390, 768 và 1.440 px, 10 dòng cũ xuất hiện lại ở cả 6 lần thử. Mỗi lần đều có 0 GET danh sách sau khi đóng lúc đang chờ. Khi đóng trực tiếp từ trạng thái lỗi, chức năng tải lại hiện có hoạt động đúng.

**Nguyên nhân có khả năng cao** nằm ở [ReviewPage.tsx](../../../apps/web/src/features/feedback/pages/ReviewPage.tsx) dòng 28–30, 63 và 83–85. Cả điều kiện ẩn danh sách và yêu cầu tải lại khi đóng đều phụ thuộc vào `detail.isError`. Khi thử lại, truy vấn chuyển sang chờ và điều kiện đó mất hiệu lực. Cần giữ danh sách cũ ẩn sau lần từ chối cho đến khi có kết quả mới hợp lệ, kể cả khi đóng giữa chừng. Thêm ca hồi quy cho cả hai mã và hai thời điểm đóng.

### AC14 — Hủy bản xem lại làm mất tiêu điểm bàn phím

1. Trong hội thoại mẫu, chọn mức đánh giá, đặt tiêu điểm ở **Xem lại và chia sẻ** và nhấn Enter.
2. Nhấn Tab đến **Hủy**, nhấn Enter. Kiểm tra phần tử đang nhận tiêu điểm sau khi hộp thoại đóng.
3. Lặp lại bằng Escape để đối chiếu.

**Kết quả mô phỏng.** Ở 390, 768 và 1.440 px, Hủy gửi 0 POST nhưng tiêu điểm về `BODY` cả 3 lần. Escape trả tiêu điểm đúng nút mở. Người dùng bàn phím có thể mất vị trí trong hội thoại dài.

[AnswerFeedback.tsx](../../../apps/web/src/features/feedback/components/AnswerFeedback.tsx) dòng 106, 111 và 123 bỏ hộp thoại khỏi cây giao diện trực tiếp khi bấm Hủy. Đường Escape trong [Modal](../../../apps/web/src/shared/ui/Primitives.tsx) dòng 140–159 gọi `dialog.close()` trước khi gỡ. Cần kiểm tra trả tiêu điểm bằng cả hai thao tác sau khi sửa.

### Đối chiếu PR 3

Đã dùng `git worktree add --detach /tmp/pr4-baseline-dnfwGP/base c50c34c` và cùng phụ thuộc web, build cùng cờ mẫu ở thư mục riêng, rồi chạy lại kịch bản xác định hai luồng. Cả học viên và giảng viên đều gặp trang 404 ngay tại `/workspace/feedback` trên PR 3. Không có luồng tương ứng để tiếp tục đến bước lỗi. Hai lỗi thuộc luồng PR 4 mới. Không có bằng chứng về hồi quy trên luồng tài liệu PR 3. Đã gỡ worktree thử. Trạng thái 503 của Chat đã được ghi trong [Scout](2026-12-13-frontend-feedback-review-scout.md) trước Cook.

## Đối chiếu tiêu chí

| Mã | Kết quả | Bằng chứng |
| --- | --- | --- |
| AC01 | pass | Ba bản build lần lượt tắt từng cờ và phiên ẩn danh đều có 0 yêu cầu lịch sử, 0 yêu cầu phản hồi. Demo đạt. `feedbackIntent.test.ts` từ chối cấu hình thiếu, trùng, khác origin và host ngoài local. |
| AC02 | pass | Học viên local đọc đúng hai lượt, một biểu mẫu cho mỗi câu trả lời, không gọi danh sách quản trị. Mô phỏng hai trang hội thoại, hai trang tin nhắn và danh sách trống. Chat kiểm tra chủ sở hữu và cách ly tenant trên MongoDB tạm. |
| AC03 | pass | `AnswerFeedback.test.tsx` và `feedbackIntent.test.ts` kiểm tra thiếu đánh giá, chuỗi trắng, 1.999, 2.000, 2.001 ký tự và Unicode ngoài BMP. Quá giới hạn không ghi. |
| AC04 | pass | Hai POST chỉ có `rating`. Lần đầu tổng 0. Sau chia sẻ và tải lại, đổi mức giữ nguyên mã, nhận xét và khả năng xem. |
| AC05 | pass | Bản xem lại nêu đúng đối tượng, môn, cặp hỏi đáp, nguồn, nhận xét và cảnh báo lý do cũ. Hủy không gửi. Sau khi sửa phải mở lại và xác nhận. Lượt không khớp không hiện nút. |
| AC06 | pass | Đọc mới qua Kong sau `false` trả tổng 0, chi tiết 404. Bỏ `comment` giữ giá trị. Lần sau đánh dấu xóa mới gửi chuỗi rỗng. Kiểm chứng bằng đếm dữ liệu mẫu. Lỗi hiển thị lại dữ liệu cũ khi thử lại được ghi riêng ở AC09. |
| AC07 | pass | Kiểm tra nguồn cá nhân, kết hợp, thiếu môn, nguồn không rõ và 0/20/21 nguồn. UI nhận 422 chỉ gửi một lần. Các ca Chat với MongoDB tạm kiểm tra liên kết sai và vượt giới hạn nguồn. |
| AC08 | pass | Giảng viên local lọc mức, phân biệt 0% với chưa có tỷ lệ. Mô phỏng quản trị viên, chủ tổ chức, hai môn, 11 dòng, trang sau trống và quay về đầu. Vitest kiểm tra từ khóa 100/101, khoảng ngày, số liệu và một GET cho danh sách. |
| AC09 | **fail** | Đọc mới kiểm tra mã và môn đúng. Thử lại sau 403/404 rồi đóng lúc đang chờ làm hiện lại danh sách cũ. Xem lỗi đầu tiên. |
| AC10 | pass | Trì hoãn GET cũ khi đổi tenant, môn, trang, bộ lọc và hội thoại. Kết quả cũ không ghi đè trang mới. POST 401 sau đổi hội thoại không làm mới phiên khác. POST 200 sau đổi tài khoản không hiện thông báo cũ. |
| AC11 | pass | Qua Kong, POST cùng origin có tenant và CSRF, phản hồi danh sách có `no-store`. Dấu nhận diện nhận xét mẫu không xuất hiện trong URL điều hướng, localStorage, sessionStorage hoặc console. Kiểm tra thiếu CSRF, sai tài khoản và cách ly chủ sở hữu ở lớp ứng dụng và Chat. |
| AC12 | pass | Mô phỏng 400, 401, 403, 404, 422, 429, 503, 504, JSON hỏng và mất kết nối. Nhấp lặp chỉ ghi một lần. 401 của phiên đang dùng kiểm tra lại đúng một lần. Với `Retry-After` 2 giây, nút còn khóa ở 1,4 giây rồi mở lại, không tự gửi. |
| AC13 | pass | Mã học viên và nhãn nguồn khớp chi tiết local. Mô phỏng chuỗi HTML, 8.000 ký tự hỏi và 16.000 ký tự đáp, nguồn dài hoặc trống, ngày chia sẻ rỗng. Không tạo thẻ HTML hay liên kết tải. |
| AC14 | **fail** | Ba độ rộng đạt kiểm tra tràn ngang, tương phản các nhãn đã chọn, Tab, Shift+Tab, Escape và thông báo. Hủy làm mất tiêu điểm ở cả ba. Chưa thử trình đọc màn hình thực. |
| AC15 | pass | Số đo, tình trạng dịch vụ và từng bước qua Kong được ghi dưới đây. |

## Hai phiên local qua Kong

Hai phiên Chromium độc lập dùng học viên ở 390 px và giảng viên ở 1.440 px, cùng tổ chức và môn mẫu. Trước thử, số bản ghi phản hồi của mỗi lượt là 0. Kiểm tra trực tiếp MongoDB chỉ đọc số lượng và điều kiện cho hai mẫu. Mọi thay đổi đều qua giao diện. Mỗi phiên nhận 401 khi kiểm tra trước đăng nhập như dự kiến.

| Hành động | Kết quả API | Quan sát bên giảng viên |
| --- | --- | --- |
| Mở lịch sử và danh sách | GET 200 | Tổng 0, chưa có tỷ lệ |
| Mẫu 1, chỉ lưu mức tích cực | POST 200, chỉ `rating` | Tổng 0 |
| Hủy xem lại, sửa nhận xét, xác nhận chia sẻ | Hủy không ghi, POST 200 có `shareForReview=true` và nhận xét | Tổng 1, tích cực 1, 100%. Chi tiết 200, đúng nội dung, nguồn và mã học viên |
| Học viên tải lại, chọn Chưa tốt, chỉ lưu mức | POST 200, chỉ `rating` | Tổng 1, chưa tốt 1, 0%. Chi tiết 200, giữ nguyên nhận xét và mã phản hồi |
| Lọc tích cực rồi xóa bộ lọc | Hai GET 200 | Tổng 0 rồi trở về 1 |
| Rút mẫu 1, không gửi nhận xét | POST 200, `shareForReview=false` | GET chi tiết cũ 404. Đóng ngay từ lỗi, danh sách tự tải về 0. Nhận xét còn trong bản riêng tư |
| Mẫu 2, lưu riêng tư ngay | POST 200, `shareForReview=false` | Tổng vẫn 0 |
| Kiểm chứng AC09 lần hai với mẫu 1 | Chia sẻ nhận xét thử mới rồi chọn xóa nhận xét khi rút. Cả hai POST 200, chi tiết 200 rồi 404 | Đóng trong khi thử lại thấy một dòng cũ. Làm mới thủ công đưa tổng về 0 |

Kết thúc có hai bản ghi riêng tư, 0 mục đang chia sẻ, 0 bản chụp review. Nhận xét thử của mẫu 1 đã được xóa qua lựa chọn rõ ràng. Không xóa bản ghi. Từ lần sau cả hai mẫu đều đã có đánh giá. Không chạy lại kịch bản ghi khi có người khác đang dùng các mẫu này.

## Dịch vụ và RAM

`free -h` cho thấy tổng 22 GiB. Trước khi thử hai phiên còn 11 GiB khả dụng, 10 container dùng khoảng 0,95 GiB. Trong lúc hai phiên cùng mở sau chia sẻ, còn 11 GiB khả dụng, 10 container dùng khoảng 1,10 GiB. Swap đã dùng 210 MiB ở cả hai lần. Sau khi rút còn 11 GiB khả dụng. Đây là mẫu đo tại từng thời điểm, đủ cho vòng phản hồi nhẹ trên máy này. Chưa đo tải đồng thời lớn hoặc sinh câu trả lời AI.

| Thành phần | Tình trạng |
| --- | --- |
| Web, Kong, OPA | Web và Kong healthy, OPA đang chạy. Trang đăng nhập 200. Nginx bật xác minh TLS với Kong. HTML, JS và CSS khớp từng byte với bản build mẫu mới. |
| Auth, Tenant, Document | `/health/live` và `/health/ready` cùng trả 200 trên cổng nội bộ 8080. |
| Chat | Cổng 8000 trả live 200 và ready 503, `config=fail`, `mongodb=ok`. [Điều kiện readiness](../../../services/chat-service/app/core/config.py) yêu cầu cấu hình LLM. Lịch sử, ghi và xem phản hồi mẫu vẫn hoạt động. |
| MongoDB, Redis, S3 | MongoDB và Redis healthy, S3 đang chạy. Hai tác vụ khởi tạo kết thúc với mã 0. |
| Retrieval và worker | Không chạy trong nhóm `minhtam-pr4`. Chưa xác nhận toàn bộ hệ thống AI. |

## Nhật ký lệnh

Đặt `D=.test-data/pr4/test-S5OUnF` tính từ gốc worktree và `out=../../.test-data/pr4/test-S5OUnF` khi ở `apps/web`. Các tập lệnh bổ sung và đầu ra build trong thư mục này chỉ có trên máy thử, được Git bỏ qua. Hai kịch bản live thay đổi dữ liệu mẫu. Các kịch bản mô phỏng chặn toàn bộ lưu lượng ứng dụng trong trình duyệt.

| Lệnh tại `apps/web` | Kết quả | Bằng chứng |
| --- | --- | --- |
| `npm run typecheck` | pass · 0 | TypeScript không báo lỗi |
| `npm test -- --run` | pass · 0 | 279/279, 20 tệp |
| `npm run test:e2e` | pass · 0 | 7/7 demo |
| `npm run test:e2e -- --config playwright.auth.config.ts` | pass · 0 | 14/14 Auth mô phỏng |
| `npm run test:e2e -- --config playwright.workspace.config.ts` | pass · 0 | 29/29, gồm 7 ca phản hồi mô phỏng |
| `npm run build -- --outDir "$out/build-check"` | pass · 0 | Cấu hình mặc định |
| `npm run build -- --outDir "$out/build-sample"` | pass · 0 | Cả ba cờ bật, API cùng origin, hai lượt mẫu theo kế hoạch. JS `index-5AGjZ-lN.js` |
| Lint và format | skip | Không có script tương ứng trong manifest web |

| Lệnh tại gốc worktree | Kết quả | Bằng chứng |
| --- | --- | --- |
| `git status --short --branch -uall`, `git diff`, `git diff --cached`, `git diff --check`, `git diff --cached --check` | pass · 0 | Xác nhận phạm vi và staging trống |
| `bash "$D/chat-check.sh"` | pass · 0 | `python -m pytest -p no:cacheprovider -q tests/integration/test_feedback_review.py --tb=short` đạt 22/22 |
| `bash "$D/chat-scope.sh"` | pass · 0 | 6/6 ca chọn từ `test_mongodb_repository.py`, `test_chat_api.py` và `test_chat_authorization.py` về chủ sở hữu, phạm vi, ghi phản hồi và CSRF |
| `bash "$D/flags.sh"`, `bash "$D/cooldown.sh"` | pass · 0 | Ba build tắt từng cờ, ẩn danh và thời gian chờ 429 |
| `bash "$D/extra-fixtures.sh"`, `bash "$D/synthetic-layout.sh"` | pass · 0 | Kịch bản bổ sung, ảnh chỉ dùng dữ liệu giả. Lần đầu dữ liệu môn giả thiếu tenant nên hết thời gian chờ. Đã lấy tenant từ đường dẫn theo hợp đồng và chạy lại, giữ nguyên kỳ vọng và mã dự án |
| `bash "$D/live-check.sh"` | pass · 0 | 5 POST 200, không có lỗi trang hoặc yêu cầu ngoài dự kiến |
| `bash "$D/keyboard-retry.sh"`, `bash "$D/matrix.sh"` | **fail · 1** | Tái hiện AC09 và AC14. Kiểm tra mở rộng có 6 lần lỗi thử lại và 3 lần mất tiêu điểm |
| `bash "$D/live-retry.sh"` | **fail · 1** | Hai POST 200. Dữ liệu cũ hiện lại sau lỗi 404 thật khi thử lại có độ trễ |
| `bash "$D/baseline.sh"` | pass · 0 | Bản PR 3 không có trang này. Hai tình huống không áp dụng được trên PR 3 |
| `free -h`, `docker compose -p minhtam-pr4 ps -a`, `docker stats --no-stream --format '{{.Name}} {{.MemUsage}}'`, `bash "$D/final-status.sh"` | 0 · có cảnh báo | Đo tài nguyên, GET nội bộ, kiểm tra cuối trên dữ liệu mẫu. Chat ready vẫn trả 503 |
| Lệnh npm gốc, OPA, Playwright đăng ký và đăng nhập live riêng | skip | Node và policy không đổi. Đã đăng nhập trực tiếp hai phiên cho luồng phản hồi, không thực hiện vòng đăng ký tài khoản mới |

### Giới hạn và bước tiếp theo

- Container Chat đang chạy thiếu pytest. Đã dùng container tạm với công cụ thử khớp hash `uv.lock`, mã dịch vụ gắn chỉ đọc và MongoDB 7.0.24 replica set riêng trên bộ nhớ tạm, không xuất cổng. Các bài thử HTTP của Chat dùng đối tượng thay thế ở một số phụ thuộc như Tenant. Chưa chạy tình huống hai tenant qua Kong dùng chung. Cấu hình local có route bổ sung ngoài bản PR 3.
- Cảnh báo không làm hỏng kiểm thử gồm Vite không tự dọn thư mục ngoài dự án, cờ màu ở Playwright và thông báo ngừng hỗ trợ một số API của OpenTelemetry và Starlette. Chưa thử trình đọc màn hình thực hay trình duyệt ngoài Chromium. Chưa có API đọc lại consent cũ và xử lý xung đột nhiều tab.
- Quay lại `$cook` để sửa AC09 và AC14 kèm kiểm thử hồi quy. Chạy lại `$test` trước khi cân nhắc `$review`. Giữ giới hạn chia sẻ trên hai mẫu local. Không sửa mã sản phẩm hoặc bộ kiểm thử dự án trong giai đoạn này.
