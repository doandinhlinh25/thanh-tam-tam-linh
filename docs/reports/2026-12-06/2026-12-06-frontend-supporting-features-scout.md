# Scout: tính năng phụ theo frontend main

## 1. Request and scope

Người dùng yêu cầu xem các tính năng còn cần hoàn thiện theo frontend, nhấn mạnh
“các tính năng bên lề”. Chỉ khảo sát, không triển khai backend/frontend hoặc Git
publication. Giữ nguyên frontend theo yêu cầu xuyên suốt cuộc trao đổi.

## 2. Overview

Frontend có admin overview/documents/evaluation/feedback/courses/settings; student
home/courses/documents/assistant/history/account; teacher home/courses/documents/
feedback. Các màn hình dùng demo adapters và state trong workspace, chưa phải
minh chứng tính năng đã được backend phục vụ xuyên suốt.

Nguồn: `apps/web/src/app/routes.ts`, `App.tsx`, các workspace và page trong
`apps/web/src/features/`. Có shared API client, nhưng tìm kiếm trong features/app
không thấy gọi fetch/requestApi; API client tồn tại không đồng nghĩa các page đã nối.

## 3. Git/baseline

- Worktree: `D:/SoftwareEngeering/duy-tam-gateway-auth-audit`.
- Branch: `feat/duy-tam-gateway-auth-integration-20261205`; HEAD `176cd0e`.
- Git status sạch trước khảo sát.
- `git ls-remote origin refs/heads/main` xác minh main vẫn
  `365ca45a34c609962f05836fb3ecd0b0118258b4` tại thời điểm khảo sát.
- Frontend trên nhánh local giữ nguyên so với main; Auth/gateway trong nhánh gồm
  các bổ sung ở #25/#26, không tự giả định chúng đã merge vào main.
- Không fetch/rebase/checkout/commit/push trong lượt Scout này.

## 4. Relevant files and verified gaps

| Tính năng phụ | Evidence frontend | Backend hiện có và khoảng thiếu |
| --- | --- | --- |
| Dashboard/thống kê và hoạt động gần đây | `admin/pages/OverviewPage.tsx`, `teacher/pages/TeacherWorkspace.tsx` đếm từ arrays; tài liệu mới, feedback hữu ích, chỉ số evaluation | Tenant có stats route trong `routes/admin/tenant.route.ts`; cần aggregation bổ sung cho documents/status/feedback/evaluation, phân theo tenant và môn phụ trách, không coi Tenant stats là dashboard đầy đủ |
| Search/filter/pagination thật | `documents/pages/DocumentsPage.tsx:34`, `feedback/pages/FeedbackPage.tsx:14` filter/slice local; feedback có 7/30 ngày | Tenant có course list/query; Chat feedback controller chỉ POST, Document controller chỉ upload. Cần API read/search/filter/paging tương ứng cho Document và Feedback; tái sử dụng phần course list đã có |
| Lưu/reset cấu hình AI/RAG | `admin/pages/SettingsPage.tsx`; `SystemSettings` trong shared domain types: llmModel, embeddingModel, topK, chunkSize, overlap, retrievalThreshold, refusalEnabled | Tenant settings hiện chỉ name/domain/description/logo (`services/tenant-service/services/tenant.service.ts:updateSettings`). Retrieval có runtime configuration và retrieval endpoint, chưa thấy API management lưu/reset bộ setting này. Cần phân định owner/settings scope và cách runtime nhận cấu hình; đổi chunk/embedding cần kế hoạch reindex tương ứng |
| Theo dõi feedback cho teacher/admin | `feedback/pages/FeedbackPage.tsx`: tìm student/question, rating, 7/30 ngày, phân trang, modal question/answer/source/category | `services/chat-service/app/api/controllers/feedback_controller.py` đã có POST submit/upsert; chưa có list/detail/admin review query trong controller/router hiện tại. Cần read model có join/enrichment đúng service boundary và course/tenant authorization, không công khai mọi lịch sử cá nhân |
| Chi tiết/status/lỗi/xử lý lại tài liệu | `documents/pages/DocumentsPage.tsx`: modal pages/chunks/extractedText/error, nút reprocess failed; trạng thái tổng quan | `UploadController.java` chỉ POST upload; annotation scan main Java chỉ Upload và Health controller. Chưa thấy public list/detail/status/reprocess/delete phù hợp UI. Cần API/job state/idempotency/ACL, đồng bộ citation/source. Không suy storage/vector capability thành endpoint quản trị có sẵn |
| Thư viện cá nhân | `student/pages/StudentDocumentsPage.tsx` timer giả lập progress/cancel; chỉ giữ tên/format/size, có xóa bản ghi trong phiên | API hiện có là course upload; chưa thấy API personal-owner library/read/delete/cancel trong Document controller. Cần quyết định tài liệu riêng hay chia sẻ môn và owner ACL trước triển khai; không tự biến upload của student thành tài liệu chung |
| Bộ đánh giá, lịch sử chạy và export | `admin/pages/EvaluationPage.tsx`, callbacks `App.tsx`: tạo set/question, run demo, metrics/history và CSV/JSON export | Chưa thấy API public cho evaluation set/job/history/export trong router/controller hiện có. Là nhóm riêng lớn hơn các tiện ích nhỏ; cần pipeline đánh giá thật, persisted run/snapshot và export được phân quyền |
| Thông tin tài khoản và phạm vi môn học | `student/pages/StudentWorkspace.tsx:320` hồ sơ minh họa, vai trò và courseIds gán sẵn | Auth có me/profile; Tenant có my-tenants/course list/enrollment/assignment. Ưu tiên tái sử dụng và xác minh dữ liệu/role scope thay vì tạo lại Auth feature. Frontend hiện không có form sửa hồ sơ/đổi mật khẩu hoặc tenant picker riêng trong route map |
| Mở lại lịch sử hội thoại | `student/pages/StudentWorkspace.tsx:311`: history trong memory, mở lại theo course | Chat đã có GET list/detail và DELETE conversations, course/source_scope/cursor/limit + ownership trong `conversation_controller.py`. Đây là reuse/integration và kiểm chứng contract, không phải yêu cầu viết mới toàn bộ history backend. Search/rename/export chưa được yêu cầu từ UI history hiện tại |

## 5. Conventions/reuse

Tái sử dụng Auth/session/MFA và CourseService authorization hiện có. Mọi dữ liệu
dashboard/search/feedback/settings phải có scope tenant, và teacher chỉ thấy môn
được phân công. Không join trực tiếp database service khác để dựng dashboard.
Giữ các contract và ownership rõ trước khi bổ sung API read/aggregation/job.

Shared frontend `requestApi` đang kỳ vọng successful/data/error, trong khi Auth
trả code/message/account theo contract legacy. Đây là dependency contract cho
đợt tích hợp sau; không đổi frontend hoặc silently rewrite Auth response trong
lượt khảo sát. Cài đặt AI phải thật sự có hiệu lực ở runtime, không chỉ lưu DB và
trả thông báo thành công.

## 6. Checks and evidence limits

Đã đọc route map, page callbacks/state, Auth/Tenant routes, Chat feedback/
conversation controllers/router, Document mapping annotations, Retrieval route
inventory và shared API client; đối chiếu main SHA trực tiếp từ remote.

Không chạy lại build/test/Docker vì không đổi code. Không xác minh các deployment
ngoài repo; “chưa thấy API” là kết luận trên controller/router source đã khảo sát,
không khẳng định mọi runtime ngoài repo đều không có tính năng đó. Không dùng kế
hoạch hay hợp đồng một mình làm bằng chứng implementation đã hoàn thiện.

## 7. Risks/unknowns

- Model/embedding option names trên UI đều là demo, chưa phải model catalog thật.
- Feedback UI lọc ngày dựa mốc demo cố định; API thật cần server timestamp/timezone,
  không dùng ngày giả làm business rule.
- Personal library chưa có policy rõ về owner/private và course scope.
- Một số tính năng có backend nhưng không có frontend action tương ứng; notification
  inbox, avatar upload, quên mật khẩu/MFA settings UI hoặc rename/export chat là
  mở rộng sản phẩm, không gắn nhãn “đang thiếu theo UI hiện có”. Auth security API
  đã tồn tại nên không lên kế hoạch viết lại chỉ vì UI chưa dùng.
- Gateway mới chỉ expose Auth subset; đưa các API phụ ra gateway là integration
  riêng có authorization và kiểm thử, không mở blanket routes.

## 8. Recommended next step

Ưu tiên phần nhỏ, nhìn thấy ngay theo UI: dashboard aggregation; đọc/lọc/phân
trang feedback; document detail/status/retry; rồi settings AI/RAG có hiệu lực và
version. Personal document library và evaluation engine cần thiết kế riêng vì
ảnh hưởng ownership/pipeline, không gọi là tiện ích nhỏ đã sẵn sàng triển khai.
Account/history ưu tiên dùng API hiện có. Không triển khai bất kỳ nhóm nào cho
tới khi người dùng chọn phạm vi/kế hoạch tiếp theo.
