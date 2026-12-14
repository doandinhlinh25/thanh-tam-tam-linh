# Plan: PR 4 — Xem phản hồi và quyền chia sẻ của học viên

- Task ID: `2026-12-13-frontend-feedback-review`
- Status: `APPROVED (by người dùng, 2026-12-13)`
- Inputs: [Scout](../../reports/2026-12-13/2026-12-13-frontend-feedback-review-scout.md), [Brainstorm](../../reports/2026-12-13/2026-12-13-frontend-feedback-review-brainstorm.md), [quyết định và bàn giao](../../handoffs/2026-12-13-frontend-feedback-review.md), [quy tắc Chat](../../architecture/feedback-review-v1.md)
- Baseline: `feat/frontend-feedback-review` tại `c50c34c3ebc41ef3e3e0e604ccc83df4e995ecca`, worktree `thanh-tam-tam-linh-fe-feedback-review`

## 1. Objective and background

Ngày 13/12/2026, người dùng duyệt **phương án B**. Học viên có thể đổi đánh giá mà vẫn giữ nhận xét và lựa chọn chia sẻ cũ, lưu riêng tư để rút chia sẻ, hoặc xem lại rồi đồng ý chia sẻ trên dữ liệu mẫu. Người có quyền xem được phản hồi theo môn. Cần kiểm chứng đủ vòng này bằng hai phiên qua Kong local, kèm tình trạng dịch vụ và RAM để người dùng tự thử. Kế hoạch đã được duyệt ngày 13/12/2026.

## 2. Scope and non-goals

- Hoàn thiện bản nháp `apps/web` trên workspace thật, giữ riêng demo. Phạm vi gồm điều hướng theo vai trò, lịch sử phân trang, biểu mẫu, danh sách, thống kê, bộ lọc, chi tiết, kiểm thử và hướng dẫn thử local.
- Dùng hợp đồng Chat hiện có. Không thêm API, thay đổi quy tắc Auth, chỉnh backend, sửa Kong dùng chung, chạy migration, bổ sung thư viện hay triển khai ra ngoài máy. Không sinh câu trả lời AI, tra danh tính, tải nguồn hay xây quy trình xử lý phản hồi.
- **Để sau PR 4** gồm đọc lại consent từ server, rút mà không nhập lại mức đánh giá, xử lý xung đột giữa các tab và bật chia sẻ dữ liệu thật. Không dùng trạng thái lưu trong trình duyệt thay cho dữ liệu còn thiếu.

## 3. Current-state findings

| Bằng chứng kiểm tra ngày 13/12/2026 | Kết luận |
| --- | --- |
| `git status --short --branch -uall`, `git log c50c34c..HEAD --oneline`, `git rev-parse HEAD^` và `git ls-remote --heads origin` | Không có commit mới sau Scout. PR 3 vẫn ở `c50c34c`, có cha là `main` từ xa `a5002d2`. Tenant public ở `9ca4023`. Còn 9 tệp web sửa và 5 tệp web mới, chưa stage. Hash tập tệp khớp mục 3 của Scout. |
| `apps/web/package.json`, `src/app/App.tsx` và `src/features/workspace/{pages/WorkspacePage.tsx,model/readQueries.ts}` dưới `apps/web` | React, Vite, TanStack Query đã hoạt động. PR 3 có workspace và khóa truy vấn theo phạm vi. Bản nháp thêm `/workspace/feedback` và `AuthSession.withCsrf`. |
| Bản nháp `feedback/components/AnswerFeedback.tsx` dòng 23–45, `feedback/api/feedbackApi.ts` và `feedback/pages/ReviewPage.tsx` trong `apps/web/src/features` | Mọi lần ghi hiện gửi cả boolean và nhận xét. Bộ lọc còn thiếu `student` và `to`, danh sách chưa dùng `positiveRate`. |
| `contracts/openapi/chat.yaml` dòng 23, 105, 187, 337, 396, 499, 942–1050 và 1101–1254 | Lịch sử và kết quả POST thiếu trạng thái consent. `ChatMessage` thiếu liên kết câu hỏi. `FeedbackRequest` yêu cầu đánh giá, không khai báo `reason`. |
| `services/chat-service/app/services/{feedback_service,feedback_review_service}.py`, `repositories/mongodb/feedback_repository.py` dưới cùng thư mục `app` | Bỏ trường nhận xét hoặc lý do sẽ giữ giá trị cũ. Người duyệt có thể thấy chúng khi bản chụp hợp lệ. Bỏ consent giữ nguyên lựa chọn, `false` xóa bản chụp. |
| `infrastructure/gateway/kong/kong.yml`, [phụ thuộc PR 3](../../engineering/frontend-dashboard-documents.md), `.test-data/pr4/{compose.yaml,kong.yml,seed.cjs}` tại máy này | Gateway chung còn thiếu route chọn tổ chức, môn, lịch sử và gửi. Bản local bổ sung riêng. Web tại `http://localhost:5174` gắn trực tiếp `apps/web/dist`. Có hai cặp hỏi đáp mẫu với liên kết rõ ràng. |

**Giả định cần kiểm chứng.** Chat vẫn có thể ghi và đọc phản hồi trên dữ liệu mẫu khi readiness báo 503 do cấu hình LLM. Scout chỉ xác minh đăng nhập và lịch sử. Lần đo trước còn khoảng 12 GiB RAM khả dụng khi tải nhẹ. Cần đo lại trong vòng thử, ghi riêng phần chưa chạy được.

## 4. Proposed design

### Phiên, vai trò và cấu hình

Chỉ cho vào chức năng khi bật `VITE_REAL_AUTH_ENABLED`, `VITE_DOCUMENT_READS_ENABLED` và `VITE_FEEDBACK_REVIEW_ENABLED`, đã xác thực và chọn tổ chức hợp lệ. `student` vào lịch sử của mình. `tenant_owner`, `tenant_admin` và `lecturer` vào danh sách theo quyền do server kiểm tra. Không suy quyền từ tham số URL. Giữ mặc định tắt và bảo toàn dashboard, tài liệu, demo.

**Đề xuất giới hạn thử chia sẻ.** Thêm `VITE_FEEDBACK_SAMPLE_TURNS`, mặc định trống. Chỉ cấp lúc build riêng cho dữ liệu giả hoặc chạy fixture. Danh sách JSON chứa các mã mẫu công khai của tổ chức, môn, hội thoại, câu hỏi và câu trả lời, không có nội dung hay thông tin đăng nhập. Không đưa danh sách vào Dockerfile phát hành. Đòi hỏi trang local trên loopback, gateway cùng origin, đúng các mã mẫu và đủ hai tin nhắn tương ứng từ lịch sử. Thiếu điều kiện, cấu hình sai hoặc mã trùng thì chặn `true` ở giao diện và ngay trước khi gửi. Hiển thị rõ chế độ dữ liệu thử. Kiểm tra bộ dữ liệu và đường dẫn proxy trước khi bật vì frontend không xác minh được dữ liệu phía sau Kong.

### Học viên và dữ liệu gửi

Gọi `GET /conversations` với `course_id` khi đã chọn môn, rồi `GET /conversations/{conversationId}`, dùng `limit=20` và con trỏ của từng danh sách. Mọi API ở mục này có tiền tố `/api/v1`. Chỉ gắn biểu mẫu vào `assistant` của đúng hội thoại. Trạng thái ban đầu là “Chưa biết trạng thái chia sẻ trước đây”.

Dùng kiểu phân biệt `FeedbackIntent` cho ba hành động và `CommentEdit` cho giữ, thay hoặc xóa. Một hàm `buildFeedbackRequest` tạo đúng JSON cho `POST /messages/{messageId}/feedback`. Mức đánh giá luôn là `positive` hoặc `negative`. Không gửi `null` hoặc `reason`.

| Hành động | Dữ liệu gửi | Điều kiện |
| --- | --- | --- |
| Chỉ lưu đánh giá | Chỉ `rating` | Báo đánh giá mới có thể hiện với người duyệt nếu đã chia sẻ. Nếu đang sửa nhận xét, yêu cầu lưu theo cách khác hoặc hủy sửa. |
| Lưu riêng tư và rút nếu có | `rating` và `shareForReview: false` | Bỏ `comment` khi chưa sửa. Chỉ gửi chuỗi mới khi thay, gửi `""` khi chọn xóa rõ ràng. Nêu tác dụng từ lần đọc kế tiếp. |
| Xem lại và chia sẻ mẫu | `rating` và `shareForReview: true`, quy tắc nhận xét như trên | Cần xác nhận bản xem lại của đúng lượt mẫu. Hủy, đổi dữ liệu hoặc đổi phạm vi làm mất xác nhận. Không tự gửi khi chọn mức đánh giá. |

Giới hạn nhận xét 2.000 ký tự, đếm nhất quán với API kể cả Unicode. Không dùng thao tác cắt khoảng trắng để xóa nhận xét cũ. Bản xem lại nêu môn, người được xem, mã học viên thay danh tính, câu hỏi và câu trả lời đúng liên kết mẫu, nguồn, đánh giá và nhận xét. Nêu rõ khả năng kèm nhận xét và lý do trước đây chưa đọc lại được. Không đoán cặp hỏi đáp dựa vào vị trí trong lịch sử. Chỉ đề nghị chia sẻ cho `course_only` có môn, tối đa 20 nguồn đều `official`. Chat quyết định cuối cùng về liên kết, nguồn, chủ sở hữu và quyền `feedback:write`.

### Người duyệt và vòng đời yêu cầu

- `GET /tenants/{tenantId}/feedback` nhận `courseId`, `q` và `student` tối đa 100 ký tự mỗi ô, `rating`, `from`, `to`, `page` từ 1 đến 10.000, `pageSize=10`. Đổi bộ lọc về trang 1. Chuyển ngày địa phương sang ISO có múi giờ, lấy đầu ngày bắt đầu đến trước đầu ngày kế sau ngày cuối theo `createdAt`. Chặn khoảng đảo ngược. Hiện tổng, tích cực, chưa tốt và tỷ lệ. `positiveRate=null` hiển thị chưa có dữ liệu. Không gọi thêm `/feedback-summary` cho cùng danh sách.
- Chỉ giữ trường cần hiển thị từ danh sách. Mỗi lần mở gọi mới `GET /tenants/{tenantId}/feedback/{feedbackId}`, đối chiếu mã phản hồi và môn. Không lấy chi tiết từ dữ liệu cũ. Hiện văn bản thuần, nhãn nguồn lịch sử, trang, phân loại, nhận xét và mốc thời gian khi có. Khi mất quyền hoặc mục biến mất, ẩn thông tin cũ và tải lại danh sách nếu còn quyền.
- Dùng `sendHttp`, `workspaceRequest`, cookie, `no-store`, `X-Tenant-Id` đúng phạm vi và `withCsrf` cho POST. Trình duyệt đặt Origin. Kiểm tra `successful/data/error`, ID, đánh giá trả về và số liệu phân trang trước khi hiển thị. Phản hồi thành công chỉ xác nhận thao tác vừa ghi.
- Dùng `workspaceKey` và `readOptions`. Tách truy vấn theo tài khoản, tenant, môn, tài nguyên, bộ lọc và con trỏ. Đổi phạm vi xóa lựa chọn cũ, hủy GET, bỏ qua kết quả POST đến muộn kể cả lỗi phiên. Chặn gửi lặp, không tự thử lại POST. Khi mất kết nối sau gửi, báo chưa rõ kết quả. Chỉ `401 SESSION_INVALID` kiểm tra lại phiên một lần. Phân biệt tắt tính năng, 403, 404, 429 có `Retry-After`, lỗi xác thực dữ liệu, 503 và 504.

## 5. Files and components affected

Đường dẫn trong bảng tính từ `apps/web/`, trừ `docs/` ở gốc kho. Các tệp mới trong bản nháp được giữ để hoàn thiện. Tệp mới theo kế hoạch được đánh dấu “tạo”.

| Path | Change | Task |
| --- | --- | --- |
| `src/features/auth/model/{authSession.ts,authSession.test.ts}` | Kiểm tra phiên và đúng người dùng trước callback ghi, kiểm thử khi phiên đổi. | T1 |
| `src/features/workspace/api/{workspaceRequest.ts,workspaceApi.ts,workspaceApi.test.ts}` | Dùng chung hàm gửi và đọc lỗi, giữ tương thích hai định dạng trả về của PR 3. | T1 |
| `.env.example`, `Dockerfile`, `src/vite-env.d.ts`, `src/features/workspace/config/workspaceConfig.ts` | Cờ review mặc định tắt, khai báo danh sách mẫu chỉ cho local theo mục 4. | T2 |
| `src/features/feedback/model/{feedbackIntent.ts,feedbackIntent.test.ts}` | Tạo kiểu hành động, kiểm tra lượt mẫu và xây dữ liệu gửi. | T2 |
| `src/features/feedback/api/feedbackApi.ts`, `src/features/feedback/api/feedbackApi.test.ts`, `src/test/feedbackFixtures.ts` | Hoàn thiện `Filters`, `ReviewRef`, `Conversation`, `Message` và `createFeedbackApi`. Tạo test và bộ mẫu. Thay `Submission` bắt buộc mọi trường khi chuyển giao diện ghi. | T3, T4 |
| `src/features/feedback/pages/StudentFeedbackPage.tsx`, `src/features/feedback/components/{AnswerFeedback.tsx,AnswerFeedback.test.tsx}` | Phân trang, kiểm tra lượt mẫu, biểu mẫu ba thao tác và xác nhận. Tạo test. | T4 |
| `src/features/feedback/pages/{ReviewPage.tsx,ReviewPage.test.tsx}` | Lọc và điều hướng danh sách, hộp thoại chi tiết, xử lý thu hồi quyền. Tạo test. | T5 |
| `src/features/auth/pages/AccountPage.tsx`, `src/features/workspace/pages/{WorkspacePage.tsx,WorkspacePage.test.tsx}`, `src/shared/theme/styles.css` | Tích hợp theo vai trò, chuyển phạm vi, nhãn môn, CSS giới hạn trong vùng phản hồi. | T6 |
| `playwright.workspace.config.ts`, `playwright.config.ts`, `e2e/feedback.fixture.spec.ts` | Tạo bộ kiểm tra trình duyệt với API mô phỏng. Đưa vào cấu hình workspace và loại khỏi bộ demo. | T7 |
| `docs/engineering/frontend-feedback-review.md` và [handoff](../../handoffs/2026-12-13-frontend-feedback-review.md) | Tạo hướng dẫn bật thử, giới hạn hợp đồng, kiểm tra và khôi phục. Ghi đầu việc, kết quả và phần còn lại. | T8 |

## 6. Ordered implementation tasks

Một người thực hiện là Codex. Các nhóm tệp dưới đây tham chiếu đúng hàng tương ứng trong mục 5. Chạy lệnh npm từ `apps/web`, Git và Docker từ gốc worktree PR 4.

| ID | Task | Files | Verify with | Expected | Depends on |
| --- | --- | --- | --- | --- | --- |
| T1 | Kiểm tra nhánh và bản nháp theo mục 7, củng cố hàm ghi có CSRF và đường đọc chung. | AuthSession và workspace API | `npm test -- --run authSession.test.ts workspaceApi.test.ts` | Không ghi khi thiếu CSRF hoặc sai tài khoản. Đọc dashboard và tài liệu vẫn đúng. | Kế hoạch được duyệt |
| T2 | Định nghĩa ba hành động, trạng thái nhận xét và quy tắc chỉ chia sẻ mẫu. | Cấu hình và feedbackIntent | `npm test -- --run feedbackIntent.test.ts` | JSON khớp từng lựa chọn. Thiếu cấu hình, nguồn lạ, sai mẫu hoặc gateway khác origin đều chặn chia sẻ. | T1 |
| T3 | Hoàn thiện đọc lịch sử, danh sách và chi tiết. Tạo mẫu dùng chung và kiểm tra cấu trúc phản hồi. | feedbackApi và feedbackFixtures | `npm test -- --run feedbackApi.test.ts` | Đúng đường dẫn, bộ lọc và phạm vi. Phát hiện sai mã, số liệu và con trỏ không hợp lệ. | T1 |
| T4 | Chuyển biểu mẫu và `submit` cùng lúc sang kiểu hành động mới. Kiểm tra xác nhận, trạng thái chờ và kết quả trễ. | StudentFeedbackPage, AnswerFeedback và feedbackApi | `npm test -- --run AnswerFeedback.test.tsx feedbackApi.test.ts` | Ba loại POST đúng, chỉ gửi một lần, không thay thế ngầm nhận xét hoặc lựa chọn cũ. | T2, T3 |
| T5 | Hoàn thiện danh sách, thống kê và chi tiết có kiểm tra quyền lại. | ReviewPage và test | `npm test -- --run ReviewPage.test.tsx` | Đúng bộ lọc, đóng chi tiết khi đổi phạm vi, không hiện dữ liệu vừa bị rút. | T3 |
| T6 | Nối trang tài khoản với workspace, khóa theo vai trò và cờ, hoàn thiện bố cục và bàn phím. | AccountPage, WorkspacePage, styles.css và test | `npm run typecheck` và `npm test -- --run WorkspacePage.test.tsx` | Kiểu hợp lệ. Chuyển tài khoản, tổ chức hoặc môn không lẫn dữ liệu. Demo độc lập. | T4, T5 |
| T7 | Tạo kịch bản trình duyệt mô phỏng hai vai trò, lỗi và ba kích thước. Chọn nút bằng role và tên chính xác trong đúng biểu mẫu. | Hai cấu hình Playwright và feedback.fixture.spec.ts | `npm run test:e2e -- --config playwright.workspace.config.ts` | Bộ workspace cũ và phản hồi cùng đạt. Chặn yêu cầu ngoài fixture. | T6 |
| T8 | Chạy kiểm tra tổng hợp, chuẩn bị bản thử local và hướng dẫn. Sau khi kiểm tra build thành công mới cập nhật web local. Ghi bàn giao Cook. | Tài liệu, handoff và đầu ra build local được Git bỏ qua | Các lệnh mục 8, `git diff --check` và `git status --short --branch -uall` | Build đạt, trang đăng nhập mở được, giới hạn môi trường ghi rõ, không thêm tệp bí mật. Ghi riêng mọi lỗi chưa giải quyết. | T7 |

**Song song.** T2 và T3 độc lập sau T1. T4 và T5 có thể làm song song khi đã cố định kiểu và mẫu T3. T4 sở hữu phần ghi của `feedbackApi.ts`, T5 chỉ đọc kiểu chung. Dồn thay đổi CSS và điều hướng vào T6. Chạy tuần tự trong worktree hiện tại, không cần tệp điều phối nhiều tác nhân.

## 7. Dependencies and prerequisites

- **Git.** Dùng `frontend-git-flow`. Trước khi sửa, kiểm tra `git status --short --branch -uall`, `git worktree list`, `git log -5 --oneline`, `git diff`, `git diff --cached`, đọc các tệp mới, kiểm tra lại tham chiếu remote và quan hệ cha của PR 3. Tiếp tục trên nhánh riêng đã có với phụ thuộc PR 3 tại mục 3. Nếu mốc thay đổi, đánh giá lại phần ảnh hưởng. Giữ checkout gốc, mọi công việc chưa commit và các nhánh khác nguyên vẹn. Không tự chuyển nhánh, commit, push, merge hoặc mở PR.
- **Kỹ năng.** Trước Cook, mở và áp dụng `.agents/skills/<tên>/SKILL.md` cho `frontend-feature-workflow`, `frontend-git-flow`, `frontend-architecture`, `frontend-api-integration`, `frontend-forms`, `rag-chat-experience`, `frontend-ui-engineering`, `frontend-security` và `frontend-testing`. Khi Test, dùng `$test` và các kỹ năng chuyên môn tương ứng. Quy chuẩn Node ở `docs/development/coding-conventions.md` không yêu cầu thay đổi service cho phần này.
- **Tenant và Gateway.** Nhóm Tenant phụ trách `GET /tenants` và `GET /tenants/{tenantId}/courses` theo nhánh `9ca4023`. Nhóm Gateway cần xác nhận route công khai cho hai API này, hai GET lịch sử và POST phản hồi. Tới khi đó, báo cáo chỉ kết luận trên cấu hình local và fixture.
- **Chat.** Nhóm Chat phụ trách quyền, liên kết hỏi đáp, nguồn hợp lệ, MongoDB, cấu hình đọc `FEEDBACK_REVIEW_ENABLED` và readiness. Cờ đọc không chặn ghi. Mở chia sẻ thật cần Chat bảo đảm nội dung đã được xác nhận, kể cả nhận xét và lý do cũ, cùng bằng chứng kiểm thử. Đây là phụ thuộc cho lần mở rộng sau, không chặn thử B trên mẫu.
- **Web local.** Cần các tài khoản mẫu riêng, hai cặp dữ liệu giả đã biết và proxy cùng origin trong `minhtam-pr4`. Xác nhận trước khi ghi. Dùng các gói sẵn có trong `apps/web/package.json` và Chromium của Playwright. Không đưa tài khoản, mật khẩu hay tệp `.env` thật vào Git.

## 8. Testing and verification strategy

**Các lệnh dự kiến cho Cook và Test.** Chạy trong `apps/web`. Các script đều có trong `package.json`. Tệp kiểm thử mới chỉ chạy được sau công việc tương ứng. Không có script lint hay format riêng.

```bash
npm run typecheck
npm test -- --run
npm run test:e2e
npm run test:e2e -- --config playwright.auth.config.ts
npm run test:e2e -- --config playwright.workspace.config.ts
npm run build -- --outDir ../../.test-data/pr4/build-check
```

Build mặc định ra thư mục kiểm tra riêng, giữ nguyên `dist` đang phục vụ. Sau khi xác nhận proxy và dữ liệu giả, chạy lại build với ba cờ mục 4 bật, API cùng origin và danh sách lượt mẫu đã đối chiếu, dùng `--outDir ../../.test-data/pr4/build-sample`. Giữ bản sao đầu ra cũ trước khi cập nhật local. Chép tài nguyên đã build rồi thay `index.html` cuối cùng trong thư mục đang gắn với web. Không thay cả thư mục mount. Dùng `curl -sS -o /dev/null -w '%{http_code}' http://localhost:5174/login` và kiểm tra trình duyệt tải đúng bản mới.

**Vòng thử local của `$test`.** Đo `free -h`, `docker compose -p minhtam-pr4 ps -a` và `docker stats --no-stream` trước và trong lần thử. Kiểm tra nội bộ `/health/live` và `/health/ready` ở các service có hỗ trợ. Ghi riêng HTTP, kết quả cấu hình và MongoDB. Từ hai phiên trình duyệt cô lập, dùng mẫu thứ nhất để đánh giá, chia sẻ, tải lại, chỉ sửa mức đánh giá rồi rút. So sánh danh sách, số liệu và chi tiết ở phiên giảng viên sau từng bước. Dùng mẫu thứ hai kiểm tra riêng tư. Ghi trạng thái ban đầu để xác định mẫu mới hay đã có đánh giá. Không xóa dữ liệu để làm mới ca thử. Nếu thiếu mẫu chưa từng ghi, ghi rõ mức kiểm chứng bằng fixture.

| Acceptance criterion | Check | Level |
| --- | --- | --- |
| AC01 | WorkspacePage và feedbackIntent kiểm tra bật/tắt từng cờ, demo, ẩn danh, danh sách mẫu rỗng/sai và origin ngoài máy. Đếm GET và POST. | Tích hợp, đơn vị |
| AC02 | Hai trang lịch sử và hai trang tin nhắn, chủ sở hữu, không có dữ liệu, vai trò học viên và giới hạn xem review. Đối chiếu hai phiên qua Kong. | Trình duyệt, local |
| AC03 | AnswerFeedback và feedbackIntent thử chưa chọn mức, 1.999, 2.000, 2.001 ký tự và ký tự ngoài BMP. | Đơn vị, tích hợp |
| AC04 | So JSON chính xác khi chỉ đánh giá. Đọc lại bằng giảng viên sau khi học viên tải lại và đổi mức. Kiểm tra mục mới chưa chia sẻ. | Đơn vị, local |
| AC05 | Kiểm tra bản xem lại, hủy, thay nội dung, đổi lượt, xác nhận và số POST `true`. Đối chiếu chi tiết mẫu. | Trình duyệt, local |
| AC06 | Kiểm tra giữ, thay và xóa nhận xét. Sau `false`, so tổng và danh sách với trước khi rút. Đọc lại mã chi tiết cũ qua Kong phải trả 404. | Đơn vị, local |
| AC07 | Thử `personal_only`, `combined`, thiếu môn, nguồn không rõ, 0, 20, 21 nguồn và lỗi liên kết từ Chat. Đếm POST để bắt gửi thay thế. Đối chiếu `services/chat-service/tests/integration/test_feedback_review.py`, ghi riêng trường hợp chỉ mô phỏng. | Đơn vị, tích hợp |
| AC08 | feedbackApi và ReviewPage thử hai môn, hai vai trò quản trị và giảng viên, 100/101 ký tự, ngày biên, trang rỗng, tổng và `positiveRate=null`. Đếm GET để phát hiện truy vấn thống kê trùng. | Đơn vị, trình duyệt |
| AC09 | Rút giữa danh sách và chi tiết. Mô phỏng mất quyền, sai mã và môn. Kiểm tra GET mới cho từng lần mở. | Tích hợp, local |
| AC10 | Giữ yêu cầu rồi trả sai thứ tự khi đổi phiên, tenant, môn, hội thoại, trang và bộ lọc. Kiểm tra cả POST cũ trả 401. | Tích hợp, trình duyệt |
| AC11 | Xác minh đường dẫn công khai, cookie, tenant, CSRF và no-store. Thử thiếu CSRF, sai tài khoản. Kiểm tra URL điều hướng, lưu trữ và nhật ký không chứa dữ liệu nhạy cảm. | Đơn vị, trình duyệt |
| AC12 | Mô phỏng 400/422, 401, 403, 404, 429, 503/504, JSON lỗi, nhấp đôi và đứt kết nối. Kiểm tra số lần revalidate, thời gian chờ và số yêu cầu. | Tích hợp, trình duyệt |
| AC13 | Thử chuỗi HTML, mã học viên, nguồn trống, tên nguồn dài, thiếu ngày, câu hỏi 8.000 và trả lời 16.000 ký tự. Kiểm tra không tạo liên kết hay HTML động. | Tích hợp, trình duyệt |
| AC14 | Playwright ở 390, 768 và 1.440 px. Kiểm tra tràn ngang, Tab, Shift+Tab, Escape, trả focus, nhãn và thông báo trạng thái. Kiểm tra thủ công trình đọc màn hình nếu có. | Trình duyệt, thủ công |
| AC15 | Ghi kết quả vòng thử local nêu trên, RAM, dịch vụ và từng thao tác qua Kong. Đánh dấu rõ kiểm thử mô phỏng, lỗi hay phần bị chặn. | Local, thủ công |

## 9. Risks and mitigations

- **Nhận xét cũ và hai tab.** Không thể biết trạng thái trước đó hay bảo đảm chống ghi đè chéo tab. Không bật chia sẻ thật. Không suy ra riêng tư từ ô chưa chọn. Khi trạng thái ghi chưa rõ, tránh gửi lại tự động.
- **Dữ liệu cũ hoặc nhạy cảm.** Danh sách từ Chat đã chứa hỏi đáp. Chỉ giữ trường cần hiển thị trong bộ nhớ, không ghi nội dung vào log, lịch sử điều hướng hoặc ảnh chụp có thông tin phiên. Không ghi trace, video hay thông tin đăng nhập trong lần thử local. Bằng chứng gồm thao tác, mã HTTP, số lần gọi, thời gian và kết quả đã loại thông tin nhạy cảm.
- **Hiệu năng và hồi quy.** Phân trang phía server, chỉ tải chi tiết khi mở, không truy vấn từng dòng hoặc thăm dò nền. Chạy lại bộ Auth và workspace để kiểm tra thay đổi dùng chung. Theo dõi RAM khi thử bằng hai phiên. Kết quả này chỉ áp dụng cho tải đọc và ghi phản hồi.
- **Hạ tầng.** Route local tạm và Chat chưa sẵn sàng đầy đủ có thể khiến một số bước thất bại. Ghi rõ nguyên nhân, tiếp tục các kiểm tra độc lập. Không thay cấu hình LLM, bỏ kiểm tra quyền hoặc coi kết quả mô phỏng là bằng chứng tích hợp thật.

## 10. Acceptance criteria

Giữ mã và phạm vi của mục 7 trong Brainstorm. Mỗi dòng sẽ được đánh giá bằng kiểm tra cùng mã ở mục 8.

- [ ] AC01. Tắt tính năng, demo và chưa đăng nhập không gọi API phản hồi thật. Chỉ mẫu hợp lệ mới có thể gửi `true`.
- [ ] AC02. Học viên chỉ đọc lịch sử của mình, chuyển trang và đánh giá câu trả lời trợ lý. Không có quyền xem danh sách quản trị.
- [ ] AC03. Bắt buộc mức đánh giá. Nhận xét dài đúng 2.000 ký tự hợp lệ, vượt giới hạn không gửi.
- [ ] AC04. Chỉ gửi `rating` giữ nguyên nhận xét và consent cũ. Mục mới mặc định riêng tư.
- [ ] AC05. Chia sẻ mẫu cần xác nhận rõ người xem và nội dung. Hủy hoặc sửa làm mất xác nhận.
- [ ] AC06. Rút chia sẻ loại mục khỏi danh sách và số liệu, chi tiết trả 404. Chỉ xóa nhận xét khi chủ động yêu cầu.
- [ ] AC07. Không chia sẻ lượt không đủ điều kiện. Tôn trọng quyết định của Chat và không tự gửi phương án khác.
- [ ] AC08. Danh sách, bộ lọc, phân trang và số liệu phản ánh quyền môn học, phân biệt trống và chưa có tỷ lệ.
- [ ] AC09. Chi tiết đọc mới, đúng mã và môn, không lộ dữ liệu cũ khi mất quyền hoặc rút chia sẻ.
- [ ] AC10. Đổi phạm vi không hiển thị dữ liệu hay thông báo từ yêu cầu trước.
- [ ] AC11. Chỉ dùng Kong và phiên đúng phạm vi. Thiếu CSRF ngăn ghi. Không lưu lâu dài dữ liệu nhạy cảm.
- [ ] AC12. Phân biệt lỗi, chặn nhấp lặp, tôn trọng thời gian chờ. Không xác nhận thành công khi chưa biết kết quả.
- [ ] AC13. Nội dung là văn bản thuần với mã học viên và nhãn nguồn lịch sử, không có liên kết tải tự tạo.
- [ ] AC14. Ba kích thước màn hình, bàn phím, tiêu điểm và thông báo truy cập được.
- [ ] AC15. Báo cáo có số đo RAM, tình trạng dịch vụ và bằng chứng từng bước ghi, xem và rút, tách local khỏi mô phỏng.

## 11. Rollback or recovery

1. Nếu có lỗi chia sẻ, bỏ danh sách mẫu rồi build lại. Nếu cần tắt toàn bộ phần 4, đặt `VITE_FEEDBACK_REVIEW_ENABLED=false` lúc build, giữ cờ Auth và tài liệu. Kiểm tra điều hướng và mạng sau tải lại. Cờ Vite không đổi được bản đã build chỉ bằng cách khởi động lại container.
2. Nếu build hoặc giao diện lỗi, giữ nguyên bản đang chạy hoặc khôi phục tài nguyên và `index.html` đã sao lưu trong thư mục gắn với web. Xác nhận lại đăng nhập, dashboard và tài liệu. Không đưa bản nháp cũ từng tự gửi `false` trở lại cho người dùng thật.
3. Khôi phục giao diện không hoàn tác POST. Nếu cần rút lượt do chính ca thử tạo, dùng phiên chủ sở hữu mẫu và `false` với mức đánh giá đã biết, rồi kiểm tra lại bằng người duyệt. Không sửa DB, xóa volume hoặc dự đoán lựa chọn của người dùng.

## 12. Completion checklist

- [x] Người dùng duyệt kế hoạch, trạng thái và handoff ghi đúng người duyệt và ngày.
- [x] T1–T8 hoàn thành hoặc phần hoãn được người dùng đồng ý. Bản nháp và thay đổi ngoài phạm vi được bảo toàn.
- [ ] `$test` kết luận từng AC01–AC15 với bằng chứng, gồm kiểm tra nhánh, diff, hồi quy và giới hạn môi trường.
- [ ] `$review` ghi quyết định và rủi ro còn lại.
- [x] Hướng dẫn chạy, ví dụ cấu hình và điều kiện mở tính năng được cập nhật. Không có migration.
- [ ] Handoff ghi các bước, giới hạn và đường dẫn thử local. Không tự commit hoặc xuất bản.
