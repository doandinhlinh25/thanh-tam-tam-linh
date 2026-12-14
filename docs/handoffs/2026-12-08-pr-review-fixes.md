# Cook — sửa các lỗi trong review PR duy-tam

## Phạm vi đã được duyệt

Người dùng yêu cầu sửa F1–F6 của báo cáo
`docs/reports/2026-12-08/2026-12-08-open-prs-review.md`, sau đó push lại đúng
các nhánh PR #26, #27, #28, #29, #30 và #36. Không merge vào main, không sửa
frontend hoặc nhánh người khác. Đây là phạm vi sửa lỗi cụ thể từ review, không
mở thêm tính năng. Nhánh chuẩn bị: `fix/duy-tam-pr-review-20261208`, nền `de34fd9`.

## Các việc đã triển khai

| Finding | Thay đổi | Kiểm chứng hồi quy |
| --- | --- | --- |
| F1 | defaults.run.shell=bash ở ba workflow; scope chỉ thêm đúng các file sửa lỗi | Kiểm tra cấu hình thực, false qua tee trả exit 1 với cờ Actions |
| F2 | Upload và retry cùng dùng IngestionJobIds.forVersion | Repository createIfAbsent/markQueued thật, unique index thật, FAILED rồi retry giữ một job, version và idempotency |
| F3 | Assistant lưu replyToMessageId của user message do server tạo; repository khôi phục liên kết; snapshot chỉ đọc đúng owner/tenant/conversation/user role | Hai turn hoàn tất chéo, cùng mili-giây, liên kết mất/sai owner/tenant/conversation/role |
| F4 | Pseudonym SHA-256 từ cặp tenant và toàn bộ owner ID | Hai ObjectId cùng giây khác nhãn, ổn định cùng owner, tách tenant, lọc đúng một học viên |
| F5 | Mount management router trước internal router tổng quát | Ba credential introspect thành công; Chat/Document vẫn không issue/revoke/lookup/provision; logout thu hồi cả ba |
| F6 | JDK HTTP transport, timeout 3s, không redirect; chỉ 401 SESSION_INVALID thành lỗi session | Loopback HTTP thật: session401, service401, unknown/malformed,403,404, redirect, timeout, scope sai |

## Dữ liệu cũ và giới hạn

- Snapshot v2 mới có turn association đã xác minh. Read list/detail/summary loại
  snapshot cũ thiếu version 2. Không tự backfill câu hỏi bằng thời gian, không tự
  chuyển consent. Người dùng chỉ có thể chia sẻ lại khi tồn tại liên kết đã biết;
  lịch sử thiếu liên kết vẫn cho gửi rating riêng tư và thu hồi chia sẻ.
- Pseudonym là nhãn băm ổn định, không phải anonymization hay khóa xác thực; không
  có secret hoặc email/tên thật mới. Không cần biến môi trường hay index mới.
- README và Chat OpenAPI mô tả chính sách legacy này; request/response frontend
  không thay đổi. Các file frontend giữ nguyên.
- Không bật worker gates, không triển khai parser/vector worker ngoài phạm vi;
  không chạy production migration/deployment. Docker E2E chỉ xác minh qua CI khi
  có runner thích hợp. Không tự nhận review độc lập.

## Kiểm tra tại nhánh chuẩn bị

- `npm test`: build và 90 Node/shared/platform/Auth/actor tests đạt.
- `npm run typecheck`: đạt.
- `npm run test:operations` với MongoMemoryReplSet fixture, JDK21 và Python venv:
  5/5; Python 474 passed, 2 skipped; Java 88 run, 87 passed, 1 skipped.
  Hai Python skip thuộc separate-principal fixture chưa cấu hình; Java skip Redis.
- Một lần Node test trong sandbox không khởi chạy được Git Bash (exit Windows
  3221225794); chạy lại qua quyền cho native toolchain đã đạt, không giấu lần lỗi.
- `git diff --check`: đạt. Evidence cục bộ ignored `.test-data/review-fixes-*.log`
  và `.test-data/operations-{python,java}-native.log`.

## Đồng bộ nhánh

F1 chung đưa vào #26 trước. Các sửa operations/Auth/Chat/Document đưa vào #27;
merge bổ sung từ nhánh duy-tam trước sang nhánh sau theo chuỗi #27 → #28 → #29 →
#30 → #36. Không force-push, không đưa feature phía sau vào PR phía trước, không
đụng main. Mỗi head cuối phải được xác minh và ghi kết quả publication riêng.

## Publication và Review sau push

Đã push đủ sáu nhánh: #26 `0704612`, #27 `09dc082`, #28 `bf68280`,
#29 `e82a6c6`, #30 `94d3f2e`, #36 `df7e706`. Tất cả PR vẫn open, chưa merge,
target main; không force-push. Khi xử lý conflict giữ feature của từng nhánh,
không lấy cả file từ nhánh sau. Head #27 được chạy lại npm/native riêng, đạt
4/4 Operations, Python465/2skip, Java64run/1skip. Implementation của head #36
giống prepared tree đã test; chỉ chỉnh test alias để dùng được trước student search.

Người dùng yêu cầu review lại sau push. Kết quả: F1–F6 đã khắc phục nhưng
**REQUEST CHANGES** do F7 Kong invalid router_flavor, F8 canonical contract hash
LF/CRLF, F9 cancellation test fail Python3.11. Auth CI success cả sáu, Gateway
failure cả sáu, Operations failure cả năm có workflow. Báo cáo chi tiết:
`docs/reports/2026-12-08/2026-12-08-open-prs-rereview.md`.
Lượt review chỉ ghi báo cáo/handoff cục bộ, không sửa implementation hoặc tự merge.
