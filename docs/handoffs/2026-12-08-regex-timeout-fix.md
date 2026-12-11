# Cook — regex Kong và timeout Auth

## Phạm vi đã duyệt

Người dùng yêu cầu sửa F10 regex Kong và C1 timeout Auth, push lại các nhánh
duy-tam, review lại; giữ nguyên frontend, chưa merge main, không sửa phần Lavie.
Hai việc cụ thể từ review là kế hoạch triển khai của lượt này.

## Thay đổi

1. Đổi regex paths `~^/…` → `~/…` đúng schema của Kong đang dùng; giữ `$`, các
   nhóm path, HTTP methods, HTTPS và strip_path. Router `traditional_compatible`
   tự thêm neo đầu `^`, xem [mã nguồn Kong 3.9.1](https://github.com/Kong/kong/blob/3.9.1/kong/router/transform.lua#L305).
   Regression model phản ánh neo do router thêm, schema-prefix assertions và
   HTTPS E2E chặn `/prefix/api/v1/auth/login` và `/prefix/api/v1/auth/me`.
2. Tenant ActorDelegationService dùng AbortController với timer3s được giữ đến
   khi đọc xong body, clear trong finally. Deadline monotonic được kiểm tra sau
   headers/body và trước diễn giải JSON error: response quá hạn không được thành
   session403 hoặc được authorize chỉ vì event loop chưa chạy callback abort.
   Các reason code credential/schema/session đúng hạn giữ nguyên.
3. Hồi quy: valid/expired body chậm đều503; fake monotonic clock chứng minh
   late headers401, late expired body và late malformed body đều
   AUTH_DEPENDENCY_UNAVAILABLE trước CourseService ACL. Tái sử dụng canAccessCourse.

Không thay membership logic, frontend, database schema, secrets hoặc thư viện.
Hai file test Chat và lifecycle của Lavie không sửa. F8/F9 tiếp tục chuyển
Lavie306 theo PR #23/#21, không skip/đổi Python/hash để ép CI xanh.

## Kiểm tra và đồng bộ

- Static Gateway trên #26: 6/6 passed.
- Actor Delegation Mongo/API: 9/9 passed, gồm ca timeout và clock regression mới.
- Node workspace typecheck: passed.
- Toàn bộ Node/build kiểm tra trên nhánh nền trước push; kết quả chốt trong report.
- Mỗi nhánh sửa các route đã có ở chính nhánh đó; không đưa route personal hay
  reporting vào nhánh Gateway nền. Operations route tests mô phỏng cùng neo.
- Chỉ push sáu PR author tamduyngn, fast-forward; không force hoặc merge main.
- Local không có Docker: theo dõi Gateway CI trên pinned image để kiểm chứng
  schema parse và HTTPS/fault phases sau push. Không tự nhận production E2E.

## Publication và Review

- Full Node/build ở #26:87 passed; typecheck passed. Static từng nhánh passed,
  Actor Delegation9/9. Push đủ #26 `be986a5`, #27 `2f8bc35`, #28 `2d1c28d`,
  #29 `8c62f21`, #30 `d8ab85a`, #36 `fa956f6`; tất cả PR vẫn open, chưa merge.
- Auth CI mới success cả sáu. Gateway parse/start và năm phase gate/functional/
  rate-client1/client-ips/opa-down passed ở artifacts #26/#36; regex đã khắc phục.
- Review **REQUEST CHANGES** cho merge readiness: lỗi mới F12 helper fault-test
  đòi JSON khi Kong trả502 chủ động tạo, khiến chưa chạy được phần fault/Mongo
  outage còn lại. Đây là phần Duy Tâm. Operations vẫn đúng F8/F9 thuộc Lavie,
  giữ nguyên theo yêu cầu.
- Báo cáo: `docs/reports/2026-12-08/2026-12-08-regex-timeout-review.md`.
  Review chỉ ghi docs cục bộ, không sửa thêm implementation hoặc merge main.
