# Handoff: Chi tiết tài liệu trả đoạn trích (mục 12)

- Task ID: `2026-12-23-document-detail-excerpt`
- Plan: `docs/plans/2026-12-23/document-detail-excerpt.md` (APPROVED). Chỉ làm BE theo yêu cầu.
- Baseline: `origin/main` @ `40e37cc`; nhánh `fix/document-detail-excerpt`

## Cook
- `DocumentOperationsService.detail(row)` + `committedExcerpt(row)` (T1): fallback đọc `extracted_pages` của `activeGeneration` khi không có excerpt của worker.
- `DocumentOperationsController.read`: chi tiết dùng `operations.detail(row)`; `/processing`, list, dashboard không đổi.
- `DocumentOperationsMongoTest.detailReadsExcerptFromActiveGenerationExtractedPages` (T2); cleanup thêm `extracted_pages`.
- `document-operations.v1.yaml`: mô tả `extractedText` (T3). Không đổi schema.
- Pin CI cho `DocumentOperationsService.java` + hash script (T4).
- Lệch: không có.

## Test — PASS
Xem `docs/reports/2026-12-23/2026-12-23-document-detail-excerpt-test.md`.

## Review
(chờ reviewer độc lập)
