# Review lại sau sửa lỗi và push — 2026-12-08

## Quyết định

**REQUEST CHANGES** cho sáu PR #26, #27, #28, #29, #30, #36.

F1–F6 trong báo cáo trước đã được sửa và có hồi quy tương ứng. Tuy nhiên sau khi
F1 được sửa, CI thực sự báo đỏ thay vì che exit code: còn một lỗi cấu hình Gateway
High/P1 và hai lỗi kiểm thử/khả năng chạy CI Medium/P2 được xác nhận bên dưới.
Không coi local Windows pass là bằng chứng Linux CI đạt. Không merge/deploy.

Đây vẫn là tự review trong cùng chat, không phải phê duyệt độc lập của con người.
Lượt review này chỉ đọc implementation và ghi báo cáo/handoff; không sửa source,
không gửi review/comment GitHub. Báo cáo này được lưu cục bộ sau push.

## Publication và scope

Đã xác minh GitHub trả đúng head, author `tamduyngn`, base `main`, state open,
merged=false cho cả sáu PR. Push bổ sung bình thường, không force hoặc rewrite
history. Các merge commit chỉ đồng bộ nhánh duy-tam trước sang nhánh sau; không
merge vào main hoặc sửa nhánh của người khác.

| PR | Head đã push/review | Auth CI | Gateway CI | Operations CI |
| --- | --- | --- | --- | --- |
| [#26](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/26) | `07046128e4f1aef5cd6c63f239a98311adf9fd4b` | success | failure | Không có workflow này |
| [#27](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/27) | `09dc082e25fea3a1da91f41811f5805649bc6194` | success | failure | failure |
| [#28](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/28) | `bf682809c18e6a0957808fc169f0bda5df8b83f2` | success | failure | failure |
| [#29](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/29) | `e82a6c6b624c9626ca363c7db96a9ed25081f6a7` | success | failure | failure |
| [#30](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/30) | `94d3f2e23b85782b7b8ec655636eecbd008c1f65` | success | failure | failure |
| [#36](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/36) | `df7e706d53459e76c5f808e1245bb93509479ae4` | success | failure | failure |

Main dùng đối chiếu: `7792d1eea5e583e4ff5d31eb41b9f1e72d8fca03`.
Mỗi head cũ là ancestor của head mới tương ứng. Incremental diff #26 có 3 file
CI/test; #27–#36 cùng tập 24 file fix/test/docs. Không file frontend, `.env`
thật hoặc file bị xóa; không kéo thêm feature nhánh sau vào nhánh trước.
`git diff --check`, kiểm tra allowlist workflow, và `git merge-tree --write-tree`
với main đều đạt cho cả sáu; merge-tree không checkout/merge main.

## Confirmed defects còn lại

### F7 — High/P1: Gateway không parse được cấu hình router

- **Vị trí:** `infrastructure/gateway/compose.yaml:13` và
  `infrastructure/gateway/test/compose.yaml:80`.
- **Lỗi:** `KONG_ROUTER_FLAVOR=traditional_compat` không phải giá trị Kong image
  đang dùng chấp nhận. Cấu hình thật và fixture cùng sai.
- **Tác động:** Kong dừng tại config parse, HTTPS/login/logout/fault phases chưa
  chạy. Các check Gateway đều đỏ; rollout cấu hình tương ứng bị chặn.
- **Bằng chứng:** artifact `steps.log` của cả [Gateway #26](https://github.com/doandinhlinh25/thanh-tam-tam-linh/actions/runs/48017625302/job/147310491848)
  và [Gateway #36](https://github.com/doandinhlinh25/thanh-tam-tam-linh/actions/runs/48017974647/job/147311626615)
  ghi khi chạy `kong config parse`: `router_flavor has an invalid value` với
  giá trị `traditional_compat`; enum được runtime liệt kê gồm `traditional`,
  `traditional_compatible`, `expressions`. Report fixture FAIL, phases=[],
  cleanup PASS. Không khẳng định login runtime đã được kiểm thử thành công.
- **Khuyến nghị:** sửa đồng thời hai cấu hình về `traditional_compatible`, thêm
  regression cho đúng enum, chạy lại config parse và toàn HTTPS/fault suite với
  chính pinned image. Không bỏ test hoặc tắt pipefail để CI xanh.
- **Phạm vi:** #26 và toàn bộ PR kế thừa; lỗi đã tồn tại trước đợt sửa F1–F6,
  được lộ ra khi CI không còn che failure.

### F8 — Medium/P2: test contract pin hash CRLF thay vì canonical Git blob

- **Vị trí:** `services/chat-service/tests/contract/test_retrieval_contract.py:12`.
- **Lỗi:** hash cố định là bytes CRLF của Windows checkout. Git blob canonical
  của cùng file dùng LF nên Linux checkout luôn cho hash khác.
- **Tác động:** Operations CI fail dù chưa có thay đổi schema Retrieval; test
  portability làm chặn kiểm tra Java/native tiếp theo của job.
- **Bằng chứng:** đọc trực tiếp `git show HEAD:contracts/openapi/retrieval.v1.yaml`:
  SHA-256 LF `9c6c5047e72a59dca52aa644bac7c51bcc646f2c4f3ca828855a20474350233b`.
  Chỉ chuyển LF → CRLF: hash thành
  `9aadee5c8d6630f693f8951875a4d7bb8d9d3c56d43971f7b9d8bd4927cacaf8`,
  đúng hằng test và local checkout (508 CRLF). Cả năm artifact Operations ghi
  cùng mismatch. File test và contract không bị sửa trong đợt này.
- **Khuyến nghị:** quy định canonical newline LF, pin đúng Git blob và thêm
  kiểm chứng LF/CRLF có chủ đích hoặc enforce `.gitattributes`. Giữ kiểm tra
  schema/refs hiện có; không bỏ pin hoặc thay hash mà không đối chiếu canonical.
- **Phạm vi:** baseline đã có trên main, inherited bởi #27–#36; không quy lỗi này
  cho thay đổi feedback/authorization mới.

### F9 — Medium/P2: test cancellation phụ thuộc lịch event loop, fail Python 3.11

- **Vị trí:** `services/chat-service/tests/unit/test_actor_delegation.py:268`,
  đặc biệt `:287` và assertion `:296`.
- **Lỗi đã xác nhận:** test giả định task chờ event qua `asyncio.wait_for()` sẽ
  yêu cầu cancel trước khi operation bắt đầu sau một lần `sleep(0)`. Event báo
  issue-return không phải barrier giữa cancellation và Retrieval. CI Python
  3.11.18 thực tế ghi `retrieval_calls=['called']`, trái assertion [].
- **Tác động:** Operations CI đỏ, chưa có bằng chứng cancellation regression
  portable trên môi trường được khai báo hỗ trợ.
- **Bằng chứng:** cả năm artifact Operations đều fail cùng test; local Python
  3.13.7 qua test. Source test và lifecycle giống main, không thay bởi đợt fix.
  Đây là confirmed test/verification defect; chưa đủ bằng chứng khẳng định
  Retrieval chạy sau khi runtime đã nhận cancellation hoặc có bypass quyền.
- **Khuyến nghị:** dùng barrier hoặc callback cancel được sắp xếp xác định tại
  ranh giới issue → operation; tách ca cancel trước operation và cancel khi
  operation đang chạy, đều phải xác minh revoke hoàn tất và không duplicate.
  Chạy trên Python 3.11 và phiên bản local. Không thêm sleep ngẫu nhiên, retry
  test đến xanh, skip test hoặc đổi kỳ vọng để che sai lifecycle.
- **Phạm vi:** baseline main, inherited bởi #27–#36.

Ví dụ [Operations #36](https://github.com/doandinhlinh25/thanh-tam-tam-linh/actions/runs/48017974864/job/147311652603)
fail đúng F8/F9: 2 failed, 472 passed, 2 skipped. Artifact #27: 2 failed,
463 passed, 2 skipped; #28/#29: 2 failed, 464 passed, 2 skipped; #30: 2 failed,
472 passed, 2 skipped. Không đánh đồng failed hoặc skipped với passed.

## Xác minh đóng F1–F6

| Lỗi trước | Kết quả và giới hạn |
| --- | --- |
| F1 che exit code | Đã sửa cả ba workflow, explicit bash/pipefail; fault test false qua tee trả 1. Log CI mới xác nhận `--noprofile --norc -e -o pipefail`. Gateway và Python fail được phản ánh bằng check failure |
| F2 job ID retry sai | Canonical helper dùng chung upload/retry, version không đổi; test repository markQueued + unique index + FAILED + retry đạt, vẫn một job và replay idempotent |
| F3 ghép sai Q/A | Server lưu replyToMessageId, Mongo round-trip và snapshot query kiểm tra owner/tenant/conversation/user role; interleaved/equal-millisecond/legacy/out-of-scope tests đạt. Snapshot v1 bị loại khỏi list/detail/summary, không tự backfill |
| F4 pseudonym trùng timestamp | Hash toàn bộ cặp tenant/owner, không lấy ObjectId prefix; test hai ObjectId cùng giây, ổn định và tách tenant đạt; không thêm PII thật |
| F5 reporting credential bị router chặn | Mount management trước broad internal; fixture thật kiểm tra ba key introspect, giới hạn issue/revoke/lookup/provision và logout revocation đạt |
| F6 session401 thành503 | JDK client bảo toàn body/status, không redirect, timeout3s; sáu transport tests kiểm tra session/service/permission/malformed/scope/redirect/timeout đạt |

Không thấy regression ownership mới trong bản sửa. Việc SHA-256 pseudonym không
có secret được mô tả rõ là pseudonymization, không anonymization/credential.
Snapshot v1 mất khả năng hiển thị quản lý sau rollout là chính sách fail-closed
đã ghi README/OpenAPI; private rating và withdrawal vẫn giữ.

## Test evidence và giới hạn

- Trên prepared tree tương đương implementation head #36 cuối: `npm test`
  90 passed, build đạt; typecheck đạt. Native Operations 5/5; Python 474 passed,
  2 skipped; Java 88 run, 87 passed, 1 Redis skip. Test-only khác hai dòng ở head
  cuối nhằm chạy được trên #27 chưa có student search; implementation giống hệt.
- Trên head nền #27 `09dc082`: npm test/build đạt; native Operations 4/4,
  Python 465 passed, 2 skipped; Java 64 run, 63 passed, 1 Redis skip.
- Trên head #26: static gateway tests 6/6; Auth CI mới success.
- Auth CI success trên mọi head cuối, có build/typecheck/Node và Java tests;
  không coi Java Mongo tests không được cấp URI ở workflow này là native pass.
- CI Linux Operations thực tế FAIL F8/F9 dù Windows local pass. Java stage trong
  nested native job chưa tới sau Python failure. Gateway chưa qua config parse.
- Không có Docker cục bộ; chỉ dùng evidence GitHub runner cho lỗi Kong. Không
  chứng minh full course/private parser/vector worker E2E, không bật feature gate.
- Giữ concerns về load authorization nhiều course và yêu cầu review độc lập từ
  báo cáo trước; không gọi chúng là confirmed defects mới.

Raw evidence ignored: `.test-data/review-fixes-remote-after.json`,
`review-fixes-branch-validation.json`, `review-fixes-ci-*.log`,
`review-fixes-artifact-*-{steps,python}.log` và local test logs.

## Bước tiếp theo

Sửa F7 ở nhánh Gateway trước, F8/F9 trên baseline phù hợp, đồng bộ xuống các nhánh
duy-tam như đợt vừa rồi; chạy CI trên head mới và review lại. Không merge hoặc
rollout chỉ vì sáu lỗi cũ đã được đóng. Lượt review này không tự sửa thêm source.
