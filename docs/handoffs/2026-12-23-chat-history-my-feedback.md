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

## Review (độc lập) — APPROVE
Báo cáo: `docs/reports/2026-12-23/2026-12-23-chat-history-my-feedback-review.md`. Không có Critical/High/Medium. Xác nhận: `save` là đường ghi duy nhất và luôn đặt `ownerUserId == userId`; index `feedback_message_user {tenantId, messageId, userId}` phục vụ truy vấn; hợp đồng cộng thêm, tương thích ngược.

## Fix sau review (các điểm Low, tùy chọn nhưng đã làm)
- F1: `list_by_messages` bỏ qua dòng hỏng (thiếu `rating`/`messageId`) và đọc các trường khác bằng `.get`, để một dòng cũ không làm lỗi cả trang lịch sử. Có test + mutation check.
- F2: chuẩn hóa rating theo đúng quy tắc của `FeedbackRequest.validate_rating`/backfill (chuỗi số, từ chối boolean); `reason` không phải chuỗi → null.
- F3: bỏ `comment` khỏi projection.
- F4: test tích hợp thêm feedback của người khác trên cùng tin nhắn. Test HTTP riêng chưa thêm (serialization kiểm qua response model).
- F5 (merge order với #109/#110/#111 ở vùng pin): PR merge sau rebase, tính lại hash script và pin.
