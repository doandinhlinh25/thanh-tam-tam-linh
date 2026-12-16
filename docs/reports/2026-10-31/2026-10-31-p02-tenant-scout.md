# P02-tenant — SCOUT (2026-10-31)

## 1. Request and scope

- Request: thực hiện `docs/prompts/ai01/linh/Thanh-Tam-Bo-Prompt-Nhieu-AI-R0-R1-v1.1/thanh-tam-bo-prompt-multi-ai-v1.1/R0-on-dinh-hien-trang/P02-tenant-prompt-v1.0.md`.
- Stage: `SCOUT` mặc định theo prompt; chỉ khảo sát tenant/course/membership/quota hiện có. Không sửa code, contract, test chung hoặc triển khai nghiệp vụ V4 mới.
- Code owner cho các stage sau: `services/tenant-service/**`. Artifact riêng: `2026-10-31-p02-tenant`.

## 2. Project overview

- **Verified:** Root `package.json` khai báo Node workspaces `packages/*`, `services/*`; tenant-service dùng Express, TypeScript và Mongoose (`services/tenant-service/package.json`, `README.md`). `apps/web/src` thực tế có mã React; mô tả `apps/web/` rỗng trong `AGENTS.md` đã cũ.
- **Verified:** Tài liệu V4 có trong `docs/prompts/ai01/linh/Thanh-Tam-Bo-Prompt-Nhieu-AI-R0-R1-v1.1/thanh-tam-bo-prompt-multi-ai-v1.1/reference/Thanh-Tam-Tai-Lieu-Tong-Hop-BRD-Kien-Truc-V4.md`; đây là mục tiêu thiết kế, không phải bằng chứng implementation. Phần 4, 6–8 và 13 quy định tenant/course ACL và quota; P02 giới hạn R0 vào hành vi đã có.

## 3. Git state

- **Verified:** Checkout `C:/Users/User/MyProjects/thanh-tam-tam-linh`, branch `Linh`, HEAD `066baea` (`git status --short --branch`, `git branch -vv`, `git log -10 --oneline`). Branch báo ahead `origin/Linh` 1 commit theo cache local; không kiểm tra độ mới remote. Remote `origin` trỏ GitHub. Baseline trong prompt `6663a36` là ancestor, không phải HEAD hiện tại.
- **Verified:** Có worktree khác tại `C:/Users/User/.codex/worktrees/f1ab/thanh-tam-tam-linh` ở `f65831c` (detached). Working tree hiện tại có một file tracked sửa `docs/documents/assignments/02-platform-saas-Duy-Tam.md` và nhiều file untracked ở `docs/` và `output/`; toàn bộ là công việc có sẵn, được giữ nguyên. Không có thay đổi hiện hữu trong `services/tenant-service/**` theo `git status --short`.
- Lệnh Git dùng `-c safe.directory=...` cho từng lệnh vì tài khoản sandbox khác chủ sở hữu thư mục. Không sửa Git config. Không tạo branch/worktree trong stage đọc.

## 4. Files and current behavior

| File | Hành vi cũ (AS-IS, verified) | Thay đổi | Test/bằng chứng | Tình trạng |
| --- | --- | --- | --- | --- |
| `services/tenant-service/services/tenant.service.ts`, `models/tenant.model.ts` | Tạo tenant với owner trong transaction; platform admin sửa status/quota; owner chỉ sửa settings; `getMyTenants` dựa membership active. | Không | `test/platform.integration.ts:526` trở đi có create/owner/settings cases. | Đã khảo sát |
| `services/tenant-service/services/membership.service.ts`, `models/tenant-membership.model.ts` | Thêm/mời/nhận/thu hồi thành viên; bảo vệ owner cuối; thu hồi xóa assignment và drop enrollment. Unique `(tenantId,userId)`. | Không | `test/platform.integration.ts:760` trở đi có revoke/owner/invitation cases. | Đã khảo sát |
| `services/tenant-service/services/course.service.ts`, `models/course.model.ts`, `models/course-enrollment.model.ts`, `models/lecturer-assignment.model.ts` | Course CRUD, lecturer assignment, student enrollment; `canAccessCourse` kiểm tenant/member/course và role. Các truy vấn ghi dùng `withTenant` và tenantId. | Không | `test/platform.integration.ts:588` trở đi có course ACL cơ bản. | Đã khảo sát |
| `services/tenant-service/routes/internal.route.ts`, `controllers/internal.controller.ts`, `middlewares/security.middleware.ts`, `middlewares/admin/auth.middleware.ts` | Document credential chỉ vào `/authorization/course`; Chat credential vào `/authorization/check` và `/quota/chat/consume`; cả ba route gọi Auth introspection từ cookie. | Không | Route và middleware; chưa thấy test `/authorization/check` hoặc Document credential trên quota trong `test/platform.integration.ts`. | Đã khảo sát |
| `services/tenant-service/services/quota.service.ts`, `models/quota-usage.model.ts` | Quota ngày UTC trong transaction, unique `(tenantId,requestId)`, retry cùng user/course trả `consumed:false`; quota đầy trả 409. | Không | `test/platform.integration.ts:730` có concurrent quota và retry. | Đã khảo sát |

`services/tenant-service/routes/admin/**` dùng `resolveTenant` để kiểm tenant active và membership active trước route tenant-scoped; `services/tenant-service/helpers/tenant.helper.ts` kiểm tương tự trong transaction ghi. `services/tenant-service/validates/internal.validate.ts` chỉ cho phép các action nội bộ đang được định nghĩa. `contracts/openapi/common.yaml` không xác nhận các endpoint này; không đánh dấu V4 TO-BE là AS-IS.

## 5. Conventions and commands

- `docs/development/coding-conventions.md`: validation nghiệp vụ trong service nếu là hàm valid trả boolean; exported public API cần JSDoc; giá trị nghiệp vụ/route/status/role phải có constant/config, không khai báo biến trong vòng lặp. User bổ sung không hard-code và JavaDoc/JSDoc cho public API. Các stage sửa code phải tuân thủ.
- Root scripts: `npm run build`, `npm run typecheck`, `npm test`, `npm run test:platform` (`package.json`). Tenant workspace có `build` và `typecheck`, không có script `test` riêng (`services/tenant-service/package.json`).
- **Executed:** `npm run typecheck --workspace @saas/tenant-service` — exit 0. **NOT RUN:** build và `npm run test:platform`; không suy ra test pass từ typecheck. Test platform khởi động nhiều service và Mongo memory server (`test/platform.integration.ts:185-236`).

## 6. Findings and risks for a later plan

1. **Verified code path, untested outcome:** `CourseService.canAccessCourse` trả `true` cho owner/admin trước khi kiểm `course.status === "active"` (`course.service.ts:45-48`). Vì nội bộ gọi hàm này cho `document:upload` và `chat:ask` (`internal.controller.ts`), owner/admin có thể được cấp quyền trên draft/archived course. Cần regression test chứng minh HTTP behavior và chốt hành vi tương thích trước khi sửa; V4 đề xuất hạn chế archived nhưng P02 không tự đổi chính sách.
2. **Verified code path, potential authorization gap:** Với role khác owner/admin/lecturer, `canAccessCourse` rơi vào nhánh enrollment mà không yêu cầu rõ `member.role === "student"` (`course.service.ts:46-58`). Schema chỉ cho 4 role (`tenant-membership.model.ts`), nên cần test role hợp lệ và xác nhận có tình huống thực tế trước khi coi là lỗi khai thác được.
3. **Verified coverage gap:** Route credential được tách đúng trong `internal.route.ts:8-27`, nhưng `test/platform.integration.ts` chỉ test Document credential trên `/authorization/course` và Chat credential trên quota (`:696-760`); chưa thấy negative test Document credential gọi quota, Chat credential gọi course, hoặc `/authorization/check`. P08 sở hữu test chung; P02 chỉ thêm test trong owner path khi được duyệt và đề nghị P08 bổ sung integration test.
4. **Verified contract boundary:** `QuotaService.consumeChat` xử lý retry theo `(tenantId,requestId,userId,courseId)` và unique index (`quota.service.ts:13-28`, `quota-usage.model.ts`). Endpoint hiện không nhận nội dung câu hỏi, nên không thể xác minh “same requestId + different content” trong V4 nếu không đổi contract; để lại cho quyết định liên service, không tự triển khai reserve/commit hay đổi HTTP 409.
5. **Verified maintainability debt:** Nhiều public method trong `course.service.ts`, `membership.service.ts`, `quota.service.ts` thiếu JSDoc đầy đủ; route, role, status, HTTP code, quota default nằm trực tiếp trong source. Đây là lệch convention, nhưng refactor hàng loạt có rủi ro scope/contract; chỉ chỉnh đúng đoạn được duyệt nếu bước sau sửa bug.

## 7. Unknowns, integration dependencies, next step

- **Unknown:** remote `origin` có thay đổi mới hay không; không fetch trong SCOUT. Không có test runtime nào được chạy, nên các lỗ hổng nêu trên chưa được tái hiện qua HTTP.
- **Dependency:** P08 sở hữu `test/platform.integration.ts`; các regression liên service cần đề nghị P08. Quyết định course draft/archived đối với owner/admin và tương thích 409 quota cần chủ dự án/điều phối viên xác nhận trước PLAN/COOK.
- **Recommended:** Sau khi duyệt phạm vi các finding, chuyển sang `$plan` cho hardening đã thống nhất; thêm `$brainstorm` riêng nếu chính sách course status có nhiều lựa chọn. Không tự sang stage tiếp.

## 8. Files untouched and rollback

- Chưa sửa `services/tenant-service/**`, `test/**`, `contracts/**`, các service khác, `AGENTS.md`, `.agents/**` hoặc tài liệu của người khác. Chỉ thêm báo cáo/handoff P02. Rollback artifact: xóa riêng hai file `2026-10-31-p02-tenant-*` nếu chủ dự án yêu cầu; không cần rollback code/data.
