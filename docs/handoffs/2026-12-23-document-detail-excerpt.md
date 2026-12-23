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

## Review (độc lập) — APPROVE WITH CONDITIONS
Báo cáo: `docs/reports/2026-12-23/2026-12-23-document-detail-excerpt-review.md`. Không có Critical/High. Reviewer xác minh thế hệ trang luôn khớp `activeGeneration` ở publication đầu, retry indexing, re-extraction, version mới/restore và xóa.

## Fix sau review
- F1 (Medium, thứ tự merge với #109 vì cùng vùng pin CI và cùng file Java): ghi trong PR; PR merge sau phải rebase, tính lại blob pin + hash script, chạy lại scope check và test.
- F2 (Low): thêm test route chi tiết qua controller (`courseDocumentDetailRouteReturnsCommittedExcerpt`, đã chứng minh fail khi controller đổi về `publicDocument`) và case nối nhiều trang vượt 4000 ký tự. Lo ngại "test Mongo bị skip trong CI" không đúng: `document-r1` chạy suite với replica set.
- F3 (Low): `cursorBatchSize(4)` để không tải trước cả 50 trang.
- F4 (Low, đọc không snapshot giữa row và trang): chấp nhận, như reviewer đề nghị — người gọi đã có quyền đọc course, cửa sổ rất nhỏ.
- Pin CI tính lại cho nội dung service mới; `mvn test` 244 run / 0 failure / 43 skipped; Node 31/31; scope check OK.
