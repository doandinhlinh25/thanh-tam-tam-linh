# D10 — HANDOFF cho Tâm

## Điều kiện bắt đầu

Chỉ sau `APPROVED: D09`, TEST và REVIEW pass trên cùng implementation SHA. Không thay đổi code trong handoff.

## Chuẩn bị gói bàn giao

Tổng hợp và xác minh:

- Repo/branch `Linh`, implementation commit SHA và tình trạng push (chỉ báo sự thật; không tự push).
- OpenAPI path/version và request/response JSON khớp code.
- Model/version/dimension/normalization/metric; vector DB/schema/index config.
- ACL pre-filter và nguồn authorization hiện hành; quy tắc READY/published/deleted/version.
- Score direction/unit, sort/rank/tie, Candidate-K.
- Error codes, deadline/timeout/cancellation.
- Provider contract tests, integration test results và PDF fixture an toàn (vị trí, cách chạy).
- Các giới hạn, config/env cần đặt (không đưa giá trị secret), migration/re-index/rollback và dependency phía Tâm.

## Handoff gate

Viết thông điệp bàn giao ngắn bằng tiếng Việt, có checklist PASS/PARTIAL/BLOCKED và liên kết/đường dẫn artefact. Không đánh dấu yêu cầu Tâm hoàn thành nếu thiếu bằng chứng. Ghi người nhận xác nhận contract/integration và câu hỏi mở. Cập nhật tracker `D10: HANDOFF COMPLETE` chỉ sau khi package đầy đủ, nếu còn phụ thuộc người nhận thì ghi `HANDOFF: WAITING FOR ACK`. Trả lại trạng thái cuối và SHA; không tự mở việc mới.

