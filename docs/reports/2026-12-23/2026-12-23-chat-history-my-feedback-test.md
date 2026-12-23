# Test: `my_feedback` trong lịch sử hội thoại (mục 3)

- Plan: `docs/plans/2026-12-23/chat-history-my-feedback.md`
- Diff: nhánh `feat/chat-history-my-feedback` so với `origin/main` @ `40e37cc`
- Môi trường: container tạm `--rm` từ image `minhtam-main-live-chat-service` (Python 3.11.18, dependency runtime), mount source chỉ đọc; `pytest 8`, `pytest-asyncio`, `PyYAML` cài vào thư mục scratchpad; replica set Mongo 7.0.24 `rs0` tạm ở `127.0.0.1:27731` (`MONGODB_TEST_URI`); `ruff 0.17.1` (bản CI dùng); Node 22 (`node_modules` mượn qua symlink, đã gỡ)

## Lệnh đã chạy
| Lệnh | Kết quả |
| - | - |
| `pytest test_chat_service.py::test_conversation_history_returns_callers_own_feedback_only`, `test_mongodb_repository.py::test_feedback_list_by_messages_returns_only_owner_feedback`, `test_chat_service.py::test_conversation_service_unit_crud_and_isolation` | 3 passed (test tích hợp chạy trên Mongo thật, không skip) |
| Mutation: bỏ lọc `ownerUserId`/`userId` trong `list_by_messages` | **FAIL** như mong đợi |
| Mutation: trả thêm `comment` trong `my_feedback` | **FAIL** như mong đợi |
| `pytest -q tests` (nhánh, sau format) | 938 passed, 2 skipped, 16 errors |
| `pytest -q tests` (baseline `origin/main`) | 936 passed, 2 skipped, 16 errors |
| 16 errors | đều ở `tests/integration/test_tenant_chat_quota_http.py` setup: "requires Node 22 and root npm ci" — container không có Node; có sẵn ở baseline, không liên quan thay đổi. 2 skipped: cần `MONGODB_AUTH_TEST_URI` |
| `ruff check app tests scripts` / `ruff format --check app tests scripts` | sạch (4 file của nhánh đã được `ruff format`) |
| `node --test test/chat-contract.test.js test/gateway-chat-config.test.js test/ci-approved-d03-scope.test.js` | 24/24 pass |
| scope check `check-auth-scope.sh` | OK sau khi pin 3 file chat |

## Sau fix review
| Lệnh | Kết quả |
| - | - |
| 2 test mới (unit + integration) | 2 passed; integration thêm dòng feedback của người khác và dòng hỏng thiếu `rating` |
| Mutation: bỏ bước bỏ qua dòng hỏng | **FAIL** như mong đợi (trước đây một dòng hỏng làm trang lịch sử lỗi) |
| `pytest -q tests` | 938 passed, 2 skipped, 16 errors (giống baseline, lỗi môi trường Node) |
| `ruff check` / `ruff format --check` | sạch |
| Node `chat-contract`, `gateway-chat-config`, `ci-approved-d03-scope` | 24/24 |
| scope check | OK (pin `conversation_service.py` tính lại) |

## Acceptance criteria
| AC | Trạng thái | Bằng chứng |
| - | - | - |
| AC1 | pass | `a-neg`/`a-pos` có giá trị; `a-none`, `q-1` null |
| AC2 | pass | "private note" không có trong body đã serialize; rating `2` → `negative` |
| AC3 | pass | test tích hợp: tenant khác, người khác → `{}` |
| AC4 | pass | `list_by_messages.assert_awaited_once_with([...4 assistant ids], "t-fb", "user-fb")` |
| AC5 | pass | service không có feedback repo → mọi `my_feedback` null |
| AC6 | pass | full pytest = baseline + 2 test mới; Node 24/24 |

## Coverage gaps / giới hạn
- Không có test HTTP (FastAPI) riêng cho `GET /conversations/{id}` với `my_feedback`; serialization được kiểm qua `ConversationDetailEnvelope.model_validate(...).model_dump`.
- `test_tenant_chat_quota_http.py` không chạy được trong container này (cần Node); CI `chat-service` chạy nó.

## Overall: PASS (với giới hạn môi trường trên)
