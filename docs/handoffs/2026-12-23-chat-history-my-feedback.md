# Handoff: `my_feedback` trong lịch sử hội thoại (mục 3)

- Task ID: `2026-12-23-chat-history-my-feedback`
- Plan: `docs/plans/2026-12-23/chat-history-my-feedback.md` (APPROVED). Chỉ BE.
- Baseline: `origin/main` @ `40e37cc`; nhánh `feat/chat-history-my-feedback`

## Cook
- Repository `list_by_messages` (interface + Mongo), service gắn `my_feedback`, schema `MyFeedbackSchema`, hợp đồng `ChatMessage.my_feedback` + `MyFeedback`.
- Test unit + integration; test cũ đặt `list_by_messages.return_value = {}`.
- Pin CI 3 file chat (`feedback_repository.py` interface, `response.py`, `conversation_service.py`) + hash script.
- Lệch: không có.

## Test — PASS
`docs/reports/2026-12-23/2026-12-23-chat-history-my-feedback-test.md`

## Review
(chờ reviewer độc lập)
