# Review sau push regex Kong và timeout Auth — 2026-12-08

## Kết luận

F10 regex route và C1 timeout Auth đã được sửa, push vào sáu nhánh duy-tam và
kiểm chứng lại. **REQUEST CHANGES** cho trạng thái sẵn sàng merge: Gateway còn
finding F12 ở helper fault-test; Operations còn hai lỗi Chat F8/F9 của Lavie306
được giữ nguyên theo yêu cầu. Auth CI đã **success cả sáu head mới**, gồm #36
trước đó lỗi timeout403/503.

Đây là tự review cùng chat, không phải phê duyệt độc lập của con người. Giai đoạn
review không sửa thêm implementation; chỉ ghi report/handoff cục bộ sau push.
Không merge main, sửa frontend, nhánh hoặc phần Chat của Lavie.

## Phạm vi và publication

| PR | Head đã push/review | Auth CI | Gateway CI | Operations CI |
| --- | --- | --- | --- | --- |
| [#26](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/26) | `be986a57b58d1ada17179d898476198c65904b70` | success | failure | Không có workflow |
| [#27](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/27) | `2f8bc354803e35aa8b89b619470c90c1350db7fc` | success | failure | failure |
| [#28](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/28) | `2d1c28da3e569ecd378da3ff97cfd053673c8857` | success | failure | failure |
| [#29](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/29) | `8c62f21de5e32958aa3750db8118e0eb55b6bd93` | success | failure | failure |
| [#30](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/30) | `d8ab85a26ae334e7fcbd0a6668acffee1c589f72` | success | failure | failure |
| [#36](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/36) | `fa956f65817a7e50b5c62b8f42860a483edbe8f8` | success | failure | failure |

GitHub API xác minh author tamduyngn, base main, open, merged=false, đúng từng
head. Push atomic fast-forward, không force hoặc rewrite history. Chỉ merge bổ
sung từ nhánh duy-tam trước sang nhánh sau, không merge PR/main.

Mỗi nhánh chỉ đổi prefix regex của các route đã có ở chính nhánh đó. Đã so sánh
toàn YAML trước/sau: chỉ `~^/` → `~/`, giữ nguyên cấu trúc service/route, methods,
protocols và phần còn lại của regex. Không đưa reporting/personal route về #26.
Auth transport implementation giống nhau trên cả sáu head. Diff allowlist,
`git diff --check` và sáu merge-tree checks với main `7792d1e` đều đạt.

## Kiểm chứng hai lỗi vừa sửa

### F10 — regex route: đã khắc phục

- Kong schema nhận `~/…`; router traditional_compatible thêm neo đầu `^` trong
  [source Kong 3.9.1](https://github.com/Kong/kong/blob/3.9.1/kong/router/transform.lua#L305).
  Giữ `$` ở cuối và các nhóm path. Static model được sửa để phản ánh neo này.
- Static test kiểm tra schema prefix cho mọi route; kiểm tra prefix/suffix ngoài
  ý định. HTTPS E2E bổ sung `/prefix/api/v1/auth/login` và `/prefix/api/v1/auth/me`.
- [Gateway #26 head be986a5](https://github.com/doandinhlinh25/thanh-tam-tam-linh/actions/runs/48021889850/job/147324799634)
  và [Gateway #36 head fa956f6](https://github.com/doandinhlinh25/thanh-tam-tam-linh/actions/runs/48021890693/job/147324750980)
  có config parse thành công, Kong start thành công; report xác nhận các pha
  `gate`, `functional`, `rate-client1`, `client-ips`, `opa-down` PASS, cleanup PASS.
  `functional` gồm đăng ký, đăng nhập, logout, MFA202 và kiểm tra exact routing.
- Không gọi toàn suite Gateway PASS: cả hai run dừng tại lỗi khác F12 bên dưới.

### C1 — timeout Auth: đã khắc phục và bổ sung regression xác định

- Tenant giữ AbortController/timer3s cho cả fetch headers và response.json,
  clear trong finally. Deadline dùng performance.now, kiểm tra sau headers/body
  và trước diễn giải JSON error, ngăn response quá hạn thành403/session error.
- Hồi quy HTTP thật: body chậm3500ms với payload còn hạn hoặc đã hết hạn đều503
  AUTH_DEPENDENCY_UNAVAILABLE. Không đổi assertion sang403 hoặc tăng deadline.
- Hồi quy fake monotonic clock: late headers401, late expired body và late
  malformed JSON đều503 ngay cả khi callback abort chưa chạy; CourseService
  không được gọi cho response muộn. Các mock/env được restore sau test.
- Vẫn tái sử dụng canAccessCourse; không sửa membership/session policy hoặc
  service credentials. Lỗi credential/schema/session đúng hạn giữ contract cũ.
- Local Actor Delegation9/9; full Node/build87/87 trên #26 và typecheck đạt.
  [Auth CI #36](https://github.com/doandinhlinh25/thanh-tam-tam-linh/actions/runs/48021890640/job/147324750418)
  success; các check Auth của năm head còn lại cũng success. Không chỉ dựa vào
  việc một ca timeout cũ tình cờ pass.

## Finding mới — confirmed verification defect

### F12 — Medium/P2: helper fault-test parse JSON trước khi kiểm tra HTTP502

- **Vị trí:** `test/gateway-auth.e2e.mjs:35`–`:36`, caller fault phase tại `:189`.
- **Lỗi:** `send()` yêu cầu mọi response không rỗng phải parse được JSON. Fault
  phase cố tình đổi Auth upstream sang port65534 không lắng nghe và dự kiến
  chấp nhận502/503, nhưng helper ném lỗi trước khi trả HTTP status cho assertion.
- **Bằng chứng:** cả artifact #26/#36 nói trên ghi PASS năm phase trước; ở
  `faults` ghi `Expected JSON or empty gateway response`. Sanitized Kong log xác
  nhận `connect() failed (111: Connection refused)` của GET /api/v1/auth/me đến
  upstream65534 và `GET /kong_error_handler 502`. Không còn lỗi regex parse.
- **Tác động:** CI Gateway đỏ; không chạy tiếp được kiểm tra upstream body
  timeout504, mutation không retry và phase Mongo outage. HTTP502 trong ca này
  là failure đã chủ động tạo; chưa có bằng chứng Auth thực tế cho phép truy cập.
- **Phân loại:** lỗi helper/contract kiểm thử đã xác nhận. Log không lưu body
  thô/content-type nên không khẳng định nội dung non-JSON chắc chắn là HTML.
- **Nguồn:** helper và fault suite thuộc phần Gateway Duy Tâm ở #26, không phải
  phần Lavie. Đợt fix hiện tại chỉ thêm negative routing cases, không đổi parser.
- **Khuyến nghị:** xác định format mong đợi của Gateway-generated502/504. Nếu
  cần JSON, gửi Accept:application/json và kiểm chứng format bằng pinned image;
  nếu chấp nhận raw error body, tách bounded raw mode cho fault requests, vẫn
  assert status/no success/no mutation retry và không nới parser cho normal APIs.
  Không skip fault suite hoặc cho mọi non-JSON response mặc nhiên pass.
- **Phạm vi:** #26 và các nhánh kế thừa; cần xử lý tiếp trước merge readiness.

## F8/F9 — giữ nguyên để Lavie306 xử lý

Hai test và Chat actor lifecycle giống hệt main trên cả sáu head; không sửa code,
hash, Python version hoặc skip marker của phần này theo yêu cầu người dùng.

- F8: `services/chat-service/tests/contract/test_retrieval_contract.py:12`, hash
  CRLF khác canonical LF; nguồn `bbf24a4`, tác giả Lavie306,
  [PR #23 / integrate/system-final](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/23).
- F9: `services/chat-service/tests/unit/test_actor_delegation.py:268`, ca cancel
  trước retrieval phụ thuộc event-loop scheduling và fail Python3.11; nguồn
  `44eae314`, Lavie306,
  [PR #21 / feat/chat-service-complete](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/21).
  Không khẳng định production bypass từ riêng test thất bại.

Đã đọc lại cả năm Operations artifact trên head mới: mỗi run vẫn đúng hai test
F8/F9 failed, không thêm failure Python khác. #27:463 passed/2 failed/2 skipped;
#28/#29:464 passed/2 failed/2 skipped; #30/#36:472 passed/2 failed/2 skipped.
Java native stage của Operations chưa đến sau Python failure, không tính là pass.
Không tự liên hệ hoặc gửi comment cho Lavie306.

## Acceptance và giới hạn

| Yêu cầu | Kết quả |
| --- | --- |
| Sửa regex schema, giữ route boundaries | Đạt static trên cả sáu nhánh và runtime representative #26/#36 |
| Bounded Auth headers/body, đúng timeout error | Đạt regression9/9 và Auth CI cả sáu head |
| Push đúng nhánh duy-tam | Đạt, các head/author/open state đã xác minh |
| Frontend và phần Lavie giữ nguyên | Đạt; diff/path/blob checks |
| Chưa merge main | Đạt; không push ref main hoặc gọi merge API |
| Toàn CI và full fault acceptance | Chưa đạt: F12 và hai lỗi baseline Lavie |

Node cục bộ v22.14.0; không có Docker local. Chạy static tests tại từng nhánh,
typecheck và full Node/build ở #26; không lặp Python/Java cục bộ vì không thay
những phần đó. Runtime Gateway lấy từ GitHub runner/pinned image, không suy đoán
từ test JS mô phỏng. Không có migration/dependency/secret/frontend change.
Tự review không thay thế independent approval hay full ingestion/RAG E2E.

Raw evidence ignored: `.test-data/regex-timeout-{before,heads,ci}.json`,
`regex-timeout-node-26.log`, `regex-timeout-actor.log`, `regex-timeout-typecheck.log`,
`regex-static-*.log`, `regex-48021889850-*`, `regex-48021890693-*`,
`regex-ops-{27,28,29,30,36}.log`. Report/handoff giai đoạn review lưu cục bộ sau
push; không phát sinh source edit hoặc comment PR trong review.
