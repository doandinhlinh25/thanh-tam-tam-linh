# Handoff: Sửa runbook về sự kiện document.deleted (mục 7)

- Task ID: `2026-12-23-runbook-document-deleted-notifications`
- Nguồn: mục 7 của `docs/handoffs/2026-12-22-be-fixes-needed-for-fe.md` ("sửa dòng `linh-index.md:162` cho khớp")
- Baseline: `origin/main` @ `40e37cc`; nhánh `docs/runbook-document-deleted-notifications`
- Plan: thay đổi nhỏ, đã xác định đầy đủ trong yêu cầu (cook skill: yêu cầu là plan). Chỉ tài liệu.

## Cook
`docs/runbooks/linh-index.md`: thay dòng "Giữ NOTIFICATION_EVENTS_ENABLED=false tới khi chủ Notification duyệt document.deleted" (lỗi thời sau #101) bằng hướng dẫn hiện hành, đối chiếu `services/notification-service/README.md:142-164`:
- Notification luôn nhận/ack `document.deleted`; hiển thị do `NOTIFICATION_DOCUMENT_DELETED_ENABLED` (mặc định false).
- Có thể bật `NOTIFICATION_EVENTS_ENABLED=true` cho Document cùng `DOCUMENT_COURSE_DELETION_ENABLED` sau khi nâng cấp Tenant và thay reader/worker Notification theo thứ tự README (tạm dừng worker cũ trước).
- Chỉ bật `NOTIFICATION_DOCUMENT_DELETED_ENABLED=true` khi bản FE đang triển khai hiển thị được loại này; tắt lại không mất dữ liệu.
Giá trị cờ thực tế cho môi trường triển khai vẫn do chủ triển khai chốt (ngoài Git).

## Test — PASS
| Lệnh | Kết quả |
| - | - |
| `git diff --cached --no-renames --name-only origin/main \| bash .github/scripts/check-auth-scope.sh` | OK (`docs/*` được phép) |
| `node --test test/ci-approved-d03-scope.test.js test/notifications-config.test.js` | 21/21 pass |
| Link `../../services/notification-service/README.md` từ `docs/runbooks/` | tồn tại |

## Review (độc lập) — APPROVE
Báo cáo: `docs/reports/2026-12-23/2026-12-23-runbook-document-deleted-notifications-review.md`. Không có Critical/High/Medium; mọi khẳng định khớp nguồn, link hợp lệ.

## Fix sau review
- R1: ghi rõ "khi worker chạy (`NOTIFICATION_WORKER_ENABLED=true`) … bất kể cờ hiển thị".
- R2: thêm câu cờ cũng phát `document.completed`/`document.failed` và không phát bù sự kiện trước khi bật (`NotificationOutbox.java:34-36`, README Notification "No backfill…").
- R3: thêm dòng trống để đoạn không dính vào đoạn purge khi render.
- Ghi nhận ngoài phạm vi: `services/notification-service/README.md:142` còn nói FE chỉ nhận 3 loại; không sửa trong PR này.
- Sau fix: scope check OK; `git diff --check` sạch.
