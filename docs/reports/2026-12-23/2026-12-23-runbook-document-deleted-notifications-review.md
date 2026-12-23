# Review độc lập: runbook về document.deleted

- Phạm vi: `origin/main` (40e37cc)...`fed3a03`, nhánh `docs/runbook-document-deleted-notifications`
- File đổi: `docs/runbooks/linh-index.md` và handoff `docs/handoffs/2026-12-23-runbook-document-deleted-notifications.md`
- Quyết định: **APPROVE** (không có lỗi Critical, High hoặc Medium; có 1 Concern Low và 2 gợi ý)

## Đối chiếu từng khẳng định

| Khẳng định | Kết quả | Bằng chứng |
| - | - | - |
| Notification đã hỗ trợ và tách cờ (#101) | Đúng | merge `8dabcb3`; README Notification mục "Document deletion alerts" |
| Notification nhận và ack `document.deleted` không phụ thuộc cờ hiển thị | Đúng khi worker chạy (xem R1) | `notification.service.ts` `drain`; contract `x-document-deleted-visibility` |
| `NOTIFICATION_DOCUMENT_DELETED_ENABLED` mặc định false | Đúng | `index.ts:15`, `compose.yaml:13`, `.env.example:7` |
| Bật `NOTIFICATION_EVENTS_ENABLED` cùng `DOCUMENT_COURSE_DELETION_ENABLED` | Đúng | `CourseDeletionCleanup` chỉ tồn tại khi cờ xóa bật, chỉ ghi `DELETED` khi cờ events bật; `courseId` luôn có; id `document:del-<sha256>` qua được regex ack |
| Cần nâng cấp Tenant, tạm dừng worker cũ rồi thay mọi reader/worker | Đúng, khớp README | README dòng 149-153; Joi của Tenant `notification.route.ts`; `eventRequest` cũ không nhận loại mới |
| Chỉ bật hiển thị khi FE đang triển khai hỗ trợ loại này | Đúng | README dòng 157-158 |
| Tắt cờ hiển thị không mất thông báo đã lưu | Đúng | README dòng 159-160; `repository.list` chỉ lọc, không xóa |
| Link `../../services/notification-service/README.md` | Resolve được | `ls` từ `docs/runbooks/` |
| Nhất quán với phần còn lại của runbook | Đúng | chỉ đoạn này nhắc tới Notification; khớp bước bật `DOCUMENT_COURSE_DELETION_ENABLED` phía trên |

## Findings

### R1 - Low - Concern
- Vị trí: `docs/runbooks/linh-index.md:162-164`
- Vấn đề: "Notification luôn nhận và xác nhận document.deleted". "Luôn" chỉ đúng theo nghĩa không phụ thuộc cờ hiển thị.
- Tác động: `NOTIFICATION_WORKER_ENABLED` mặc định false. Khi worker tắt, sự kiện nằm lại trong outbox của Document (không mất), người vận hành có thể tưởng đã được nhận.
- Bằng chứng: `services/notification-service/index.ts` (timer chỉ chạy khi `workerEnabled`), `compose.yaml:12`, README bước 4.
- Đề xuất: "Khi worker chạy (`NOTIFICATION_WORKER_ENABLED=true`), Notification nhận và xác nhận document.deleted bất kể cờ hiển thị".

### R2 - Low - Suggestion
- Vị trí: `docs/runbooks/linh-index.md:164-165`
- Vấn đề: `NOTIFICATION_EVENTS_ENABLED=true` còn phát `document.completed` và `document.failed`, không riêng sự kiện xóa. Sự kiện xảy ra trước khi bật không được backfill (README).
- Đề xuất: thêm một câu ngắn nói rõ hai điều này.

### R3 - Low - Suggestion
- Vị trí: `docs/runbooks/linh-index.md:162`
- Vấn đề: đoạn mới dính liền đoạn purge version/vector nên khi render thành một đoạn (dòng cũ cũng vậy).
- Đề xuất: thêm một dòng trống trước "Sự kiện".

## Ngoài phạm vi thay đổi
`services/notification-service/README.md:142` còn ghi FE hiện tại chỉ nhận ba loại cũ, trong khi `apps/web` trên nhánh này đã khai báo `document.deleted` (`notificationsApi.ts:16`, `NotificationsInboxPanel.tsx:31`). Runbook dùng cách nói "bản FE đang triển khai" nên vẫn đúng.

## Kiểm tra
- `git diff --no-renames --name-only origin/main...HEAD | bash .github/scripts/check-auth-scope.sh`: exit 0.
- `git diff --check origin/main...HEAD`: exit 0.
- Không chạy lại `node --test` (21/21 trong handoff là số tự báo), npm, Maven hay Docker. Không kiểm thử triển khai thật.

## Còn lại
Mục "Review" trong handoff vẫn ghi "(chờ reviewer độc lập)"; reviewer chỉ được ghi file báo cáo này nên tác giả cần cập nhật. Giá trị cờ ở môi trường triển khai do chủ triển khai chốt.
