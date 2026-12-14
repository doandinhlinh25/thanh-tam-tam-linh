# Bàn giao phần 4 — Feedback review và shareForReview

## Nhiệm vụ

- Mã công việc là 2026-12-13-frontend-feedback-review.
- Người dùng yêu cầu “Nối feedback review và consent shareForReview”, kiểm tra RAM, service và bật bản thử trực quan. Sau đó bổ sung “nhớ chạy phần 4 phải bắt đầu $scout trước”.
- Codex làm việc trên feat/frontend-feedback-review tại c50c34c3ebc41ef3e3e0e604ccc83df4e995ecca trong /home/thanh/Documents/1.Projects/thanh-tam-tam-linh-fe-feedback-review.

## Quyết định đã xác nhận

| Ngày | Quyết định | Người yêu cầu | Nguồn |
| --- | --- | --- | --- |
| 13/12/2026 | Chạy riêng $scout cho phần 4 | Người dùng | Tin nhắn bổ sung |
| 13/12/2026 | Duyệt phương án B của [Brainstorm](../reports/2026-12-13/2026-12-13-frontend-feedback-review-brainstorm.md). Tách ba thao tác, giữ hợp đồng Chat hiện tại và chỉ thử chia sẻ trên dữ liệu mẫu cô lập. Chuyển sang $plan. | Người dùng | “duyệt phương án B $plan” |
| 13/12/2026 | Duyệt [kế hoạch PR 4](../plans/2026-12-13/frontend-feedback-review.md) và triển khai T1–T8. | Người dùng | “duyệt plan $cook” |

## Nhật ký

### Scout — 13/12/2026 — Codex

- Trạng thái **DONE** cho khảo sát. Chưa phê duyệt thiết kế hoặc triển khai phần 4.
- Đầu vào gồm AGENTS.md, docs/workflow/README.md, .agents/skills/scout/SKILL.md, mốc PR 3, hợp đồng Chat, các handler Auth, Tenant, Chat và cấu hình Kong. [Báo cáo Scout](../reports/2026-12-13/2026-12-13-frontend-feedback-review-scout.md) ghi các đường dẫn, lệnh, bằng chứng, sai khác và nội dung cần quyết định.
- Trước Scout riêng đã có 9 tệp sửa và 5 tệp mới trong apps/web của bản nháp chưa commit, cùng nhóm Docker local minhtam-pr4. Giữ nguyên các tệp này. Chỉ thêm báo cáo và handoff trong Scout. Không commit, push, merge hay mở PR.
- Theo git ls-remote, main đang ở a5002d2, PR 3 ở c50c34c và Tenant public ở 9ca4023. Bản local dùng Tenant public và route Kong tạm. Truy cập http://localhost:5174/login rồi chọn Mở phản hồi. Chỉ dùng dữ liệu thử. Không đưa mật khẩu hoặc cấu hình riêng vào Git.
- Các lần đo cho thấy máy còn 12–13 GiB RAM khả dụng. Auth, Tenant, Document trả 200 cho readiness. Chat đọc được lịch sử nhưng readiness trả 503 do cấu hình LLM. Chưa chạy Retrieval hoặc worker trong nhóm này.
- Chưa kiểm chứng ghi feedback và rút chia sẻ. Lần chạy trước dừng tại bộ chọn nút trùng chữ, trước khi gửi. Không coi bản nháp hoặc kết quả cũ là Test của phần 4.
- Người dùng cần chọn bước tiếp theo. Đề xuất $brainstorm về cách giữ lựa chọn cũ khi cập nhật, vì API lịch sử không trả consent và bản nháp gửi false cả khi mở lại mà chưa chọn chia sẻ. Chưa có $plan được duyệt.

### Brainstorm — 13/12/2026 — Codex

- Trạng thái **NEEDS DECISION**. Người dùng yêu cầu chạy `$brainstorm` sau Scout. Chưa phê duyệt hướng hoặc kế hoạch.
- Đầu vào gồm báo cáo Scout, handoff, `.agents/skills/brainstorm/SKILL.md`, `frontend-feature-workflow`, `docs/architecture/feedback-review-v1.md`, phân công frontend, `contracts/openapi/chat.yaml`, mã xử lý Chat, Tenant cùng bản nháp tại `apps/web/src/features/feedback` trên mốc `c50c34c`.
- [Báo cáo Brainstorm](../reports/2026-12-13/2026-12-13-frontend-feedback-review-brainstorm.md) ghi phân tích nghiệp vụ và thiết kế, ba phương án, các trường hợp biên và 15 tiêu chí nghiệm thu. Chỉ ghi báo cáo và mục bàn giao này. Giữ nguyên bản nháp, cấu hình và các container.
- Kiểm tra chỉ đọc bằng `free -h`, `docker compose -p minhtam-pr4 ps`, `curl` và GET nội bộ đều chạy thành công. Còn 12 GiB RAM khả dụng, 10 container đang chạy, trang đăng nhập trả 200. Chat trả 503 ở readiness do kiểm tra cấu hình thất bại, MongoDB đạt. Chưa xác minh luồng ghi, xem và rút qua trình duyệt.
- Giả định cần kiểm chứng là đủ dữ liệu mẫu để thử đầy đủ qua Kong local. Route chung cho Tenant, lịch sử và gửi phản hồi còn phụ thuộc nhóm Tenant và Gateway. Chat giữ cả lý do và nhận xét cũ nếu không gửi trường đó. Lịch sử chưa trả lựa chọn cũ. Mở chia sẻ thật có rủi ro lộ nội dung chưa được xem lại.
- Người dùng cần duyệt phạm vi. Đề xuất B cho frontend với ba thao tác tách biệt và chỉ thử chia sẻ trên dữ liệu mẫu cô lập. Nếu cần trạng thái từ server, rút độc lập với đánh giá và chia sẻ thật ngay trong phần 4, đề xuất C với nhóm Chat cùng tham gia.
- Sau khi duyệt, ghi quyết định và chuyển sang `$plan` để gắn phạm vi được chọn với kiểm tra cụ thể. Việc chỉnh bản nháp, kiểm thử hồi quy và thử đầy đủ bằng hai phiên còn chờ các bước tiếp theo.

### Plan — 13/12/2026 — Codex

- Trạng thái **NEEDS DECISION**. Người dùng duyệt phương án B và yêu cầu `$plan`. Đã ghi quyết định ở bảng trên. [Kế hoạch PR 4](../plans/2026-12-13/frontend-feedback-review.md) đang ở `DRAFT`.
- Đầu vào gồm Scout, Brainstorm, `docs/workflow/templates/plan.md`, `.agents/skills/README.md`, quy chuẩn phát triển, `contracts/openapi/chat.yaml`, các tệp frontend đang sửa, cấu hình Playwright và thông tin gắn thư mục web local.
- `git log c50c34c..HEAD --oneline` không có commit mới. `git ls-remote --heads origin` vẫn trả `a5002d2` cho main, `c50c34c` cho PR 3 và `9ca4023` cho Tenant public. Hash 14 tệp nháp khớp Scout. Bước này chỉ viết kế hoạch và cập nhật handoff.
- Kế hoạch gồm T1–T8, ánh xạ AC01–AC15, kiểm tra qua Kong bằng hai phiên mẫu và cách khôi phục giao diện. Đề xuất giới hạn chia sẻ bằng danh sách lượt mẫu khi build local. Bản build kiểm tra dùng thư mục riêng vì `apps/web/dist` đang được web phục vụ trực tiếp.
- Giả định chưa kiểm chứng là vòng ghi, xem và rút chạy được với Chat đang trả 503 cho readiness ở lần đo trước. Gateway chung thiếu route và Chat chưa bảo đảm nội dung cũ để mở chia sẻ thật. Chưa chạy build, kiểm thử ứng dụng hoặc ghi dữ liệu trong Plan.
- Người dùng cần duyệt kế hoạch trước `$cook` theo `.agents/skills/plan/SKILL.md`. Khi có phê duyệt, cập nhật trạng thái kế hoạch, ghi quyết định vào handoff và thực hiện các đầu việc theo phạm vi đã duyệt.

### Cook — 13/12/2026 — Codex

**DONE cho T1–T8.** Người dùng duyệt [kế hoạch](../plans/2026-12-13/frontend-feedback-review.md) bằng “duyệt plan $cook”. Đã đọc lại các kỹ năng ở mục 7 của kế hoạch. `git status --short --branch`, `git worktree list`, `git log -5 --oneline`, `git diff`, `git diff --cached` và `git ls-remote --heads origin` xác nhận worktree, mốc PR 3, remote và 14 tệp nháp khớp Scout. Giữ nguyên các worktree khác. Không thêm phụ thuộc hay sửa dịch vụ. Chưa commit, push, merge hoặc mở PR.

#### Các tệp thay đổi

Đường dẫn tính từ `apps/web`, ngoại trừ tài liệu ở gốc kho.

| Việc | Tệp | Kết quả |
| --- | --- | --- |
| T1 | `src/features/auth/model/{authSession.ts,authSession.test.ts}`, `src/features/workspace/api/{workspaceRequest.ts,workspaceApi.ts,workspaceApi.test.ts}` | Tách hàm gọi chung, truyền CSRF trong phiên đúng tài khoản và giữ hai định dạng phản hồi. |
| T2 | `.env.example`, `Dockerfile`, `src/vite-env.d.ts`, `src/features/workspace/config/workspaceConfig.ts`, `src/features/feedback/model/{feedbackIntent.ts,feedbackIntent.test.ts}` | Tách ba hành động, giới hạn chia sẻ theo cặp mẫu local. Dockerfile chỉ truyền cờ review. |
| T3, T4 | `src/features/feedback/api/{feedbackApi.ts,feedbackApi.test.ts}`, `src/test/feedbackFixtures.ts`, `src/features/feedback/pages/StudentFeedbackPage.tsx`, `src/features/feedback/components/{AnswerFeedback.tsx,AnswerFeedback.test.tsx}` | Đọc lịch sử, phân trang, xác nhận chia sẻ, ghi đúng trường, xử lý lỗi và chặn gửi lặp. |
| T5 | `src/features/feedback/pages/{ReviewPage.tsx,ReviewPage.test.tsx}` | Lọc theo phạm vi và ngày, thống kê, mở chi tiết đọc mới, ẩn danh sách cũ khi lỗi chi tiết. |
| T6 | `src/features/auth/pages/AccountPage.tsx`, `src/features/workspace/pages/{WorkspacePage.tsx,WorkspacePage.test.tsx}`, `src/shared/theme/styles.css` | Kết nối trang thật, tách vai trò, truyền tên môn và bố cục theo chiều rộng. |
| T7 | `playwright.config.ts`, `playwright.workspace.config.ts`, `e2e/feedback.fixture.spec.ts` | Tách mô phỏng khỏi demo, kiểm tra ba lựa chọn, thu hồi, 429, bàn phím và tương phản một số nhãn tại ba độ rộng. |
| T8 | [Hướng dẫn](../engineering/frontend-feedback-review.md), kế hoạch và handoff | Hướng dẫn vận hành và khôi phục, cập nhật bản thử qua thư mục build local được Git bỏ qua. |

#### Lệnh và bằng chứng trong Cook

- Từ `apps/web`, `npm test -- --run` với `authSession.test.ts workspaceApi.test.ts` đạt 49, `feedbackIntent.test.ts` đạt 7 lúc T2, `feedbackApi.test.ts` đạt 4 lúc T3, `AnswerFeedback.test.tsx feedbackApi.test.ts` đạt 8 lúc T4, `ReviewPage.test.tsx` đạt 2, `WorkspacePage.test.tsx` đạt 10. `npm run typecheck` đạt.
- `npm run test:e2e -- --config playwright.workspace.config.ts` lần đầu đạt 26 và lỗi 3 ca do React StrictMode khởi tạo GET chi tiết hai lần. Cho phép hủy truy vấn vừa tháo trước khi gọi mạng, giữ nguyên kỳ vọng mỗi lần mở đúng một GET. Chạy lại đạt 29/29, gồm bảy ca phản hồi. `npm run test:e2e` đạt 7/7. `npm run test:e2e -- --config playwright.auth.config.ts` đạt 14/14. Các ca này dùng Chromium và dữ liệu demo hoặc mô phỏng.
- `npm test -- --run` lần đầu đạt 272/273 do mock trả chi tiết cho yêu cầu danh sách chưa chạy. Đã đợi danh sách trước khi tạo phản hồi chi tiết. Chạy lại đạt 273/273. Sau khi bổ sung ca lỗi, phiên và giới hạn host, kết quả cuối đạt 279/279 trong 20 tệp. Không có script lint hoặc format riêng.
- `npm run build -- --outDir ../../.test-data/pr4/build-check` và `npm run build -- --outDir ../../.test-data/pr4/build-sample` đạt. Vite cảnh báo không tự dọn thư mục ngoài gốc ứng dụng. Kiểm tra danh sách mẫu chỉ có ở bản local. Đã sao lưu đầu ra cũ dưới `.test-data/pr4/backup-dist-*`, chép tài nguyên rồi thay trang chỉ mục cuối cùng. `curl` tại `http://localhost:5174/login` trả 200 và nội dung khớp bản thử.
- Chromium dùng hai phiên local qua Nginx và Kong. `/auth/me` trả 401 trước đăng nhập như dự kiến. Sau đăng nhập, học viên tải cả hai lượt mẫu và xem trước đúng câu hỏi, giảng viên mở được danh sách trống. Không lỗi trang. Chặn POST phản hồi trong lần kiểm tra giao diện này. Chưa kết luận về ghi và rút qua Kong.
- `free -h` cho thấy 11–12 GiB RAM khả dụng trên 22 GiB. `docker compose -p minhtam-pr4 ps` và `docker stats --no-stream` cho thấy 10 container, khoảng 1,1 GiB lúc tải nhẹ. Kiểm tra ban đầu của Auth và Tenant sai cổng 3000 nên bị từ chối kết nối. Đối chiếu Compose rồi kiểm tra lại cổng 8080. Auth, Tenant và Document trả 200 cho live và ready. Chat live 200, ready 503 do cấu hình, MongoDB đạt. Retrieval và worker chưa chạy.

**Phần còn lại.** Không thay đổi phạm vi B. Cần `$test` để kết luận AC01–AC15, nhất là gửi, xem, sửa mức và rút qua Kong bằng hai phiên mẫu. Chưa kiểm tra với trình đọc màn hình, tải AI hoặc gateway dùng chung. Chưa có trạng thái consent sau tải lại, chưa phát hiện được xung đột ghi chéo tab. Không bật chia sẻ thật trước khi Chat bảo đảm nội dung cũ được xác nhận. Xem mục 7 của kế hoạch về trách nhiệm Tenant, Gateway và Chat.

### Test — 13/12/2026 — Codex

**FAIL · 13/15 tiêu chí đạt.** [Báo cáo Test](../reports/2026-12-13/2026-12-13-frontend-feedback-review-test.md) có đối chiếu từng tiêu chí, lệnh, cách tái hiện và kết quả so với PR 3. Đã kiểm tra cả tệp mới và diff trên `c50c34c`. Không thay mã sản phẩm, bộ kiểm thử dự án, cấu hình dịch vụ hoặc staging.

- Typecheck, build mặc định và build mẫu đạt. Vitest 279/279, Playwright 50/50, Chat 28/28 trên hạ tầng thử tạm. Các kiểm tra bổ sung phát hiện hai lỗi ở luồng mới.
- **AC09** cần ưu tiên. Khi chi tiết bị từ chối, chọn **Thử lại** rồi đóng khi GET còn chờ làm hiện lại dòng cũ. Đã tái hiện với 403/404 mô phỏng ở ba độ rộng và 404 thật qua Kong khi trì hoãn lần thử lại. **Làm mới** trả tổng 0.
- **AC14** mất tiêu điểm khi nhấn Enter tại **Hủy** ở bản xem lại. Escape trả tiêu điểm đúng. Cần ca hồi quy cho cả hai cách đóng và thao tác thử lại.
- Hai phiên qua [web local](http://localhost:5174/login) ghi thành công 7 POST trong hai vòng. Hai mẫu đã có đánh giá riêng tư, 0 mục chia sẻ. Nhận xét kiểm thử đã xóa. Lần sau không giả định còn mẫu chưa từng ghi.
- Khi mở hai phiên, máy còn 11 GiB trên 22 GiB RAM, 10 container dùng khoảng 1,10 GiB. Auth, Tenant và Document sẵn sàng. Chat live 200, ready 503 do cấu hình LLM, MongoDB đạt. Retrieval và worker chưa chạy. Chưa thử trình đọc màn hình thực, AI hoặc liên tenant qua gateway dùng chung.
- Đề xuất quay lại `$cook` sửa hai lỗi, sau đó chạy `$test` lại. Chưa chuyển sang `$review`.

### Cook — Sửa AC09 và AC14 sau Test — 13/12/2026 — Codex

Đã sửa hai lỗi của [lần Test trước](../reports/2026-12-13/2026-12-13-frontend-feedback-review-test.md) trên `feat/frontend-feedback-review` tại `c50c34c`. Giữ nguyên phạm vi B và hợp đồng `shareForReview`. T1–T8 đã triển khai. Không có việc lập trình nào còn chờ trong phạm vi đã duyệt.

| Việc | Tệp trong kho | Lý do và cách sửa |
| --- | --- | --- |
| T4 · AC14 | `apps/web/src/features/feedback/components/AnswerFeedback.tsx` | Đóng hộp thoại bằng API trình duyệt trước khi React gỡ nó. Khi bấm **Hủy** bằng bàn phím, tiêu điểm trở về **Xem lại và chia sẻ**, bản nháp còn nguyên và không có POST. |
| T5 · AC09 | `apps/web/src/features/feedback/pages/ReviewPage.tsx` | Khi thử lại, `isError` tạm về false. Dùng số lần lỗi của truy vấn chi tiết để giữ ẩn danh sách và số liệu cũ. Khi đóng sau lỗi, loại bỏ kết quả cũ và đọc lại đúng danh sách của phiên, tổ chức, môn, bộ lọc và trang hiện tại. Nếu dòng gốc đã bị ẩn, chuyển tiêu điểm sang **Tìm phản hồi**. |
| T5 · AC09 | `apps/web/src/features/feedback/pages/ReviewPage.test.tsx` | Ba ca hồi quy cho 403, 404, kết quả chi tiết đến sau lúc đóng và thử lại thành công. Kiểm tra cả lúc chờ danh sách mới. |
| T7 · AC09, AC14 | `apps/web/e2e/feedback.fixture.spec.ts` | Bổ sung thao tác **Hủy** bằng Enter vào ba ca hiện có. Thêm ba ca đóng bằng Escape khi đang thử lại sau 404, kiểm tra số GET, nội dung ẩn và tiêu điểm. |
| T8 | `docs/handoffs/2026-12-13-frontend-feedback-review.md` | Ghi kết quả và cách nhận diện bản thử. |

#### Kiểm tra trong Cook

Lệnh npm chạy tại `apps/web`. Bản build và nhật ký local nằm trong `.test-data/pr4/cook-fix-yjIDf3` tính từ gốc kho. Dùng thư mục riêng để giữ lại bằng chứng lần Test trước.

- Trước khi sửa AC14, `npm run test:e2e -- --config playwright.workspace.config.ts -g "student uses three distinct intents at 390"` thất bại vì mất tiêu điểm. Sau khi sửa, chạy với `-g "student uses three distinct intents"` đạt 3/3. `npm test -- --run AnswerFeedback.test.tsx feedbackApi.test.ts` đạt 13/13.
- Trước khi sửa AC09, `npm test -- --run ReviewPage.test.tsx` thất bại ở ba ca mới, hai ca cũ đạt. Sau khi sửa, chạy lại đạt 5/5. `npm test -- --run WorkspacePage.test.tsx` đạt 10/10. `npm run typecheck` đạt.
- `npm test -- --run` đạt 282/282 trong 20 tệp. `npm run test:e2e` đạt 7/7, `npm run test:e2e -- --config playwright.auth.config.ts` đạt 14/14 và `npm run test:e2e -- --config playwright.workspace.config.ts` đạt 32/32. Tổng cộng 53 ca Chromium. Không có script lint hoặc format riêng.
- `npm run build -- --outDir ../../.test-data/pr4/cook-fix-yjIDf3/build-check` và lệnh tương tự với cấu hình mẫu vào `build-sample` đều đạt. Vite cảnh báo không tự dọn thư mục ngoài gốc ứng dụng. Danh sách hội thoại mẫu chỉ có trong bản thử. `bash .test-data/pr4/cook-fix-yjIDf3/check-fixtures.sh` từ gốc kho đạt cả 6 tổ hợp 403/404 ở 390, 768 và 1.440 px. GET danh sách mới trả 403 khi mất quyền hoặc 200 với danh sách trống khi rút. Không hiện dòng cũ, mỗi lần đóng phát sinh đúng một GET danh sách. **Hủy** trả tiêu điểm đúng ở cả ba độ rộng.
- Sao lưu web cũ tại `.test-data/pr4/backup-dist-VbodEI`, chép tài nguyên rồi thay `index.html` cuối cùng. `curl` trả 200 cho [trang đăng nhập local](http://localhost:5174/login). `cmp` xác nhận HTML, JS `index-VgjF8XjG.js` và CSS đang phục vụ trùng bản mẫu mới.
- Hai phiên Chromium độc lập qua Nginx và Kong local. Học viên dùng **Hủy** giữ bản nháp và không gửi yêu cầu ghi. Sau khi bỏ nháp, chia sẻ mẫu thứ nhất rồi rút, hai POST trả 200 và giữ nguyên mức đánh giá. Giảng viên đọc được chi tiết trước khi rút, nhận 404 sau khi rút. Chỉ trì hoãn GET thử lại trong trình duyệt. Đóng bằng Escape khi GET đang chờ, không hiện dòng cũ, tiêu điểm về ô tìm kiếm và danh sách tự tải một lần với tổng 0. Làm mới thủ công vẫn trả 0. Đối chiếu MongoDB trước và sau cho thấy hai mẫu đều riêng tư, không còn bản chụp chia sẻ. Nhận xét mẫu thứ nhất vẫn trống.
- `free -h` cho thấy 11 GiB RAM khả dụng trên 22 GiB. `docker stats --no-stream` cho thấy 10 container dùng khoảng 1 GiB lúc tải nhẹ. Auth, Tenant và Document trả 200 ở cả hai đường dẫn kiểm tra sức khỏe. Chat live 200 và ready 503 do cấu hình, MongoDB đạt. Retrieval và worker chưa chạy.
- `git diff --stat`, `git status --short --branch -uall` và `git diff --check` không cho thấy thay đổi ngoài phạm vi. Đối chiếu thêm SHA-256 vì năm tệp trên đều chưa được Git theo dõi từ trước. Mã tổng hợp của các tệp web mới và đã sửa là `b994008c43d9a3b52785598a41827cf0e5cb5e12157d95f84ba4189b9bbe0e30`.

**Bước tiếp theo** là `$test` để đối chiếu lại AC01–AC15 trên bản mới. Lần Cook này chỉ kiểm tra 403 bằng mô phỏng, chưa chạy lại bộ kiểm thử backend hoặc thử trình đọc màn hình thực, AI và gateway dùng chung. Các giới hạn về nhận xét và lý do cũ vẫn áp dụng. Chỉ bật chia sẻ cho hai lượt mẫu local. Giữ nguyên báo cáo Test trước và chưa chuyển sang Review.

### Test — Kiểm thử lại sau sửa AC09 và AC14 — 13/12/2026 — Codex

**PASS · 15/15 tiêu chí theo phương án B.** [Báo cáo mới và bằng chứng vòng trước](../reports/2026-12-13/2026-12-13-frontend-feedback-review-test.md) ghi từng tiêu chí, lệnh, lỗi kịch bản, kết quả đối chiếu và giới hạn. Đã xác minh đúng bản web `b994008c…` trên `c50c34c`. Staging trống. Chỉ cập nhật báo cáo và bàn giao.

- TypeScript và hai bản build đạt. Vitest 282/282, Playwright 53/53 và Chat 28/28 trong môi trường tạm. Giao diện đang phục vụ khớp bản mẫu vừa build.
- **AC09** đạt cả 6 tổ hợp 403/404 mô phỏng và 404 thật qua Kong. Đóng khi thử lại không làm hiện dòng cũ, chỉ có một GET danh sách mới. **AC14** trả tiêu điểm đúng sau Hủy và Escape ở cả ba độ rộng, giữ nháp và không gửi. Orca nhận đúng tiêu điểm và trạng thái. Có lúc bỏ lời đọc tên hộp thoại hoặc lặp lời báo. Đã đối chiếu với PR 3 và ghi giới hạn trong báo cáo.
- Hai phiên qua [web local](http://localhost:5174/login) hoàn tất 6 POST 200 trong vòng đầy đủ, gồm đổi riêng mức sau tải lại, rút và kiểm tra mẫu riêng tư. Kịch bản đầu kỳ vọng sai nhận xét trống, đã sửa kịch bản và đối chiếu đúng nội dung. Tính cả bước khôi phục và vòng đầu có 10 POST 200. Trạng thái cuối có hai đánh giá riêng tư, 0 mục chia sẻ, 0 bản chụp, nhận xét thử đã xóa. Không có mẫu mới chưa từng ghi.
- Lúc hai phiên cùng mở còn 10 GiB RAM trên 22 GiB. 10 container dùng khoảng 1,03 GiB. Auth, Tenant, Document sẵn sàng. Chat live 200, ready 503 do cấu hình LLM, MongoDB đạt. Retrieval và worker chưa chạy. Chưa thử gateway dùng chung hoặc tải AI.
- Đề xuất `$review`. Tiếp tục hạn chế chia sẻ trên dữ liệu mẫu local. Chưa chuyển sang Review, chưa commit, push hoặc triển khai.

### Review — 13/12/2026 — Codex

**REQUEST CHANGES · 13/15 tiêu chí đạt.** [Báo cáo Review](../reports/2026-12-13/2026-12-13-frontend-feedback-review-review.md) đối chiếu phương án B, kế hoạch, diff so với `c50c34c`, 26 tệp web và bằng chứng Test. Mã tổng hợp `b994008c…` khớp. Chỉ ghi báo cáo Review và phần bàn giao này.

- **AC12 chưa đạt.** R1 High cho phép hai POST cùng câu trả lời trong một tab sau khi đổi hội thoại rồi quay lại. Khi mô phỏng xử lý lệnh chia sẻ sau lệnh rút, giảng viên thấy phản hồi trong khi học viên vẫn thấy thông báo riêng tư. Chưa tái hiện thứ tự ghi trên MongoDB thật. R2 Medium cho phép gửi lại cùng POST hoặc GET danh sách, chi tiết trong chưa đầy một giây dù hạn chờ là 15 giây.
- **AC14 chưa đạt.** R3 Medium làm mất tiêu điểm sau khi chọn **Đồng ý chia sẻ** bằng bàn phím và lưu thành công ở 390, 768 và 1.440 px. R4 Low thiếu giải thích trước khi rút về hiệu lực từ lần đọc tiếp theo.
- Đối chiếu nhật ký 363 ca đạt của Test. Chạy lại `retry.sh` và `cooldown.sh` tại `.test-data/pr4/retest-sITAfG` đều trả 0. Hủy và Escape vẫn đúng, 6/6 ca thử lại sau 403/404 không hiện dữ liệu cũ. Ca mới sử dụng Chromium và dữ liệu mô phỏng hoàn toàn. Không ghi qua Kong trong Review.
- Web local trả 200 và khớp bản mẫu. Còn 10/22 GiB RAM khả dụng. Auth, Tenant và Document sẵn sàng. Chat live 200, ready 503 do cấu hình LLM, MongoDB đạt. Retrieval và worker chưa chạy. Giữ chia sẻ giới hạn ở hai mẫu.
- Đề nghị `$cook` xử lý R1–R4, bổ sung ca hồi quy rồi `$test` và `$review` lại. Chưa sửa mã, stage, commit, push hay chuyển giai đoạn.

### Cook — Sửa R1–R4 sau Review — 13/12/2026 — Codex

**Đã sửa bốn lỗi trong [báo cáo Review](../reports/2026-12-13/2026-12-13-frontend-feedback-review-review.md) trên nhánh `feat/frontend-feedback-review` tại `c50c34c`.** T1–T8 của [phương án B](../plans/2026-12-13/frontend-feedback-review.md) đã hoàn thành. Giữ nguyên T1, T2 và hợp đồng dịch vụ. Thay đổi nhỏ so với danh sách tệp trong kế hoạch là tách `feedbackRequests.ts` để dùng chung trạng thái khi chuyển màn hình. Không thêm thư viện hay thay đổi chính sách đăng nhập.

| Việc | Tệp sửa trong vòng này | Lý do |
| --- | --- | --- |
| T3–T5 · R1, R2 | `apps/web/src/features/feedback/api/feedbackRequests.ts` (mới) | Khóa ghi theo tài khoản, tổ chức và câu trả lời. Lưu hạn chờ theo yêu cầu trong bộ nhớ, dọn khi hết hạn và nhả khóa cả khi ghi thất bại. |
| T3–T5 · R1, R2 | `apps/web/src/features/feedback/api/feedbackApi.ts` | Dùng chung một API trên mỗi phiên. Kiểm tra khóa và hạn ngay trước khi gửi. Cùng câu trả lời có chung khóa dù chọn một môn hay tất cả môn. |
| T3, T4 · R1, R2 | `apps/web/src/features/feedback/api/feedbackApi.test.ts` | Kiểm tra cách ly theo người dùng, tổ chức, phiên, nhả khóa khi mất kết nối và mốc 14.999/15.000 ms. |
| T4 · R1, R2 | `apps/web/src/features/feedback/pages/StudentFeedbackPage.tsx` | Đọc lịch sử bằng API của phiên để giữ hạn qua thay đổi hội thoại. |
| T4, T6 · R1–R4 | `apps/web/src/features/feedback/components/AnswerFeedback.tsx` | Khóa đúng biểu mẫu đang ghi sau khi quay lại. Khi xác nhận, đặt tiêu điểm tại trạng thái chờ, trả về nút mở sau thành công nếu người dùng vẫn ở đó, đưa tới lỗi nếu thất bại. Liên kết thông báo thành công và giải thích hiệu lực rút chia sẻ với từng nút. |
| T4, T6 · R4 | `apps/web/src/features/feedback/components/AnswerFeedback.test.tsx` | Kiểm tra mô tả trước khi rút, gồm giới hạn đối với nội dung đã đọc. |
| T5 · R2 | `apps/web/src/features/feedback/pages/ReviewPage.tsx` | Chuẩn hóa bộ lọc trống và dùng API của phiên khi áp dụng lại bộ lọc hoặc mở lại chi tiết. |
| T7 · R1–R4 | `apps/web/e2e/feedback.fixture.spec.ts` | Thêm năm ca cho ghi trễ, ba đường gửi lại sau 429 và xử lý tiêu điểm khi di chuyển hoặc gặp lỗi. Bổ sung thao tác xác nhận bằng phím và kiểm tra mô tả ở ba độ rộng. |
| T8 | `docs/engineering/frontend-feedback-review.md` và `docs/handoffs/2026-12-13-frontend-feedback-review.md` | Cập nhật [hướng dẫn thử](../engineering/frontend-feedback-review.md), giới hạn và kết quả Cook. |

#### Kiểm tra trong Cook

Nhật ký riêng ở `.test-data/pr4/cook-review-WPnX6a` (gọi là `D` từ gốc kho). Lệnh npm chạy từ `apps/web`. Các lần chạy tập trung không cộng thêm vào tổng cuối.

- **Tái hiện trước khi sửa.** `npm test -- --run AnswerFeedback.test.tsx` thất bại 1/9 do thiếu mô tả rút. `npm run test:e2e -- --config playwright.workspace.config.ts feedback.fixture.spec.ts --workers=3 --timeout=15000` thất bại 7/14 do ghi chồng, gửi lại sớm và mất tiêu điểm ở ba độ rộng.
- **Trong khi sửa.** `npm test -- --run AnswerFeedback.test.tsx feedbackApi.test.ts ReviewPage.test.tsx` lần đầu thất bại 1/19 vì tiêu điểm tới lỗi 404 muộn. Chuyển xử lý tiêu điểm sang `useLayoutEffect` và thêm hai ca API, chạy lại đạt 21/21. `npm test -- --run authSession.test.ts workspaceApi.test.ts feedbackIntent.test.ts feedbackApi.test.ts AnswerFeedback.test.tsx ReviewPage.test.tsx WorkspacePage.test.tsx` đạt 88/88. Các ca bàn phím với `-g "sharing preserves|student uses three distinct intents" --repeat-each=2` đạt 8/8.
- **Bản cuối đạt 343/343 ca frontend.** `npm run typecheck` đạt. `npm test -- --run` đạt 285/285 trong 20 tệp. `npm run test:e2e` đạt 7/7, `npm run test:e2e -- --config playwright.auth.config.ts` đạt 14/14 và `npm run test:e2e -- --config playwright.workspace.config.ts` đạt 37/37, gồm 15 ca phản hồi. Không có script lint hoặc format riêng. Chưa chạy lại bộ kiểm thử backend trong vòng này.
- `npm run build -- --outDir ../../.test-data/pr4/cook-review-WPnX6a/build-check` và bản bật hai mẫu vào `build-sample` đều đạt. Vite cảnh báo không tự dọn thư mục ngoài gốc ứng dụng. Chỉ bản mẫu có danh sách lượt chia sẻ. Đã lưu bản cũ vào `backup-dist` và cập nhật web của `minhtam-pr4`. HTML, CSS và JS đang phục vụ khớp bản mẫu `index-B1uSYdRe.js`.
- Chạy bằng `bash` từ gốc kho với các tệp trong `D`. `extra-fixtures.sh`, `fields.sh`, `cooldown.sh` và `retry.sh` đều trả 0 trên bản cuối. Sáu ca thử lại sau 403/404 vẫn ẩn dòng cũ. Hủy vẫn trả tiêu điểm và không ghi. Kiểm tra ảnh ở 390, 768, 1.440 px, giải thích rút hiển thị và trang không tràn ngang.
- `orca-status.sh` trả 0 nhưng nhật ký thiếu lời báo sau xác nhận chia sẻ. Sau khi liên kết kết quả với nút mở, `orca-confirm.sh` trả 0 và ghi nhận cả lời giải thích rút lẫn kết quả chia sẻ. Orca đôi lúc ghi lặp lời báo dù chỉ có một lần gửi. Đã kiểm tra nhật ký lời đọc trên Chromium trong Xvfb, chưa nghe âm thanh trực tiếp.
- `bash "$D/local-review.sh"` trả 0 qua [Kong local](http://localhost:5174/login) với hai phiên độc lập. Học viên xác nhận bằng phím và tiêu điểm trở về nút mở. Giảng viên làm mới thấy đúng một phản hồi. Trì hoãn gửi lệnh rút ở trình duyệt rồi chuyển hội thoại 1 → 2 → 1, mẫu 2 vẫn đổi mức được và mẫu 1 vẫn khóa tới khi hoàn tất. Đúng hai POST 200, một chia sẻ và một rút. Đọc chi tiết cũ trả 404 như dự kiến, danh sách mới trống. `bash "$D/status.sh"` xác nhận hai mẫu riêng tư, 0 mục chia sẻ, 0 bản chụp và không còn nhận xét thử.
- `free -h` cho thấy 11/22 GiB RAM khả dụng khi mở hai phiên. `docker stats --no-stream` sau kiểm tra cho thấy 10 container của nhóm dùng khoảng 989 MiB. Auth, Tenant, Document sẵn sàng. Chat live 200, ready 503 do cấu hình LLM, MongoDB đạt. Retrieval và worker chưa chạy. Chưa đo tải AI hay xác minh gateway dùng chung.
- `git status --short --branch -uall`, `git diff --stat`, `git diff --check` và `git diff --cached --check` đã kiểm tra. Phần diff của 14 tệp được Git theo dõi khớp bản trước vòng sửa. Đối chiếu cả tệp chưa được Git theo dõi bằng `before.sha256`. Mã SHA-256 của `web.sha256` cho 27 tệp web là `f50e5f9df927317f71913b9a634768fd9db8e6ceec827296c93ee44b350605cd`. Staging trống. Chưa commit, push hay mở PR.

**Đề xuất tiếp theo** là `$test` xác nhận lại AC12, AC14 và các tiêu chí còn lại trên bản này trước khi `$review` lại. Khóa và hạn chờ tồn tại khi điều hướng trong cùng tab. Đồng bộ giữa các tab hoặc qua tải lại toàn trang và bật chia sẻ dữ liệu thật vẫn ngoài kế hoạch. Giữ hai mẫu local để thử trực quan.

### Test — Kiểm tra lại sau sửa R1–R4 — 13/12/2026 — Codex

**PASS · 15/15 tiêu chí trong phạm vi B.** [Báo cáo và bằng chứng](../reports/2026-12-13/2026-12-13-frontend-feedback-review-test.md) ghi kết quả từng tiêu chí, cách tái hiện và giới hạn. Đã kiểm tra đúng 27 tệp web của bản `f50e5f9d…` trên `c50c34c`. Nhật ký ở `.test-data/pr4/test-review-w6JA8n`.

- TypeScript, build mặc định, build mẫu và Docker đạt. 381/381 ca của dự án gồm 285 Vitest, 58 Playwright, 10 ca Node cho web và 28 ca Chat trong môi trường cô lập. Chạy lặp các ca phản hồi 30/30 lượt đạt, tính riêng.
- **AC12 · R1, R2** đạt. Chuyển hội thoại hoặc đổi giữa tất cả môn và một môn vẫn giữ khóa theo câu trả lời và thời gian chờ. Không gửi lại sớm khi áp dụng bộ lọc trống hoặc mở lại chi tiết. Mất kết nối giữ bản nháp và không tự gửi lại.
- **AC14 · R3, R4** đạt ở 390, 768 và 1.440 px. Sau xác nhận, tiêu điểm trở về nút mở nếu người dùng chưa di chuyển. Nút rút có mô tả trước khi gửi. Orca thiếu lời đọc tên hộp thoại ở lượt đầu, cùng lệnh chạy lại đạt. Khi so với PR 3 và bản PR 4 cũ, tên truy cập và tiêu điểm đúng cả 20 lần. Lời đọc tự động đôi khi thiếu hoặc lặp. Kiểm tra qua nhật ký, chưa nghe trực tiếp.
- Hai vòng qua [Kong local](http://localhost:5174/login) có 6 và 2 POST 200. Đổi riêng mức giữ chia sẻ và nhận xét. Sau khi rút, chi tiết 404 và danh sách trống. Cuối vòng có hai đánh giá riêng tư, 0 mục chia sẻ, 0 bản chụp và không còn nhận xét thử. Cả hai mẫu đã được đánh giá trước vòng này. Đã xác nhận lần ghi đầu trên MongoDB tạm của Chat.
- Máy còn 10–11/22 GiB RAM khi mở hai phiên. Trong vòng đầy đủ, 10 container dùng khoảng 941 MiB. Auth, Tenant và Document sẵn sàng. Chat live 200, ready 503 do cấu hình LLM, MongoDB đạt. Retrieval và worker chưa chạy. Chưa thử tải AI hoặc gateway dùng chung.
- Đề xuất `$review` lại trên bản vừa kiểm tra. Giữ phạm vi hai mẫu trên local. Chỉ cập nhật báo cáo và bàn giao, chưa sửa mã ứng dụng, stage, commit, push hay chuyển sang Review.

### Review lại sau sửa R1–R4 · 13/12/2026 · Codex

**REQUEST CHANGES · 13/15 tiêu chí đạt.** [Báo cáo Review mới](../reports/2026-12-13/2026-12-13-frontend-feedback-review-review.md) ghi cách tái hiện, vị trí và đề xuất sửa. Giữ báo cáo cũ ở cuối tệp. Tất cả ca gốc R1–R4 đã đạt, gồm chuyển hội thoại, giữ hạn khi đổi bộ lọc, trả tiêu điểm sau xác nhận và giải thích trước khi rút.

- **R5 High · AC12** — Khi POST chia sẻ còn chờ, đi từ tài khoản sang bản demo, chờ trang hiện rồi quay lại bằng Back trong cùng tab. Mở cùng câu trả lời có thể gửi lệnh rút trước khi lệnh đầu kết thúc. Trên cả ba độ rộng, khi mô phỏng áp dụng lệnh rút trước rồi mới áp dụng lệnh chia sẻ, giảng viên thấy lại 1 mục còn học viên vẫn thấy thông báo riêng tư. Chưa ép thứ tự này trên MongoDB.
- **R6 và R7 Medium · AC12** — Cùng đường đi qua demo làm mất hạn 429 của cả POST, GET danh sách và GET chi tiết. Khi máy chủ trả nhanh, nhấp đúp nút chỉ lưu hoặc rút gửi hai POST trong 6/6 ca.
- **R8 và R9 Low** — AC08 chưa đạt vì nhập thừa chữ số năm gây lỗi khi áp dụng. AC12 còn trường hợp 429 thiếu `fieldErrors` làm mất hạn dù có `Retry-After`. R10 là đề xuất duy trì tiêu điểm sau hai thao tác lưu trực tiếp.
- Đối chiếu 381 ca đạt và hai vòng tuần tự qua Kong trong Test với đúng 27 tệp web tại `c50c34c` cộng các thay đổi chưa commit. Chạy lại năm kịch bản mô phỏng và kiểm tra trạng thái local đều đạt. Các lỗi mới đến từ ca bổ sung trên Chromium. Không ghi qua Kong trong Review. Nhật ký Orca đôi lúc thiếu tên hộp thoại hoặc lặp kết quả.
- Local trả 200 ở [trang đăng nhập](http://localhost:5174/login). Hai mẫu riêng tư, 0 bản chụp. Còn 11/22 GiB RAM khả dụng. Auth, Tenant, Document ready 200. Chat live 200, ready 503 vì cấu hình LLM, MongoDB đạt. Retrieval và worker chưa chạy. Chỉ thử hai mẫu và chờ ghi xong trước khi sang demo.

Đề xuất `$cook` sửa R5–R9, cân nhắc R10, rồi `$test` và `$review` lại theo từng bước. Chỉ cập nhật báo cáo và bàn giao, không sửa mã, stage, commit hay push.

### Cook — Sửa R5–R10 sau Review lần hai · 14/12/2026 · Codex

**Đã xử lý R5–R10 trong phạm vi B.** Có thêm một lỗi liên quan R7 khi trang tự cuộn giữa hai lần nhấp. Bản sửa cuối đã chạy trên [web local](http://localhost:5174/login). Hai lượt mẫu đều riêng tư sau khi thử. T1–T8 đã hoàn thành phần triển khai. Bước kế tiếp đề xuất là `$test` độc lập.

#### Phạm vi và quyết định

- Kiểm tra `git worktree list`, `git status --short --branch -uall`, `git log -5 --oneline`, `git diff`, `git diff --cached` và `git ls-remote --heads origin main feat/frontend-dashboard-documents feat/frontend-feedback-review`. Nhánh `feat/frontend-feedback-review` ở `c50c34c` trùng PR 3, cha `a5002d2` trùng main, chưa có nhánh PR 4 trên remote. Đã đối chiếu SHA-256 của 27 tệp web và diff với lần Test trước khi sửa. Không đổi nhánh hay sửa checkout chính.
- Tệp bên dưới tính từ `apps/web/`, trừ tài liệu. T2 và phần điều hướng T6 giữ nguyên, đã kiểm tra lại. Không thay Auth, CSRF, quy tắc chia sẻ mẫu, hợp đồng, backend, cấu hình Kong chung hoặc thư viện.

| Việc | Tệp thay đổi trong lượt này | Lý do và kết quả |
| --- | --- | --- |
| T1 · R9 | `src/features/workspace/api/workspaceRequest.ts`, `workspaceApi.test.ts` cùng thư mục | Giữ HTTP 429 và hạn `Retry-After` khi dữ liệu lỗi thiếu hoặc sai trường. Bỏ các trường không xác minh được. So sánh lỗi chuẩn, thiếu trường, sai kiểu và JSON chỉ có thông báo. |
| T3–T4 · R5, R6 | `src/features/feedback/api/feedbackApi.ts`, `feedbackApi.test.ts` cùng thư mục | Một client cho mỗi trang đang chạy. Dùng lại `FeedbackRequests` để tách khóa và hạn theo tài khoản, tổ chức và đường dẫn. Kiểm tra tài khoản hoặc tổ chức khác vẫn thao tác được. Không giữ phiên, CSRF hay nội dung POST trong khóa. |
| T4 · R5, R6, R7, R10 | `src/features/feedback/pages/StudentFeedbackPage.tsx` và `src/features/feedback/components/AnswerFeedback.tsx` | Đọc và ghi qua client chung. Bỏ nhấp thứ hai của cùng chuỗi trên hai nút lưu trực tiếp, kể cả submit mặc định. Khi lưu bằng bàn phím, chuyển tiêu điểm tới trạng thái rồi trả về nút ban đầu khi thành công nếu người dùng chưa chuyển đi. Ngăn cuộn do chuyển tiêu điểm khi dùng chuột. |
| T5 · R6, R8 | `src/features/feedback/pages/ReviewPage.tsx`, `ReviewPage.test.tsx` cùng thư mục | Dùng cùng hạn chờ khi quay lại xem danh sách và chi tiết. Kiểm tra năm bốn chữ số, mốc đầu ngày kế tiếp, giới hạn UTC và thứ tự ngày trước khi gửi. Liên kết thông báo với ô sai, cho nhập lại. |
| T7 · R5–R10 | `e2e/feedback.fixture.spec.ts` | Đi qua demo rồi Back trong cùng trang, thử khóa cùng lượt, hạn chờ ba loại yêu cầu, lỗi 429 thiếu trường, hai múi giờ, nhấp đúp có phân trang và bàn phím ở 390, 768 và 1.440 px. |
| T8 | `docs/engineering/frontend-feedback-review.md` và `docs/handoffs/2026-12-13-frontend-feedback-review.md` | Cập nhật hướng dẫn thử, ghi bằng chứng, giới hạn và cách khôi phục. |

#### Kiểm tra trong Cook

Nhật ký ở `D=.test-data/pr4/cook-r5-ZYAubV` từ gốc worktree. Khi chạy npm trong `apps/web` dùng `D=../../.test-data/pr4/cook-r5-ZYAubV`. Các lệnh và kết quả dưới đây tính theo bản cuối, không cộng các lần chạy lặp vào tổng **393/393**.

- **Thất bại trước khi sửa**. `npm test -- --run workspaceApi.test.ts` lỗi 1/25. `npm test -- --run ReviewPage.test.tsx` lỗi 2/7. Với `npm run test:e2e -- --config playwright.workspace.config.ts feedback.fixture.spec.ts --workers=3`, nhóm đi qua demo lỗi 4/4 và nhóm `direct saves` lỗi 6/6. Xem `r9-red.log`, `r8-red.log`, `r56-red.log` và `r710-red.log`.
- **Lỗi bổ sung đã sửa**. `bash "$D/reproduce.sh"` và bản ghi sự kiện `inspect-click.sh` thất bại ở 390 px trên bản đầu. Khi nút rút gần đáy màn hình, tiêu điểm làm trang cuộn và lần nhấp kế tiếp trúng **Trang sau**. Ca `-g "second click" --fully-parallel` kiểm tra vị trí cuộn lỗi 3/3. Sau khi thêm `preventScroll` cho lưu bằng chuột, nhóm `direct saves|student uses three|sharing preserves` đạt 10/10. `reproduce.sh` đạt ở cả ba độ rộng trên build cuối với 6 POST mô phỏng, mỗi cỡ một lần chia sẻ và một lần rút. Đây là thay đổi bổ sung trong T4 và T7.
- T1–T6 chạy `npm test -- --run` lần lượt với `authSession.test.ts workspaceApi.test.ts feedbackIntent.test.ts` đạt 58/58, `feedbackApi.test.ts` 7/7, `AnswerFeedback.test.tsx feedbackApi.test.ts` 16/16, `ReviewPage.test.tsx` 7/7 và `WorkspacePage.test.tsx` 10/10. Nhóm Chromium đi qua demo đạt 4/4, ngày biên ở TP.HCM và Los Angeles đạt 2/2.
- `npm run typecheck` đạt, `npm test -- --run` đạt 288/288. `npm run test:e2e` đạt 7/7, thêm `-- --config playwright.auth.config.ts` đạt 14/14 và `-- --config playwright.workspace.config.ts` đạt 46/46. Chạy lặp riêng `feedback.fixture.spec.ts --workers=3 --repeat-each=2` đạt thêm 48/48. Không có script lint hoặc format riêng.
- `npm run build -- --outDir "$D/build-check"` và bản `build-sample` bật ba cờ, API cùng origin, hai lượt đã kiểm tra đều đạt. Lần build lại dùng `--emptyOutDir` trong hai thư mục đầu ra riêng đã sao lưu. `docker build -t minhtam-web:pr4-cook-zyaubv2 --build-arg VITE_REAL_AUTH_ENABLED=true --build-arg VITE_DOCUMENT_READS_ENABLED=true --build-arg VITE_FEEDBACK_REVIEW_ENABLED=true --build-arg VITE_PUBLIC_API_BASE_URL= apps/web` đạt. Docker cảnh báo tên cờ boolean Auth. `FE_GATEWAY_IMAGE=minhtam-web:pr4-cook-zyaubv2 node --test apps/web/test/gateway-deployment.test.mjs` đạt 8/8, `node --test apps/web/test/live-auth-artifacts.test.mjs` đạt 2/2.
- `bash "$D/chat-check.sh"` đạt 22/22 và `bash "$D/chat-scope.sh"` đạt 6/6 trên MongoDB tạm độc lập. Có cảnh báo API thư viện Python cũ. Một số phụ thuộc Chat được mô phỏng. Các kịch bản `course-switch.sh`, `fields.sh`, `retry.sh`, `extra-fixtures.sh`, `cooldown.sh` và `orca-confirm.sh` trong `D` trả 0 trên bản cuối. Orca trong Xvfb có thể lặp lời báo chia sẻ. Đã kiểm tra nhật ký, chưa nghe âm thanh trực tiếp.

#### Web local và bàn giao

- Ban đầu `curl` tới 5174 lỗi 7 và các container đều dừng. `docker start` gặp lỗi ghi `/tmp/replica-key` ở MongoDB. Trong `.test-data/pr4` chạy `docker compose -p minhtam-pr4 -f compose.yaml up -d --no-deps --pull never --no-build --force-recreate --wait --wait-timeout 65 mongo` thành công, giữ nguyên volume `minhtam-pr4_mongo-data`. Lần kiểm tra đầu thiếu Document, đã khởi động và xác minh lại. Lỗi tệp tạm có thể tái diễn khi khởi động lại container cũ. Không chỉnh cấu hình hay dữ liệu để xử lý lỗi khởi động.
- Đã sao lưu `apps/web/dist` tại `$D/backup-dist`, giữ bản giữa ở `$D/first`. Chép assets rồi thay `index.html` cuối cùng trong thư mục mount. `bash "$D/status.sh"` xác nhận HTML, JS và CSS đang phục vụ khớp bản cuối, `/login` trả 200. Có thể khôi phục từ `backup-dist` theo mục 11 của kế hoạch. Không dùng bản build mẫu cho môi trường dùng chung.
- `bash "$D/local-review.sh"` qua Kong HTTPS ở hai phiên Chromium đạt trước và sau sửa tự cuộn. Mỗi vòng chỉ có hai POST mẫu 1. Chia sẻ bằng Enter trả 200, giảng viên thấy tổng từ 0 lên 1. Giữ yêu cầu rút tại trình duyệt, đổi 1 → 2 → 1 rồi đi qua demo và Back, mẫu 2 dùng được và mẫu 1 vẫn khóa. Thả lệnh rút trả 200, chi tiết cũ 404, tổng về 0. Sau cùng cả hai mẫu riêng tư, không có bản chụp chia sẻ và không có nhận xét thử. Xem `local-final.log` và `post-final.log`. Tình huống giữ lệnh chia sẻ trước khi rút và 429 dùng fixture. Cả hai mẫu đã có đánh giá trước vòng thử.
- `free -h` cho thấy 15/22 GiB RAM khả dụng trong vòng cuối, swap dùng 0. `docker compose -p minhtam-pr4 ps -a` và `docker stats --no-stream` ghi 10 container chạy, khoảng 1.136 MiB, hai tác vụ khởi tạo thoát 0. Auth, Tenant và Document trả 200 ở cả live và ready. Chat live 200, ready 503 do cấu hình LLM, MongoDB OK. Không bật Retrieval, worker hoặc sinh câu trả lời AI. Phản hồi mẫu hoạt động trên route local.
- `git diff --check`, `git diff --cached --check` và đối chiếu `git status --short --branch -uall` với `pre.status` đạt. `git diff --stat` có 14 tệp tracked của PR 4, còn 13 tệp web và 7 tài liệu chưa theo dõi như ban đầu. Lượt Cook chỉ thay đổi 9 tệp web và 2 tài liệu trong số đó. SHA-256 của `web.sha256` cho 27 tệp web là `0eff9ad284044e4f2d7a1ed8c0710728ea3106023e33d734d4569badcf67c27e`. Chưa stage, commit, push hoặc mở PR.
- Đề nghị `$test` kiểm tra lại AC08, AC12, AC14 và vòng đầy đủ đổi mức, giữ nhận xét, rút chia sẻ qua Kong. Khóa trong bộ nhớ chỉ có hiệu lực trong một lần tải trang. Xung đột chéo tab, tải lại toàn trang, chia sẻ dữ liệu thật và cấu hình sinh câu trả lời AI nằm ngoài phương án B.


### Test — 14/12/2026 — Codex

**PASS.** [Báo cáo Test](../reports/2026-12-14/2026-12-13-frontend-feedback-review-test.md) đối chiếu AC01–AC15 trên bản PR 4 tại mốc c50c34c. Manifest SHA-256 của 27 tệp web khớp sau Review, diff check đạt, staging trống, không sửa implementation trong Test hoặc Review.

- Frontend đạt TypeScript, Vitest 288/288, Playwright 67/67 và 48/48 lượt lặp feedback. Build mặc định, build mẫu và Docker image đạt. Gateway có điều kiện đạt 8/8, kiểm tra live artifact 2/2. Chat đạt 22/22 và 6/6 trên môi trường tạm. Workspace Node gốc đạt build, typecheck và 94/94 test.
- Hai phiên Kong xác nhận share, khóa đúng câu trả lời đang chờ khi đổi hội thoại, withdraw, list sau rút có tổng 0 và detail cũ 404. Bổ sung AC04 trong Review đã tải lại phiên học viên, chỉ đổi rating, đọc lại từ phiên giảng viên và xác nhận cùng feedback ID, comment cũ, consent vẫn hiển thị. Có đúng 3 POST. Mẫu tổng hợp đã khôi phục riêng tư, 0 snapshot và comment thử đã xóa. Nhật ký .test-data/pr4/test-2026-12-14-feedback/ac04-review-check.log.
- Máy còn 12/22 GiB RAM khả dụng, swap dùng 0. Auth, Tenant, Document, Kong, MongoDB và web chạy. /login trả HTTP 200 và phục vụ đúng build mẫu. Chat live 200 nhưng ready 503 do thiếu cấu hình LLM. Retrieval và worker không chạy.
- Một lần typecheck trước cài dependencies báo thiếu tsc. Lần typecheck trước build workspace báo thiếu output package nội bộ, lỗi giống baseline và hết sau build. OPA CLI không cài. Bốn bài Node ban đầu bỏ qua điều kiện image đã được chạy lại sau build Docker và đạt. Xem báo cáo để biết các lệnh, giới hạn và bằng chứng chi tiết.

### Review — 14/12/2026 — Codex

**APPROVE.** [Báo cáo Review](../reports/2026-12-14/2026-12-13-frontend-feedback-review-review.md) đối chiếu diff thật với kế hoạch B và báo cáo Test trên mốc c50c34c. Không thấy lỗi Critical hoặc High chưa xử lý. Các hồi quy R5–R10 có mã và ca test tương ứng. AC04 được xác nhận live trong Review. Manifest SHA-256 web còn khớp, diff check đạt, staging trống. Review không sửa implementation.

- M1 về bằng chứng AC04 đã đóng sau khi đổi rating qua Kong và xác nhận comment/consent được giữ. S1 là đề xuất Low không chặn về kiểm tra tỷ lệ positiveRate nhất quán với bộ đếm.
- Review và Test do cùng task thực hiện. Diff/mã đã được đọc trực tiếp trong Review, nhưng không có reviewer thứ hai hoặc phiên tách biệt.
- RAM còn 12/22 GiB khả dụng, swap 0. Web local và các service feedback sẵn sàng cho thử trực quan. Auth, Tenant và Document trả live/ready 200. Chat live 200 nhưng ready 503 do thiếu cấu hình LLM; Retrieval và worker chưa chạy. Không thể xác nhận pipeline AI hoàn chỉnh.
- Không stage, commit, push hoặc mở PR.
