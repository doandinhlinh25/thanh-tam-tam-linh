# Handoff: API tệp gốc tài liệu môn học (mục 11)

- Task ID: `2026-12-23-document-course-content`
- Plan: `docs/plans/2026-12-23/document-course-content.md` (APPROVED). Chỉ BE.
- Baseline: `origin/main` @ `40e37cc`; nhánh `feat/document-course-content`

## Cook
- `DocumentOperationsController.content` (T1) + inject `IDocumentObjectStore`, giới hạn = max(`MAX_UPLOAD_BYTES`, `document.versions.max-bytes`).
- Test Mongo `courseDocumentContentReturnsVerifiedOriginalPdfToCourseReaders` (T2); sửa lời gọi constructor ở test có sẵn.
- Kong route `course-document-content` + test cấu hình (T3).
- Hợp đồng path `/content` (T4).
- Lệch: không có.

## Test — PASS
`docs/reports/2026-12-23/2026-12-23-document-course-content-test.md`

## Review (độc lập) — APPROVE WITH CONDITIONS
Báo cáo: `docs/reports/2026-12-23/2026-12-23-document-course-content-review.md`. Không có Critical/High. Xác nhận: quyền `document:read` giống chi tiết; cô lập tenant/course; không cần CSRF cho GET; header bảo mật và `filename*`; route Kong chính xác, không chồng route khác.

## Fix sau review
- F1 (Medium, merge order với #109/#110: constructor controller và các lời gọi trong `DocumentOperationsMongoTest` sẽ không compile khi gộp dù git không báo conflict): ghi trong PR; PR merge sau phải rebase, sửa mọi lời gọi constructor, chạy lại `test-compile` + test.
- F2/F3 (Low): chọn cách ghi vào hợp đồng — FE `fetch` kèm `X-Tenant-Id` rồi hiển thị blob URL; gọi khác origin thì lấy tên từ `fileName` của chi tiết. Không đổi CORS vì `DocumentOperationsCors.java` bị pin blob và bản triển khai chạy cùng origin sau proxy web.
- F4 (Low): endpoint từ chối `X-Actor-Delegation` (403 `ACCESS_DENIED`) trước khi gọi Tenant; actor ủy quyền reporting chỉ xem metadata như trước. Có test.
- F5 (Low): mô tả 400/403 trong hợp đồng mở rộng; ghi rõ lỗi trả JSON envelope.
- F6 (Low): thêm test object thiếu trong storage → 503. HEAD dựa vào hành vi chuẩn Spring (chưa có test riêng).
