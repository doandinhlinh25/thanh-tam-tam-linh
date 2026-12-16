# Review sau sửa Kong, push và phân định tác giả — 2026-12-08

## Kết luận

**REQUEST CHANGES** đối với trạng thái sẵn sàng merge của sáu PR.

Đã sửa F7 (Kong router flavor) và push vào đúng sáu nhánh do `tamduyngn` tạo.
F8/F9 là phần của `Lavie306`, đã được merge vào main từ trước, nên giữ nguyên
theo chỉ thị mới của người dùng và bàn giao lỗi thay vì tự sửa.

Review sau push xác nhận runtime đi qua kiểm tra router flavor nhưng lộ tiếp
F10: regex path không hợp lệ làm Kong không parse được declarative config.
Ngoài ra một check Auth ở #36 thất bại ca body timeout; ghi concern C1, chưa
khẳng định root cause hoặc lỗi cấp quyền. Không báo CI xanh hoặc merge-ready.

Đây là tự review cùng chat, không phải review độc lập của con người. Giai đoạn
review chỉ đọc source/CI và ghi report/handoff; không sửa implementation thêm.

## Yêu cầu và quyền sở hữu

Yêu cầu hiện tại: sửa ba lỗi vừa nêu, push vào nhánh tương ứng, review lại; giữ
nguyên frontend, chưa merge main. Nếu nhánh không do người dùng tạo, chỉ ra lỗi
để người dùng yêu cầu tác giả sửa.

Đã kiểm chứng GitHub PR author và git blame thay vì đoán từ tên nhánh:

| Lỗi cũ | Tác giả, nguồn | Kết quả |
| --- | --- | --- |
| F7 router_flavor | Nguyễn Duy Tâm / `tamduyngn`, `176cd0e`, [PR #26](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/26) | Đã sửa, thêm regression, push đủ sáu nhánh duy-tam |
| F8 CRLF contract hash | `Lavie306`, hằng hash ở `bbf24a4`, [PR #23](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/23), nhánh `integrate/system-final` | Không sửa; chuyển tác giả |
| F9 cancellation test | `Lavie306`, `44eae314`, [PR #21](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/21), nhánh `feat/chat-service-complete` | Không sửa; chuyển tác giả |

PR #21/#23 đã merge trước đợt này. Không sửa nhánh của họ, cũng không đưa bản
sửa hai test đó vào các nhánh duy-tam. Hai test và Chat delegation lifecycle
vẫn giống hệt main `7792d1eea5e583e4ff5d31eb41b9f1e72d8fca03` trên cả sáu head.
Không tự gửi tin nhắn hoặc comment tới người khác.

## Implementation và publication

- Hai Compose production/fixture: đổi `traditional_compat` → `traditional_compatible`.
- Hai assertion trong test Gateway kiểm tra enum ở cả hai file.
- Không thay frontend, Auth logic, service credentials, OPA rules, pinned images,
  timeout hoặc contract. Không tắt pipefail/skip test để ép CI xanh.
- Commit sửa gốc: `d4715211878a5d2d492cd92307a670d91d1114a4` trên #26; đồng bộ
  theo chuỗi #26 → #27 → #28 → #29 → #30 → #36 bằng merge commit bổ sung.
- Push `--atomic` fast-forward sáu ref riêng, không force hoặc rewrite history.
  PR vẫn open, merged=false, base main và author tamduyngn được API xác minh.
- Báo cáo review trước được lưu vào #36 bằng docs commit `e780fd6`; report hiện
  tại là tài liệu cục bộ phát sinh sau push.

| PR | Head đã push và được review | Gateway | Auth | Operations |
| --- | --- | --- | --- | --- |
| #26 | `d4715211878a5d2d492cd92307a670d91d1114a4` | failure | success | Không có workflow |
| #27 | `06dc5cd53acb72f30c37b9f01198f8caf7bb366a` | failure | success | failure |
| #28 | `b9e5a71f9c22543bddc03242826affa94a344d48` | failure | success | failure |
| #29 | `5e8e8b80763b8592484388144a4fa40126b29177` | failure | success | failure |
| #30 | `551c8d52af563a99e8b1e6157c49a6a847d74f99` | failure | success | failure |
| #36 | `f9b9f4bb3075086d50f5fc9c7607bc4dd16f788b` | failure | failure | failure |

## Finding mới — Confirmed defect

### F10 — High/P1: declarative regex path bị Kong từ chối

- **Vị trí:** `infrastructure/gateway/kong/kong.yml`, Auth routes `:92` và `:99`
  ở head #36; các route reporting/personal cùng mẫu tại `:15`, `:20`, `:25`,
  `:39`, `:53`, `:67`, `:72`, `:77`. Vị trí dòng khác trên nhánh tính năng trước.
- **Lỗi:** route paths dùng tiền tố `~^/…`. Kong image đang dùng yêu cầu path
  bắt đầu `/` cho fixed path hoặc `~/` cho regex path. Sau khi sửa enum, config
  parse dừng ở bước validation này.
- **Tác động:** Gateway không khởi động bằng cấu hình tương ứng; các phase HTTPS
  đăng ký/đăng nhập/đăng xuất/fault chưa chạy. F7 đã được sửa nhưng toàn cấu hình
  Gateway vẫn chưa đạt acceptance.
- **Bằng chứng:** [Gateway CI #26 trên head d471521](https://github.com/doandinhlinh25/thanh-tam-tam-linh/actions/runs/48019830104/job/147317890827),
  artifact `steps.log`: `kong config parse /etc/kong/kong.yml` trả lỗi ở hai route
  Auth, `paths: should start with: / (fixed path) or ~/ (regex path)`.
  `report.json`: FAIL, phases=[], cleanup PASS. Không còn lỗi router_flavor ở run
  này. Các check Gateway của cả sáu head mới đều failure.
- **Nguồn:** Auth routes thuộc `176cd0e` của Duy Tâm; reporting routes thuộc
  `7a1b382`, personal thuộc `de34fd9`, cũng Duy Tâm. Đây không phải lỗi chuyển
  Lavie306. Lỗi đã có trước, được lộ sau lớp validation router flavor đầu tiên.
- **Khuyến nghị:** sửa regex path theo cú pháp Kong nhận, xác minh giữ nguyên
  exact route/method/HTTPS boundaries và không nhận prefix/suffix ngoài ý định.
  Thêm schema-prefix regression, chạy config parse bằng pinned image rồi đầy đủ
  HTTPS/fault suite. Đồng bộ tại từng nhánh feature, không đưa route mới về #26.

## Concern mới — chưa kết luận root cause

### C1 — Medium/P2: CI Auth #36 trả 403 trong ca body timeout cần 503

- **Vị trí:** `test/actor-delegation.integration.ts:603`–`:606`, Tenant
  `services/tenant-service/services/actor-delegation.service.ts` (introspect).
- **Quan sát:** [Auth CI #36 trên head f9b9f4b](https://github.com/doandinhlinh25/thanh-tam-tam-linh/actions/runs/48019832709/job/147317895038)
  fail test `Tenant uses its Auth credential, derived audience, no cookie
  forwarding, and stable fail-closed dependency codes`, assertion `:606`:
  actual403, expected503. Fixture flush headers rồi delay body3500ms, client
  khai báo AbortSignal timeout3000ms; payload trước đó đang hết hạn.
- **Tác động đã biết:** check Auth chưa đạt, không đủ evidence error/timeout
  contract ổn định trên head này. Chưa có bằng chứng cho phép truy cập trái phép.
- **Phân loại:** confirmed CI failure nhưng nguyên nhân runtime timeout so với
  timer/test scheduling chưa chứng minh. Cùng source đạt check Auth ở năm head
  khác; không gọi đây là regression do thay enum hoặc chắc chắn bypass quyền.
- **Nguồn:** test timeout được thêm trong `b51c955` của Duy Tâm, không chuyển
  trách nhiệm cho Lavie306. Source test/client không đổi trong đợt F7.
- **Khuyến nghị:** tái hiện trên Node22 của runner, kiểm tra deadline bao trùm
  cả body và giới hạn nhận response muộn; dùng fixture đồng bộ rõ ràng, không
  chỉ rerun đến xanh hoặc chấp nhận403 thay503.

## Hai lỗi gửi Lavie306 xử lý

### F8 — Medium/P2, confirmed: hash contract phụ thuộc CRLF

`services/chat-service/tests/contract/test_retrieval_contract.py:12` pin
`9aadee5c8d6630f693f8951875a4d7bb8d9d3c56d43971f7b9d8bd4927cacaf8`
(CRLF); canonical Git LF hash là
`9c6c5047e72a59dca52aa644bac7c51bcc646f2c4f3ca828855a20474350233b`.
Không có thay đổi schema cần thiết để giải thích khác biệt này. Đề nghị tác giả
[PR #23](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/23) pin canonical
LF và xử lý/enforce newline có chủ đích, giữ schema/refs checks.

### F9 — Medium/P2, confirmed verification defect: cancellation test fail Python3.11

`services/chat-service/tests/unit/test_actor_delegation.py:268`, `:287`, `:296`:
CI Python3.11.18 ghi `retrieval_calls=['called']` trong khi test yêu cầu [].
Event issue-return và một lần sleep0 không tạo barrier xác định cho task cancel.
Đề nghị tác giả [PR #21](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/21)
dùng barrier/callback xác định để test cancel trước và trong operation, đảm bảo
revoke không duplicate. Không khẳng định production bypass từ riêng test này.

Hai lỗi vẫn cần tác giả sửa dù nằm trong main đã merge. Người dùng có thể chuyển
hai đoạn trên cùng [báo cáo CI lần trước](2026-12-08-open-prs-rereview.md), không
cần chia sẻ secret. Operations mới tiếp tục failure; không đổi Python version,
hash, skip hoặc nới assertion trong phạm vi nhánh duy-tam.

## Evidence, acceptance và giới hạn

| Yêu cầu | Trạng thái |
| --- | --- |
| Sửa đúng router enum ở cấu hình thật và fixture | Đạt; source/test và runtime vượt lỗi enum |
| Regression enum | 6/6 Gateway config tests đạt ở #26 và tree #36 cuối |
| Chỉ push nhánh do người dùng tạo | Đạt, sáu author/branch/head đã xác minh |
| Không thay phần Chat thuộc tác giả khác | Đạt, hai test và lifecycle giống main trên cả sáu head |
| Giữ nguyên frontend/main | Đạt; diff không có frontend, không push main/merge PR |
| CI và Gateway runtime merge-ready | Chưa đạt: F10, F8/F9, C1 |

`git diff --check` và sáu `merge-tree --write-tree` với main đều đạt, không thực
hiện merge vào main. Incremental delta bốn file fix/test/handoff; #36 thêm hai
file docs review có sẵn từ lượt trước. Không dependency/secret mới, không thay
service token hoặc cấu trúc dữ liệu. Local không có Docker; lấy config-parse
evidence thật từ GitHub runner. Không rerun toàn Node/Python chỉ để tăng count
vì thay đổi lần này là config + hai assertion; CI thực tế được theo dõi riêng.

Raw ignored evidence: `.test-data/gateway-router-heads.json`,
`gateway-router-ci.json`, `gateway-router-*-static.log`,
`router-ci-26-gateway-auth.log`, `router-ci-36-auth-features.log` và
`router-48019830104-{steps,sanitized}.log`, `report.json` tương ứng.

Không phê duyệt merge/production; không gửi comment GitHub hoặc thông báo cho tác
giả khác. Báo cáo/handoff review lưu cục bộ sau publication, source không đổi.
