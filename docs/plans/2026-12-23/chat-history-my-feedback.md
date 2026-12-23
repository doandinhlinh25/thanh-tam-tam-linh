# Plan: Lịch sử hội thoại trả đánh giá của chính người dùng (`my_feedback`)

- Task ID: `2026-12-23-chat-history-my-feedback`
- Status: `APPROVED (by Thanh, 2026-12-23: "cứ tiếp tục từng phần một nhé nhớ phải test và review"; chỉ làm BE)`
- Inputs: mục 3 của `docs/handoffs/2026-12-22-be-fixes-needed-for-fe.md` (worktree FE); scout `docs/reports/2026-12-23/2026-12-23-be-fixes-for-fe-scout.md` (worktree chính)
- Baseline: `origin/main` @ `40e37cc`

## 1. Objective and background
`GET /conversations/{id}` không trả đánh giá 👍/👎 của người dùng, nên tải lại trang là mất trạng thái. Đề xuất của FE: `my_feedback: { rating, reason } | null` cho tin nhắn trợ lý, chỉ của chính người gọi.

## 2. Scope and non-goals
- Trong phạm vi: repository lấy feedback theo trang tin nhắn; `get_conversation` gắn `my_feedback`; schema phản hồi; hợp đồng `chat.yaml`; test.
- Ngoài phạm vi: trả `comment`, `share_for_review`; danh sách hội thoại; FE.

## 3. Current-state findings
- Verified: `ConversationService.get_conversation` (`conversation_service.py:91-190`) định dạng tin nhắn không có feedback; `feedback_repo` đã được inject (`:37`).
- Verified: feedback lưu `messageId`, `userId`, `ownerUserId`, `tenantId`, `rating`, `reason`, `comment` (`feedback_repository.py:27-37,77-78`); request chuẩn hóa `rating` về `positive|negative`, số ≥3 là positive (`schemas/feedback/request.py`).
- Verified: hợp đồng `ChatMessage` không có trường đánh giá (`contracts/openapi/chat.yaml:1016-1037`).

## 4. Proposed design
- `IFeedbackRepository.list_by_messages(message_ids, tenant_id, owner_user_id) -> dict[message_id, Feedback]`; Mongo: một truy vấn `$in` lọc `tenantId`, `ownerUserId == userId == owner_user_id`, projection không gồm trường thừa.
- `get_conversation`: lấy id tin nhắn trợ lý của trang hiện tại, gọi repository một lần, gắn `my_feedback = {rating, reason}` (rating chuẩn hóa; giá trị lạ → null), user message luôn `null`.
- `ChatMessageResponse.my_feedback: MyFeedbackSchema | None`; hợp đồng thêm `my_feedback` (nullable) + schema `MyFeedback`.

## 5. Files and components affected
| Path | Change |
| --- | --- |
| `services/chat-service/app/domain/repositories/feedback_repository.py` | method trừu tượng |
| `services/chat-service/app/repositories/mongodb/feedback_repository.py` | `list_by_messages` |
| `services/chat-service/app/services/conversation_service.py` | gắn `my_feedback` |
| `services/chat-service/app/schemas/conversation/response.py` | schema |
| `contracts/openapi/chat.yaml` | hợp đồng |
| `services/chat-service/tests/unit/test_chat_service.py`, `tests/integration/test_mongodb_repository.py` | test |
| `.github/scripts/check-auth-scope.sh`, `.github/workflows/auth-features.yml` | pin 3 file chat bị pin |

## 6. Ordered implementation tasks
| ID | Task | Verify with | Expected |
| --- | --- | --- | --- |
| T1 | Repository | test tích hợp Mongo thật | pass |
| T2 | Service + schema | unit test | pass |
| T3 | Hợp đồng | `node --test test/chat-contract.test.js` | pass |
| T4 | Lint/format | `ruff check` / `ruff format --check` (0.17.1, như CI) | sạch |
| T5 | Pin CI | scope check; `node --test test/ci-approved-d03-scope.test.js` | OK |
| T6 | Hồi quy | `pytest -q` toàn bộ, so baseline | không thêm lỗi |

## 7. Dependencies and prerequisites
Chạy test trong container tạm từ image `chat-service` có sẵn, pytest/pytest-asyncio/PyYAML/ruff cài vào scratchpad (người dùng đã đồng ý tải).

## 8. Testing and verification strategy
| AC | Check | Level |
| --- | --- | --- |
| AC1 | assistant đã đánh giá → `{rating, reason}`; chưa đánh giá/user → null | unit |
| AC2 | không lộ `comment`; rating số cũ chuẩn hóa | unit |
| AC3 | repository chỉ trả feedback của chính chủ, đúng tenant | integration (Mongo) |
| AC4 | một truy vấn cho cả trang, chỉ id tin nhắn trợ lý | unit (assert_awaited_once_with) |
| AC5 | không có feedback repo vẫn render | unit |
| AC6 | không hồi quy | full pytest + Node contract tests |

## 9. Risks and mitigations
- Thêm 1 truy vấn cho mỗi lần đọc lịch sử, theo `$in` tối đa 100 id; có index `messageId`? (xem review).
- Thay đổi hợp đồng là cộng thêm trường nullable; client cũ bỏ qua được.

## 10. Acceptance criteria
- [ ] AC1–AC6.

## 11. Rollback or recovery
Revert commit; không migration.

## 12. Completion checklist
- [ ] Tasks done
- [ ] `$test` report
- [ ] `$review` (độc lập)
- [ ] Contract updated
- [ ] Handoff updated
