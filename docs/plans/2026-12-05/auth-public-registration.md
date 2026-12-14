# Plan: API đăng ký tài khoản thường và kiểm chứng luồng Auth backend

- Task ID: `2026-12-05-auth-public-registration`
- Status: `APPROVED (by duy-tam, 2026-12-05)`
- Inputs: yêu cầu người dùng lập kế hoạch backend, giữ nguyên frontend, chưa code; `docs/reports/2026-12-05/2026-12-05-gateway-auth-scout.md`.
- Baseline: `audit/duy-tam-gateway-auth-20261205` tại `b51c955bcb6d94c030f799adb60d84ca706a318a`; main đã fetch tại `365ca45a34c609962f05836fb3ecd0b0118258b4`.
- Chưa triển khai, chưa tạo nhánh mới cho tính năng, chưa commit/push/PR.

## 1. Objective and background

Bổ sung public registration vào Auth MongoDB, để API có thể chạy chuỗi đăng ký → đăng nhập → lấy tài khoản → đăng xuất → từ chối phiên đã thu hồi. Tái sử dụng JWT, server-side session, MFA, Origin, CSRF và Tenant authorization đã có. Mục tiêu là backend sẵn sàng cho tích hợp, không tuyên bố frontend demo trở thành ứng dụng đăng nhập thật.

## 2. Scope and non-goals

Trong phạm vi: contract, request validation, registration controller/service/repository, cấu hình bật/tắt, unique index readiness, audit, test, tài liệu và CI Auth.

Ngoài phạm vi: toàn bộ `apps/web/**`; cấu hình gateway/OPA; thay identity-service; OAuth/social login; bắt buộc xác minh email; tạo tenant/course/membership tự động; sửa lại membership hoặc CourseService.canAccessCourse(); đổi quy tắc login/MFA/reset hiện có; deploy, push và merge.

Các lựa chọn chờ duyệt cùng kế hoạch: tài khoản mới active ngay, emailVerifiedAt null; trả 409 nếu email đã được sử dụng; không tự đăng nhập; đăng ký không nhận vai trò teacher/student/admin. Đây là thiết kế đề xuất, chưa phải chức năng có sẵn.

## 3. Current-state findings

- Verified: `models/account-admin.model.ts` lưu collection `accounts-admin`, email unique/lowercase, platformRole mặc định user, status initial/active/inactive, emailVerifiedAt mặc định null.
- Verified: `services/session.service.ts` chỉ chấp nhận tài khoản active, chưa xóa; `services/mfa.service.ts` sử dụng principal này khi login.
- Verified: `/api/v1/auth` và `/admin/account` cùng mount router `routes/admin/account.route.ts`; chưa có registration.
- Verified: `services/auth.service.ts` đã có provisionAccount dành cho lời mời và set_password, không dùng trực tiếp làm public registration vì khác quy tắc trạng thái/mật khẩu.
- Verified: tạo tài khoản quản trị hiện qua `routes/admin/account-admin.route.ts`, có requirePlatformAdmin; giữ nguyên guard này.
- Verified: helper password dùng bcrypt, giới hạn 72 byte; validator tạo/đổi/reset yêu cầu tối thiểu 12 ký tự. Login vẫn chấp nhận mật khẩu cũ theo contract hiện tại.
- Verified: helper ServiceError hỗ trợ status/reasonCode; middleware rateLimit dùng counter Mongo atomic, Origin kiểm tra trước thao tác ghi.
- Verified: frontend auth dùng demoAccounts/DemoUser, form demo tối thiểu 8 ký tự. Không dùng form này làm bằng chứng backend đã tích hợp hoặc làm lý do giảm chính sách mật khẩu.

Các đường dẫn Auth rút gọn trên đều nằm dưới `services/auth-service/`. Hướng dẫn repository áp dụng: `.agents/skills/plan/SKILL.md`, `docs/development/coding-conventions.md`; giữ phong cách Auth hiện có, không refactor diện rộng để đổi response envelope.

## 4. Proposed design

### API và response

`POST /api/v1/auth/register`, public, yêu cầu Origin thuộc ALLOWED_ORIGINS, Content-Type application/json. Vì dùng router chung, `/admin/account/register` là alias tương đương; không phải `/admin/account-admin/create` và không nới quyền API quản trị.

Payload chỉ gồm fullName, email, password, confirmPassword. Ví dụ:

```json
{"fullName":"Nguyễn Văn A","email":"student@example.com","password":"ExamplePass123!","confirmPassword":"ExamplePass123!"}
```

- fullName trim, 2–120 ký tự; email trim/lowercase, email hợp lệ, tối đa 254 ký tự.
- password tối thiểu 12 ký tự, tối đa 128 ký tự và không quá 72 byte UTF-8, không trim password; confirmPassword phải khớp.
- Từ chối unknown fields, gồm role, platformRole, tenantId, courseId, permissions, status, deleted, emailVerifiedAt, authVersion. Không silently nhận rồi bỏ qua quyền client gửi.
- Không nhận `name` alias hoặc role từ form demo ở giai đoạn này; contract frontend tương lai phải ánh xạ rõ fullName.

Thành công HTTP 201:

```json
{"code":"success","message":"Đăng ký thành công! Vui lòng đăng nhập.","account":{"id":"507f1f77bcf86cd799439011","fullName":"Nguyễn Văn A","email":"student@example.com","platformRole":"user","status":"active","emailVerifiedAt":null}}
```

Response dùng DTO allowlist, không trả password/hash/authVersion, security state hay session token. Không có Set-Cookie, JWT, CSRF hoặc tự tạo phiên. Phiên đang tồn tại nếu có không bị thay thế bởi register.

Lỗi đăng ký có envelope code/error/message/reasonCode theo Auth hiện có. Các mã mới được đặt trong config riêng của registration:

| HTTP | reasonCode đề xuất | Điều kiện |
| --- | --- | --- |
| 400 | REGISTRATION_INPUT_INVALID | Thiếu/sai dữ liệu, trường thừa, mật khẩu không hợp lệ |
| 403 | REGISTRATION_DISABLED | Cấu hình đóng đăng ký |
| 403 | Origin guard hiện có | Origin không hợp lệ; giữ tương thích middleware, không thay error toàn bộ API |
| 409 | REGISTRATION_EMAIL_UNAVAILABLE | Email đã tồn tại, đã soft-delete, đang initial/inactive hoặc được dành cho Super Admin; không lộ trạng thái hay loại tài khoản |
| 429 | Rate limit hiện có | Quá giới hạn; giữ Retry-After hiện có |
| 500 | Error handler hiện có | Lỗi không dự kiến; không lộ DB/stack/secret |

### Luồng ghi dữ liệu và bảo mật

1. Origin guard → registration feature gate → rate limit → DTO validation → controller → service/repository. Endpoint đặt trước verifyToken/verifyCsrf của router.
2. Cấu hình `AUTH_REGISTRATION_ENABLED` chỉ bật khi giá trị đúng quy ước `true`; mặc định đóng. Không nới requirePlatformAdmin hay verifyToken của API khác.
3. Chuẩn hóa email, bảo lưu email SUPER_ADMIN_EMAIL; tìm trùng để phản hồi sớm nhưng vẫn dựa vào unique index xử lý race. Không upsert, khôi phục hay cập nhật tài khoản đã tồn tại.
4. Hash bằng helper sẵn có; tạo AccountAdmin platformRole=user, status=active, emailVerifiedAt=null, authVersion=0, deleted=false, search theo quy ước AccountService hiện tại.
5. Ghi account và audit đăng ký thành công trong cùng transaction MongoDB. Tái sử dụng cách transaction của Auth hiện tại; nếu không thể commit thì không trả 201 hoặc để lại account nửa chừng. Không gọi AuthSecurityRepository.run chỉ để đăng ký khi chưa cần security state; login khởi tạo state theo cơ chế hiện có.
6. Chuyển duplicate-key 11000 của unique email thành cùng REGISTRATION_EMAIL_UNAVAILABLE; lỗi DB khác vẫn đi error handler. Không thay generic duplicate mapping của API khác.
7. Không gọi Tenant hay tạo membership. Sau login, người dùng chưa có membership vẫn bị từ chối thao tác tenant/course theo authorization hiện tại. Không suy quyền từ platformRole=user thành student/teacher.
8. Giữ nguyên login HTTP 200/202, cookie HttpOnly/SameSite, MFA, logout/revocation và password reset. Không đánh dấu emailVerifiedAt khi chỉ biết email do người dùng tự nhập.

### Email và gateway

Đợt này không gửi email kích hoạt và không bắt buộc xác minh email để đăng nhập; đây là chính sách đề xuất cần được duyệt, tương thích điều kiện active của backend hiện tại. Xác minh email, gửi lại mail và chống lạm dụng mail là phần riêng nếu sản phẩm yêu cầu trước khi mở đăng ký thực tế. Không dùng reset-password như API đăng ký mới.

Backend có thể kiểm chứng trực tiếp bằng HTTP với Origin hợp lệ. Gateway chưa route Auth vẫn là dependency riêng; không sửa Kong hoặc tuyên bố E2E qua gateway đạt trong phạm vi này.

## 5. Files and components affected

| Path | Change | Task |
| --- | --- | --- |
| contracts/openapi/auth-account.v1.yaml | Thêm register/request/response/errors, Origin và policy | T1 |
| contracts/examples/auth-registration.v1.json (mới) | JSON mẫu và chuỗi đăng ký/login/me/logout | T1 |
| services/auth-service/configs/registration.config.ts (mới) | Gate, constants, reason codes, rate limit | T2 |
| services/auth-service/dto/request/registration.request.ts (mới) | Validation strict, byte limit, confirm password | T2 |
| services/auth-service/dto/response/registration.response.ts (mới) | Public account allowlist | T3 |
| services/auth-service/repositories/registration.repository.ts (mới) | Tạo account và audit transaction, duplicate mapping boundary | T3 |
| services/auth-service/services/registration.service.ts (mới) | Quy tắc đăng ký, hash, bảo lưu email, không cấp quyền tenant | T3 |
| services/auth-service/controllers/admin/registration.controller.ts (mới) | HTTP 201, delegate, errorResponse hiện có | T4 |
| services/auth-service/routes/admin/account.route.ts | Mount public register trước auth/session CSRF middleware | T4 |
| services/auth-service/database/migrations/20261205-registration-email-readiness.mjs (mới) | Audit/check unique email index, dry-run/apply nếu cần | T5 |
| services/auth-service/database/auth-models.md | Chính sách tài khoản đăng ký và index readiness | T5 |
| services/auth-service/.env.example; README.md | Gate, Origin, policy, ví dụ, rollback | T7 |
| services/auth-service/test/auth-features.test.ts | Validator và policy tests | T6 |
| test/auth-features.integration.ts | Registration và full API lifecycle + race + rollback | T6 |
| .github/workflows/auth-features.yml | Mở allowlist đúng file example mới để CI không chặn; giữ nguyên check cũ | T7 |
| docs/handoffs/2026-12-05-auth-public-registration.md | Tiến độ, kết quả test/review | T7–T8 |

Không đổi model nếu index/schema hiện tại đủ. Không thêm dependency nếu các thư viện hiện có đáp ứng. Không thay package-lock chỉ để thay format. Không đọc/ghi secret thật vào tài liệu; .env vẫn ignored. Nếu cần cập nhật .env local khi triển khai, giữ tên biến đồng bộ với .env.example và không commit .env.

## 6. Ordered implementation tasks

| ID | Task | Files | Verify with | Expected | Depends on |
| --- | --- | --- | --- | --- | --- |
| T1 | Chốt contract và chính sách; ghi baseline/branch | Contract, examples, handoff | Review schema/JSON và router hiện có | Contract không nhầm registration với provisioning hoặc admin create | Kế hoạch được duyệt |
| T2 | Config/gate, validation, rate limit | Registration config/request DTO | npm run test:auth-features | Invalid fields/bytes/unknown fields bị chặn trước ghi DB | T1 |
| T3 | Registration service/repository/response | Các file mới tương ứng | npm run test:auth-features | Account và audit atomic, hash đúng, không escalations | T2 |
| T4 | Controller/router, giữ tương thích alias | Controller/account.route.ts | npm run typecheck; npm run test:auth-features | 201 không cookie; login/logout cũ không đổi | T3 |
| T5 | Xác minh index và migration an toàn | Migration/auth-models.md | Chạy dry-run với Mongo test fixture; npm run test:auth-features | Duplicate race chỉ một account; legacy collision được báo và không tự sửa | T1, T3 |
| T6 | Test chuỗi Auth và security regression | Hai test file hiện có | npm run test:auth-features; npm run test:actor-delegation; npm run test:platform | Luồng mới đạt, session/membership/actor cũ không đổi | T4, T5 |
| T7 | Cập nhật docs/env example/CI | README, example, workflow, handoff | Kiểm tra OpenAPI/JSON; git diff --check; review workflow allowlist | Contract phản ánh đúng thực thi, CI nhận file mới | T6 |
| T8 | Chạy checks đầy đủ và review diff | Report/handoff | npm run build; npm run typecheck; npm test; git diff --check | Evidence gắn đúng HEAD; frontend không có diff | T7 |

Không phân công nhiều agent trong kế hoạch này. Thực hiện tuần tự; T5 có thể chuẩn bị sau T1 nhưng dùng chung fixture/migration nên tránh sửa đồng thời test files. Các tác vụ nguồn chỉ bắt đầu ở Cook sau khi người dùng duyệt.

## 7. Dependencies and prerequisites

- Trước Cook, kiểm tra/fetch main nếu được phép và đánh giá thay đổi kể từ baseline; không tự gộp diff ngoài Auth hoặc rewrite nhánh đã publish.
- Tạo nhánh riêng `feat/duy-tam-auth-registration-20261205` khi bắt đầu triển khai; đặt nền chứa Session/MFA hiện có, ghi chính xác diff so main. Giữ nhánh thành viên khác nguyên vẹn.
- Cook đọc `.agents/skills/cook/SKILL.md`; Test/Review dùng skill tương ứng của repository; không cần skill frontend.
- MongoDB hỗ trợ transaction/replica set theo Auth hiện tại; integration fixture dùng MongoMemoryReplSet sẵn có. Nếu thiếu binary/runtime, ghi BLOCKED cho check tương ứng, không giả lập kết quả đạt.
- Unique email index phải tồn tại trước khi mở gate. Nếu legacy có email khác hoa/thường hoặc space gây collision sau normalize, dừng apply, lập danh sách xử lý riêng; không xóa/gộp dữ liệu.
- Không phụ thuộc SMTP, Redis mới hay gateway cho registration API trực tiếp. E2E qua gateway không thuộc tiêu chí hoàn thành đợt này.

## 8. Testing and verification strategy

| Acceptance criterion | Check | Level |
| --- | --- | --- |
| AC1, AC2 | Register valid; kiểm tra stored bcrypt bằng helper, public DTO, defaults; login 200, me 200, logout với CSRF, me 401 bằng cookie cũ | Integration |
| AC3 | Thiếu field, email sai, confirm mismatch, 11 ký tự, >128 ký tự, >72 byte UTF-8, whitespace, body lạ; biên 12 ký tự/72 byte | Unit/integration |
| AC4 | Inject platformRole/status/tenant/course/permissions; kiểm tra không tạo membership, không vào tenant/course khi chưa được cấp | Integration |
| AC5 | Email uppercase/trim, trùng active/initial/inactive/deleted, email Super Admin; hai request đồng thời chỉ một 201, một 409 | Integration |
| AC6 | Gate mặc định đóng, bật mới 201; Origin sai/thiếu 403; vượt quota 429/Retry-After; không ghi account khi bị chặn | Integration |
| AC7 | Fault injection lỗi audit/transaction → không có account mới; response không secret/stack; account duplicate không bị cập nhật password | Integration |
| AC8 | Alias registration tương đương; admin create vẫn đòi platform admin; login/MFA 202/reset/logout/session revocation/actor regression | Existing suites + integration |
| AC9 | Parse OpenAPI/JSON bằng thư viện sẵn có; đối chiếu schema/error/response với test; migration dry-run/index collision fixture | Contract/manual/integration |
| AC10 | npm run build, npm run typecheck, npm test, git diff --check; git diff baseline -- apps/web rỗng | Automated/manual |

Chỉ thêm test kiểm chứng security boundary, dữ liệu bền vững và hành vi HTTP; không tạo snapshot lặp cấu trúc implementation. Không chạy frontend tests/build vì không thay frontend. CI remote chỉ xác minh sau khi được phép push/PR; hiện chưa yêu cầu.

## 9. Risks and mitigations

- Đăng ký chưa xác minh email có thể bị dùng mạo danh địa chỉ: emailVerifiedAt null, không cấp quyền tenant; nếu sản phẩm yêu cầu sở hữu email phải duyệt thêm verify/resend trước rollout. Không dùng email này làm bằng chứng authorization.
- HTTP 409 tiết lộ email đã được đăng ký ở mức tồn tại: chọn để tương thích UX/API hiện tại, không tiết lộ trạng thái/role; hạn chế bằng rate limit. Nếu cần chống enumeration nghiêm ngặt phải đổi contract sang quy trình email trước khi implement.
- Frontend demo có minLength 8 và trường role: không tương thích chính sách public API này; không sửa frontend hoặc hạ security để phù hợp demo, ghi rõ mapping cho đợt tích hợp sau.
- Dữ liệu legacy và unique index: migration chỉ kiểm tra/báo cáo mặc định, apply có kiểm soát, không normalize hàng loạt không review.
- Gate bật khi chưa có index/gateway policy triển khai đúng sẽ tạo rủi ro vận hành: default đóng, mở riêng sau kiểm chứng/staging và được phê duyệt rollout.
- Rate limit sau proxy: dùng req.ip theo cấu hình hiện tại, không bật trust proxy toàn bộ; kiểm chứng direct API và ghi dependency IP forwarding trước gateway rollout.
- Test transaction khác Mongo standalone: yêu cầu replica set, không fallback thành ghi hai bước không atomic.

## 10. Acceptance criteria

- [ ] AC1: Hợp đồng public register chính thức, HTTP 201 và DTO an toàn; không phát hành JWT/cookie/session khi đăng ký.
- [ ] AC2: Tài khoản mới active/user, email chưa verified, đăng nhập/me/logout/revocation chạy được bằng API hiện có.
- [ ] AC3: Validation strict gồm confirm và UTF-8 byte limit; không ảnh hưởng login mật khẩu legacy.
- [ ] AC4: Không thể tự cấp role/admin/teacher, tenant, membership hoặc course permissions.
- [ ] AC5: Email normalization, reserved email, duplicate/race an toàn; không hồi sinh hoặc ghi đè tài khoản cũ.
- [ ] AC6: Gate/Origin/rate-limit bảo vệ registration mà không yêu cầu session/CSRF sẵn có.
- [ ] AC7: Account/audit ghi atomic; không lộ secret và không để account nửa chừng khi lỗi.
- [ ] AC8: Alias và toàn bộ Auth/Actor/Tenant integration hiện có không bị regression.
- [ ] AC9: OpenAPI/examples, env example/README và index readiness có bằng chứng tương ứng.
- [ ] AC10: Build/typecheck/tests phù hợp đạt, frontend giữ nguyên, diff đúng phạm vi; chưa push/merge/deploy nếu chưa được yêu cầu.

## 11. Rollback or recovery

Đóng AUTH_REGISTRATION_ENABLED và khởi động lại service theo cơ chế deploy hiện hành để chặn đăng ký mới. Giữ login/session cho tài khoản đã tạo, không xóa account/audit/membership và không thu hồi toàn bộ phiên khi rollback tính năng. Nếu cần revert commit, chỉ revert phần registration; không rollback độc lập về Auth cũ thiếu server sessions. Unique index hiện có không bị drop. Xử lý account lỗi chỉ qua quy trình quản trị đã xác thực, không script xóa hàng loạt. Secret/cấu hình production nằm ngoài Git và mở gate cần phê duyệt triển khai riêng.

## 12. Completion checklist

- [ ] Các quyết định mục 2 được người dùng duyệt; Status đổi APPROVED trước Cook.
- [ ] T1–T8 xong hoặc phần hoãn có phê duyệt rõ.
- [ ] AC1–AC10 có bằng chứng Test gắn đúng branch/commit.
- [ ] Review security/integration ghi kết luận; không tự claim review độc lập nếu chưa có.
- [ ] Docs/contract/env example/migration được cập nhật tương ứng.
- [ ] Handoff ghi frontend/gateway vẫn chưa tích hợp, tình trạng CI và runtime.
- [ ] Không có apps/web diff hoặc secret trong tracked files; chưa push/PR/deploy.
