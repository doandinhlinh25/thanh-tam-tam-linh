# Sửa F7 và chuyển F8/F9 đúng tác giả

## Phạm vi được duyệt

Người dùng yêu cầu sửa ba lỗi sau review, push vào nhánh tương ứng rồi review
lại; giữ nguyên frontend, chưa merge main. Chỉ sửa phần thuộc nhánh của người
dùng; nếu nhánh người khác thì chỉ ra lỗi để người dùng yêu cầu tác giả sửa.

Đã xác minh author PR qua GitHub API và commit/blame, không suy từ tên nhánh:

| Lỗi | Nguồn | Xử lý |
| --- | --- | --- |
| F7 Kong router enum sai | `176cd0e`, PR #26, `tamduyngn`, `feat/duy-tam-gateway-auth-integration-20261205` | Sửa cấu hình production/fixture và regression trên #26; đồng bộ xuống #27/#28/#29/#30/#36 của cùng tác giả |
| F8 hash contract CRLF | Hằng hash ở `bbf24a4`, PR #23, `Lavie306`, `integrate/system-final` | Không sửa test hoặc contract; chuyển tác giả qua báo cáo |
| F9 cancellation test Python3.11 | `44eae314`, PR #21, `Lavie306`, `feat/chat-service-complete` | Không sửa test/lifecycle; chuyển tác giả qua báo cáo |

PR #21/#23 đã merge trước vào main; hai lỗi baseline đó vẫn được kế thừa bởi
các nhánh duy-tam, không có nghĩa hai lỗi do nhánh duy-tam mới tạo ra.
Không thay bất cứ nhánh người khác hoặc sửa hai phần Chat trên các bản sao.

## Cook

- `infrastructure/gateway/compose.yaml` và `test/compose.yaml`: sửa
  `KONG_ROUTER_FLAVOR` từ `traditional_compat` sang `traditional_compatible`,
  đúng enum Kong runtime đã ghi trong CI artifact.
- `test/gateway-auth-config.test.js`: assert enum cho cả hai cấu hình để bắt
  regression. Không đổi routing/Auth/OPA logic, pinned images hoặc timeout.
- Không thêm dependency, secret, biến môi trường mới, không sửa frontend.
- Không tắt pipefail, bỏ test, đổi Python version hay skip lỗi F8/F9 để CI xanh.

## Chuyển Lavie306 xử lý

1. F8: `services/chat-service/tests/contract/test_retrieval_contract.py:12`.
   Git blob LF hash `9c6c5047e72a59dca52aa644bac7c51bcc646f2c4f3ca828855a20474350233b`,
   test pin bytes CRLF hash
   `9aadee5c8d6630f693f8951875a4d7bb8d9d3c56d43971f7b9d8bd4927cacaf8`.
   Đề nghị pin canonical LF, xử lý newline có chủ đích và giữ schema/refs checks.
2. F9: `services/chat-service/tests/unit/test_actor_delegation.py:268`,
   `:287`, `:296`. CI Python3.11.18 ghi `retrieval_calls=['called']` thay vì [].
   Đề nghị barrier/callback deterministic tại ranh giới issue → operation, test
   cả cancel trước và trong operation, xác minh revoke không duplicate.
   Chưa đủ bằng chứng gọi đây là bypass quyền ở runtime.

Không tự gửi tin nhắn/comment cho Lavie306. Báo cáo cuối sẽ chứa URL PR nguồn,
head đã push, kết quả CI và quyết định review.

## Publication và review sau push

Đã push #26 `d471521`, #27 `06dc5cd`, #28 `b9e5a71`, #29 `5e8e8b8`,
#30 `551c8d5`, #36 `f9b9f4b`; mọi PR vẫn open, base main, chưa merge.
Static Gateway 6/6 đạt; diff/scope/merge-tree checks cả sáu đạt, frontend và
ba file Chat của Lavie306 giữ nguyên so với main. Không force-push.

Review: F7 đã sửa; F8/F9 giữ nguyên để chuyển Lavie306. **REQUEST CHANGES**
cho merge readiness: runtime lộ thêm F10 regex paths `~^/` không hợp lệ (phần
Duy Tâm); Auth CI #36 còn C1 ca timeout403/503 chưa rõ nguyên nhân. Gateway
failure cả sáu, Operations failure cả năm; Auth success năm PR, failure #36.
Báo cáo chi tiết `docs/reports/2026-12-08/2026-12-08-gateway-router-owner-review.md`.
Giai đoạn review chỉ ghi docs cục bộ, không sửa thêm implementation.
