# Plan: Đưa người dùng vào tổ chức — tên/email thành viên, email mời, owner qua email (mục 1.3–1.5)

- Task ID: `2026-12-23-tenant-onboarding`
- Status: `APPROVED (by Thanh, 2026-12-23: "xác nhận lên plan rồi cook, test, review luôn"; quyết định 1.3-A, 1.4-A, 1.5-A trong brainstorm)`
- Inputs: brainstorm `docs/reports/2026-12-23/2026-12-23-tenant-onboarding-brainstorm.md` và handoff `docs/handoffs/2026-12-23-be-remaining-items.md` (nhánh `docs/be-remaining-brainstorm`); hợp đồng `contracts/openapi/tenant-management.v1.yaml`
- Baseline: `origin/main` @ `3de2d1d`
- Phạm vi: chỉ logic BE (auth-service, tenant-service, hợp đồng). Không sửa `apps/web` (FE làm song song). Không đụng AI.

## 1. Objective and background
Quản trị viên đưa được người vào tổ chức và môn học hoàn toàn qua API: thấy tên/email thành viên để chọn người; người được mời mới hiểu phải đặt mật khẩu trước; platform admin tạo được tổ chức cho chủ sở hữu mới chỉ bằng email.

## 2. Scope and non-goals
Trong phạm vi:
- **1.3:** Auth thêm `POST /internal/account/lookup-many`. Tenant gắn `account` (`fullName`, `email`) vào `members/list`, `courses/{courseId}/students`, `courses/detail/{id}` (lecturers).
- **1.4:** Nội dung email mời rõ ràng (tên tổ chức, vai trò, hạn, nhắc đặt mật khẩu trước). Token `set_password` có hạn riêng `SET_PASSWORD_TOKEN_SECONDS` (mặc định 86400). `password_reset` giữ `ACTION_TOKEN_SECONDS`.
- **1.5:** `createTenant` nhận `ownerEmail` (loại trừ với `ownerId`). Tổ chức được tạo không có owner, kèm lời mời `tenant_owner` do platform phát hành. Nhận lời mời thì thành owner.

Ngoài phạm vi: tìm người theo email; mở `account-admin`; trang FE; gửi lại lời mời owner do platform phát hành (platform admin tạo lại nếu cần).

## 3. Current-state findings
- `AuthClient.request` chỉ kiểm `payload.account` (`services/tenant-service/helpers/auth.helper.ts:33-95`). Auth internal router dùng `verifyService("AUTH_TENANT_TOKEN")` (`services/auth-service/routes/internal.route.ts`).
- `getMembers` trả document membership, chỉ có `userId` (`membership.service.ts:104-128`). `getCourseDetail`/`getCourseStudents` trả assignment/enrollment thô (`course.service.ts`).
- `createInvitation` gửi mail chỉ chứa URL (`membership.service.ts:293-297`). Joi chặn mời `tenant_owner`, và service cũng chặn (`:229`).
- `sendPasswordToken` dùng `ACTION_TOKEN_SECONDS` (mặc định 1800) cho cả hai mục đích (`auth.service.ts:137-181`).
- `createTenant` luôn tạo membership owner từ `ownerId || createdBy`, và gọi `getAccount` (cần `active`) (`tenant.service.ts`).
- `acceptInvitation` yêu cầu người mời còn là manager đủ quyền (`membership.service.ts` `acceptInvitation`). Lời mời do platform phát hành không thỏa điều kiện này.

## 4. Proposed design
**Auth:**
- `POST /internal/account/lookup-many` `{userIds: string[1..100], unique, hex24}` → `{code:"success", accounts:[{id, email, fullName, status}]}` gồm tài khoản chưa xóa (cả `initial`), và Super Admin cấu hình. Id không tồn tại bị bỏ qua.
- `sendPasswordToken`: `set_password` dùng `SET_PASSWORD_TOKEN_SECONDS` (mặc định 86400, phải là số nguyên dương).

**Tenant:**
- `AuthClient.getAccounts(ids)`: chia lô 100, kiểm schema từng phần tử, trả `Map`. Lỗi Auth giữ nguyên quy ước hiện có: 503 (không trả danh sách thiếu tên một cách im lặng).
- `members/list`: mỗi phần tử thêm `account: {fullName, email} | null` (null nếu Auth không còn tài khoản đó).
- `courses/{courseId}/students`: mỗi enrollment thêm `account: {fullName, email} | null` (người xem đã được giới hạn: owner/admin/lecturer được phân công).
- `courses/detail/{id}`: mỗi lecturer thêm `account`. Manager và lecturer thấy `{fullName, email}`; student chỉ thấy `{fullName}` (giảm lộ email).
- Email mời: tiêu đề "Lời mời tham gia {tên tổ chức}", nội dung gồm vai trò, hạn, nhắc người mới dùng email đặt mật khẩu gửi riêng, và URL `{APP_URL}/accept-invitation#token=…` trên một dòng riêng.
- `createTenant` với `ownerEmail`:
  1. provision tài khoản qua Auth (có thể gửi email đặt mật khẩu);
  2. transaction: tạo tenant + lời mời `tenant_owner` (`platformIssued: true`, `invitedBy` = platform admin), không tạo membership;
  3. gửi email mời. Nếu bước 3 lỗi: thu hồi lời mời và xóa tenant vừa tạo (chỉ khi chưa có membership), rồi trả lỗi để platform admin tạo lại.

  Response thêm `ownerInvitation: {id, email, role, expiresAt}`.
- `acceptInvitation`: lời mời `platformIssued` bỏ qua kiểm tra người mời; vẫn kiểm email, trạng thái, hạn, tenant active, quota.
- Model `TenantInvitation`: thêm `platformIssued: Boolean` (mặc định false).
- Hợp đồng `tenant-management.v1.yaml`: `TenantCreate.ownerEmail`, `ownerInvitation`, `Membership.account`, `Enrollment.account`, `LecturerAssignment.account`, mô tả email/hạn token, và mô tả nhận lời mời owner do platform phát hành.

## 5. Files and components affected
| Path | Change |
| --- | --- |
| `services/auth-service/routes/internal.route.ts`, `controllers/internal.controller.ts`, `services/account.service.ts`, `services/auth.service.ts`, `.env.example`, `README.md` | lookup-many, TTL `set_password` |
| `services/tenant-service/helpers/auth.helper.ts` | `getAccounts` |
| `services/tenant-service/services/membership.service.ts` | làm giàu members, email mời, lời mời owner của platform, accept |
| `services/tenant-service/services/course.service.ts` | làm giàu lecturers/students |
| `services/tenant-service/services/tenant.service.ts` | `ownerEmail` |
| `services/tenant-service/validates/admin/tenant.validate.ts` | `ownerEmail` xor `ownerId` |
| `services/tenant-service/models/tenant-invitation.model.ts` | `platformIssued` |
| `services/tenant-service/controllers/admin/tenant.controller.ts` | trả `ownerInvitation` |
| `contracts/openapi/tenant-management.v1.yaml` | cập nhật |
| `test/platform.integration.ts` | test tích hợp |
| `.github/scripts/check-auth-scope.sh`, `.github/workflows/auth-features.yml` | pin các file bị pin |

## 6. Ordered implementation tasks
| ID | Task | Verify with | Expected |
| --- | --- | --- | --- |
| T1 | Auth lookup-many + TTL | `npm run typecheck`, test tích hợp | pass |
| T2 | Tenant `getAccounts` + làm giàu 3 danh sách | test tích hợp | tên/email đúng, người không đủ quyền không thấy email |
| T3 | Email mời mới | test đọc mail SMTP giả | có tên tổ chức, vai trò, nhắc đặt mật khẩu, URL |
| T4 | `ownerEmail` + accept owner do platform phát hành | test tích hợp | tenant không owner → nhận lời mời → owner; xor; bù trừ khi mail lỗi |
| T5 | Hợp đồng + test gateway | `node --test test/gateway-tenant-course-config.test.js` | pass |
| T6 | Hồi quy | `npm run build`, `npm run typecheck`, `npm run test:platform`, `npm run test:auth-features`, `npm run test:tenant-course`, `npm run test:activity`, `npm run test:notifications`, `npm run test:tenant-quota-policy`, Node test tĩnh | pass |
| T7 | Kiểm tra trên stack đang chạy (người dùng cho phép dùng) | gọi API qua `127.0.0.1:8080` nếu image đã chứa code mới; nếu không thì ghi là chưa chạy | — |

## 7. Dependencies and prerequisites
`npm ci` ở worktree (đã chạy); Mongo 7.0.24 cho `mongodb-memory-server` (có trong cache).

## 8. Testing and verification strategy
| AC | Check | Level |
| --- | --- | --- |
| AC1 `members/list` có `account.fullName/email` | platform.integration | integration |
| AC2 `students` và `courses/detail` lecturers có `account`; student chỉ thấy `fullName` lecturer | platform.integration | integration |
| AC3 lookup-many: service token bắt buộc, giới hạn 1..100, bỏ qua id lạ, không trả password/hash | platform.integration | integration |
| AC4 email mời có tên tổ chức, vai trò, nhắc đặt mật khẩu, URL | platform.integration | integration |
| AC5 token `set_password` hạn 24 giờ, `password_reset` giữ 30 phút | platform.integration (đọc `ActionToken.expiresAt`) | integration |
| AC6 `ownerEmail`: tenant không owner, lời mời `tenant_owner`, nhận → owner; `ownerId`+`ownerEmail` → 400 | platform.integration | integration |
| AC7 hợp đồng ↔ Kong ↔ Express vẫn khớp | gateway test | config |
| AC8 không hồi quy | các lệnh T6 | regression |

## 9. Risks and mitigations
- Thêm một lời gọi Auth cho mỗi trang danh sách: chia lô 100, timeout 5 s như lookup hiện có.
- Tenant không owner: các thao tác của owner (settings) chưa dùng được cho tới khi nhận lời mời; platform admin vẫn sửa được qua `edit/{id}`.
- Bù trừ khi gửi mail lỗi xóa tenant mới tạo: chỉ xóa khi chưa có membership, để tránh xóa nhầm.

## 10. Acceptance criteria
- [ ] AC1–AC8.

## 11. Rollback or recovery
Revert commit. Trường mới (`platformIssued`, `account` trong response) là cộng thêm, client cũ bỏ qua được. Không có migration.

## 12. Completion checklist
- [ ] Tasks done
- [ ] `$test` report
- [ ] `$review` độc lập
- [ ] Contract updated
- [ ] Handoff updated
