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

## Review
(chờ reviewer độc lập)
