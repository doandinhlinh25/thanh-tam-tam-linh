# Scout phần 4 — Phản hồi học tập và quyền chia sẻ

## 1. Yêu cầu và phạm vi

> PR 3 đã xong hãy tiếp tục 4. Nối feedback review và consent shareForReview.
> và hãy kiểm tra ram có tải được không và các service đã hoàn thiện chưa để bật lên cho mình test trực quan
>
> nhớ chạy phần 4 phải bắt đầu $scout trước

**Đã xác minh** qua lịch sử phiên làm việc. Trước yêu cầu bổ sung, đã khảo sát theo frontend-feature-workflow, tạo worktree, viết bản nháp và bật môi trường local. Bước $scout riêng bắt đầu sau các thao tác đó. Báo cáo dùng Git HEAD làm mốc PR 3, tách riêng phần nháp chưa duyệt. Trong bước $scout chỉ viết báo cáo và handoff theo .agents/skills/scout/SKILL.md.

## 2. Tổng quan tại mốc PR 3

**Đã xác minh** qua apps/web/package.json, apps/web/src/app/App.tsx:205–216, README.md, docs/development/coding-conventions.md và docs/engineering/frontend-dashboard-documents.md. Ứng dụng dùng React, Vite, TypeScript, React Router và TanStack Query. Mô tả apps/web trống trong docs/engineering/frontend-skill-discovery.md đã cũ. Auth và Tenant chạy Node, Chat dùng FastAPI và MongoDB, Document dùng Spring Boot. Mỗi service quản lý dữ liệu riêng. Xem services/chat-service/app/main.py và services/document-service/pom.xml.

**Đã xác minh** qua git show HEAD và git grep. Workspace thật có tổng quan và tài liệu. Tổng quan chỉ hiển thị số liệu phản hồi. FeedbackPage của quản trị, TeacherWorkspace và StudentWorkspace vẫn dùng dữ liệu demo hoặc state cục bộ. Không tìm thấy shareForReview trong apps/web tại HEAD. PR 3 ghi nhận điều kiện tích hợp thật còn mở trong docs/handoffs/2026-12-12-frontend-dashboard-documents.md.

## 3. Git và ranh giới thay đổi

**Đã xác minh** bằng git status --short --branch -uall, git branch -vv, git worktree list, git log -10 --oneline, git rev-parse HEAD^ và git ls-remote origin ngày 13/12/2026.

| Mốc | Kết quả |
| --- | --- |
| main trên remote | a5002d234f6655d39a2832fe1c40eac4e713825f |
| PR 3 trên remote | feat/frontend-dashboard-documents tại c50c34c3ebc41ef3e3e0e604ccc83df4e995ecca, một commit sau main, chưa có trong main |
| Nhánh phần 4 | feat/frontend-feedback-review tại cùng commit PR 3, worktree riêng bên cạnh checkout gốc |
| Tenant public và Kong | feat/public-tenant-course-gateway tại 9ca4023fa3835cfc068fdb26ff5d948f6ed48777, cùng gốc a5002d2 |
| Checkout gốc | main tại 365ca45, chậm 60 commit, có tệp chưa theo dõi. Được giữ nguyên |

**Đã xác minh** bằng git diff --numstat và git ls-files --others --exclude-standard. Trước $scout riêng có 9 tệp sửa trong apps/web gồm .env.example, Dockerfile, src/vite-env.d.ts, src/shared/theme/styles.css, src/features/auth/{model/authSession.ts,pages/AccountPage.tsx} và src/features/workspace/{api/workspaceApi.ts,config/workspaceConfig.ts,pages/WorkspacePage.tsx}. Có 5 tệp mới trong src/features gồm feedback/api/feedbackApi.ts, feedback/components/AnswerFeedback.tsx, feedback/pages/{ReviewPage,StudentFeedbackPage}.tsx và workspace/api/workspaceRequest.ts. Không có thay đổi staged. Bản nháp này chưa qua quy trình phê duyệt phần 4. SHA-256 của danh sách hash tệp sửa và mới trong apps/web khi vào Scout là b532121c3ba83c44f03ae2bf1140a28ca65cfd47255aed06814abb7de0b7d98e. Dữ liệu local nằm trong .test-data/pr4 được Git bỏ qua.

## 4. Mã nguồn và hợp đồng

**Đã xác minh** qua các tệp dưới đây. Mọi đường dẫn API trong bảng có tiền tố /api/v1.

| Chức năng | API và hành vi | Bằng chứng |
| --- | --- | --- |
| Chọn phạm vi | GET /tenants và /tenants/{tenantId}/courses phụ thuộc nhánh Tenant riêng | docs/engineering/frontend-dashboard-documents.md:21–25, 9ca4023:infrastructure/gateway/kong/kong.yml |
| Xem phản hồi | GET /tenants/{tenantId}/feedback, /feedback-summary cùng tiền tố tenant và /feedback/{feedbackId} cùng tiền tố tenant. Danh sách có cả số liệu. Bộ lọc q, student, rating, courseId, from, to, page và pageSize | contracts/openapi/chat.yaml:23,105,187 và services/chat-service/app/api/controllers/feedback_review_controller.py:110–146 |
| Hội thoại cá nhân | GET /conversations và /conversations/{conversationId} theo chủ sở hữu, tenant và cursor. Danh sách hỗ trợ course_id và source_scope | contracts/openapi/chat.yaml:337,396 và services/chat-service/app/services/conversation_service.py |
| Gửi hoặc cập nhật | POST /messages/{messageId}/feedback cho câu trả lời assistant. Phải có rating. comment tối đa 2000 ký tự. shareForReview là lựa chọn riêng | contracts/openapi/chat.yaml:499,997–1011 và services/chat-service/app/api/controllers/feedback_controller.py:29–48 |
| Gateway | Kong tại HEAD có các GET review. Thiếu route lịch sử, POST feedback và chọn tenant/course. Bản local dùng route tenant từ 9ca4023 và bổ sung riêng các route history và submit | infrastructure/gateway/kong/kong.yml:43–56, git grep tại HEAD và .test-data/pr4/kong.yml:14,85–95 |

## 5. Quy tắc và trạng thái đã có

- **Đã xác minh** tại services/chat-service/app/dependencies.py:69–136 và apps/web/src/features/auth/model/authSession.ts. Phiên dùng cookie. Chat kiểm tra X-Tenant-Id, Origin và X-CSRF-Token khi ghi. Auth giữ CSRF trong bộ nhớ. apps/web/src/features/workspace/model/readQueries.ts tách khóa theo user, tenant, course, bộ lọc. ReadError.tsx phân biệt phiên hết hạn, thiếu quyền và lỗi phụ thuộc.
- **Đã xác minh** tại services/chat-service/app/repositories/mongodb/feedback_repository.py:58–96, feedback_controller.py:70–81 và docs/architecture/feedback-review-v1.md. Bỏ trường shareForReview giữ lựa chọn cũ. false ẩn phản hồi và xóa bản chụp chia sẻ. true yêu cầu quyền feedback:write, hội thoại course_only còn hoạt động, liên kết đúng câu hỏi của cùng chủ sở hữu và tối đa 20 nguồn đều official. Không được suy đoán quan hệ hỏi đáp theo thứ tự hiển thị.
- **Đã xác minh** tại services/tenant-service/services/reporting-authorization.service.ts và services/chat-service/app/services/feedback_review_service.py. Chủ tổ chức, quản trị và giảng viên được xem theo quyền môn học hiện hành. Chat trả mã học viên thay cho danh tính, bản chụp hỏi đáp, mô tả nguồn, đánh giá, lý do và nhận xét. Server kiểm tra lại phạm vi trước khi trả dữ liệu. FEEDBACK_REVIEW_ENABLED mặc định tắt theo app/core/config.py:62.
- **Đã xác minh** tại services/chat-service/tests/integration/test_feedback_review.py và docs/reports/2026-12-06/2026-12-06-feedback-review-cook.md. Đã có kiểm thử backend cho rút chia sẻ, liên kết lượt hỏi đáp, dữ liệu cá nhân, quyền và nguồn không hợp lệ. Báo cáo trước dùng HTTP giả lập cho một số phụ thuộc. Chưa có bằng chứng đầy đủ cho luồng trình duyệt của phần 4.

## 6. Công cụ và kết quả quan sát

**Đã xác minh** qua package.json và apps/web/package.json. Tại apps/web có npm run typecheck, npm run build, npm test -- --run và npm run test:e2e. Các cấu hình Playwright riêng gồm playwright.workspace.config.ts và playwright.auth.config.ts. Không có script lint hoặc format riêng. Kiểm tra Node ở gốc không thay thế kiểm tra web.

**Đã xác minh trước Scout riêng** qua đầu ra lệnh trong phiên. Typecheck tại PR 3 thành công. Typecheck và build của bản nháp bật ba cờ local thành công. Maven thiếu phụ thuộc khi chạy offline, sau đó đóng gói Document thành công với Maven online và bỏ qua test. Playwright local đăng nhập sinh viên, tải tổ chức, môn học và hai API lịch sử thành công. Script .test-data/pr4/live.cjs dừng vì bộ chọn chữ “Gửi riêng tư” khớp cả mô tả lẫn nút, trước khi POST. Chưa có kết quả cho lưu riêng tư, chia sẻ, xem chi tiết, rút lại hoặc hồi quy toàn bộ. Không chạy tiếp script ghi dữ liệu trong Scout.

**Đã xác minh trong Scout** qua free -h, docker stats --no-stream, docker compose ps -a và HTTP GET nội bộ. Trước khi bật có 22 GiB RAM tổng và 14 GiB khả dụng. Khi chạy, hai lần đo cho thấy khoảng 12–13 GiB khả dụng, 2 MiB swap đã dùng và khoảng 1,1–1,3 GiB cho 10 container. Đây là số đo lúc tải nhẹ, chưa có tải sinh câu trả lời AI.

| Thành phần | Kết quả ngày 13/12/2026 |
| --- | --- |
| Web và Kong | Docker healthy. http://localhost:5174/login và /demo/login trả 200. Chỉ web mở cổng trên 127.0.0.1 |
| Auth, Tenant, Document | GET /health/ready trả 200 cho cả ba |
| Mongo, Redis, S3, OPA | Mongo healthy, Document kiểm tra Redis và bucket thành công theo HealthController.java. S3 và OPA trả 200 |
| Chat | /health/live trả 200, /health/ready trả 503 với config fail, mongodb ok. app/core/config.py và app/api/controllers/health_controller.py yêu cầu cấu hình LLM cho readiness |
| Retrieval và worker | Không chạy trong nhóm minhtam-pr4. Chưa xác minh RAG và xử lý tài liệu đầu cuối |

## 7. Rủi ro, giả định và điểm còn mở

- **Đã xác minh** tại services/chat-service/app/schemas/{conversation,feedback}/response.py và contracts/openapi/chat.yaml:942–960,1036–1050. Lịch sử không trả lựa chọn chia sẻ đã lưu. Kết quả POST cũng không trả trạng thái chia sẻ. Không thể khẳng định một phản hồi cũ đang riêng tư từ ô chưa chọn khi tải lại.
- **Đã xác minh** tại bản nháp AnswerFeedback.tsx:23–45 và services/chat-service/app/services/feedback_service.py. Bản nháp luôn gửi boolean cùng nhận xét, kể cả chuỗi trống. Sau khi mở lại, người chỉ muốn sửa mức đánh giá có thể rút chia sẻ và ghi đè nhận xét cũ. Trường reason có trong handler nhưng thiếu trong schema FeedbackRequest chính. Cần phân biệt lựa chọn của người dùng với giá trị mặc định.
- **Giả định chưa duyệt**. Dùng workspace thật của PR 3 cho phản hồi, giữ nguyên demo. Hai hội thoại local là dữ liệu mẫu tạo bởi .test-data/pr4/seed.cjs. Việc chạy qua cấu hình Kong tạm không chứng minh gateway dùng chung đã sẵn sàng.
- **Chưa biết**. Hành vi mong muốn khi sửa phản hồi cũ, nhu cầu API đọc trạng thái của chính người gửi, lịch tích hợp Tenant và route Chat, kết quả với phiên hết hạn, thu hồi quyền và thiết bị di động. Chưa có kiểm thử hồi quy riêng trong diff phần 4.

## 8. Bước tiếp theo đề xuất

**Đề xuất chờ người dùng chọn**. Chạy $brainstorm để chốt hành vi khi giữ nguyên, chia sẻ hoặc rút lại sau khi tải lại trang, phạm vi dùng dữ liệu hội thoại và điều kiện tích hợp gateway. Giữ nguyên bản nháp tới khi có quyết định. Tệp .agents/skills/scout/SKILL.md yêu cầu dừng sau báo cáo và handoff.
