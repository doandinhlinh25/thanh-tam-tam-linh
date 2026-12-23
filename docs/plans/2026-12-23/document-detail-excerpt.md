# Plan: Chi tiết tài liệu trả đoạn trích từ văn bản đã trích xuất

- Task ID: `2026-12-23-document-detail-excerpt`
- Status: `APPROVED (by Thanh, 2026-12-23: "tiếp mục 12 nhé"; chỉ làm BE)`
- Inputs: mục 12 của `docs/handoffs/2026-12-22-be-fixes-needed-for-fe.md` (worktree FE); scout `docs/reports/2026-12-23/2026-12-23-be-fixes-for-fe-scout.md` (worktree chính)
- Baseline: `origin/main` @ `40e37cc`

## 1. Objective and background
`GET /api/v1/courses/{courseId}/documents/{documentId}` luôn trả `excerptAvailable: false`, `extractedText: null` cho tài liệu đã xử lý xong, dù `extracted_pages` có đủ văn bản.

## 2. Scope and non-goals
- Trong phạm vi: chi tiết tài liệu (không phải `/processing`, list, dashboard) lấy đoạn trích từ `extracted_pages` của thế hệ đang hoạt động khi không có excerpt của worker; sửa mô tả hợp đồng; test.
- Ngoài phạm vi: API đọc văn bản theo trang; ghi excerpt vào `documents` lúc publish (cần backfill); FE.

## 3. Current-state findings
- Verified: `DocumentOperationsService.publicDocument` (`:66-72`) chỉ trả excerpt khi `artifactExcerpt` tồn tại và `currentAttemptId == activeGeneration`. `artifactExcerpt` chỉ được ghi bởi `IngestionLifecycleService.event` (`:211-212`) cho worker cũ.
- Verified: pipeline tự động hoàn tất ở `IndexPublication.publish` (`:166-176`), đặt `status: COMPLETED`, `activeGeneration: operation`, không ghi excerpt và không đặt `currentAttemptId`.
- Verified: `extracted_pages` lưu `tenantId`, `documentId`, `documentVersion`, `pageNumber`, `extractedText`, `extractionOperationId` (`ExtractedPagesRepository.java:79-87`); `CommittedChunkReader.load` (`:87-104`) dùng `extractionOperationId == operation` để xác định trang hợp lệ; index `extracted_page_identity` (tenantId, documentId, documentVersion, pageNumber).
- Verified: hợp đồng `ExtractedText` `maxLength: 4000` (`document-operations.v1.yaml:965-970`).

## 4. Proposed design
`DocumentOperationsService.detail(row)` = `publicDocument(row)`; nếu chưa có excerpt và tài liệu `COMPLETED`, chưa xóa, có `activeGeneration`, thì đọc tối đa 50 trang đầu của `extracted_pages` khớp tenant, document, `documentVersion` và `extractionOperationId == activeGeneration`, theo `pageNumber`, bỏ trang trống, nối bằng dòng trống, cắt 4000 ký tự (không cắt đôi cặp surrogate). Controller dùng `detail` cho chi tiết. Excerpt của worker vẫn được ưu tiên.

## 5. Files and components affected
| Path | Change | Task |
| --- | --- | --- |
| `services/document-service/.../services/business/DocumentOperationsService.java` | `detail`, `committedExcerpt` | T1 |
| `services/document-service/.../controller/DocumentOperationsController.java` | chi tiết dùng `detail` | T1 |
| `services/document-service/.../services/business/DocumentOperationsMongoTest.java` | test | T2 |
| `contracts/openapi/document-operations.v1.yaml` | mô tả `extractedText` | T3 |
| `.github/scripts/check-auth-scope.sh`, `.github/workflows/auth-features.yml` | pin blob service (file có `linh_blob`) | T4 |

## 6. Ordered implementation tasks
| ID | Task | Verify with | Expected |
| --- | --- | --- | --- |
| T1 | Thêm `detail` + `committedExcerpt` | `mvn -o -q -f services/document-service/pom.xml compile` | OK |
| T2 | Test Mongo thật | `mvn ... test -Dtest=DocumentOperationsMongoTest#detailReadsExcerptFromActiveGenerationExtractedPages` | pass; fail khi tắt fallback |
| T3 | Mô tả hợp đồng | `node --test test/operations-config.test.js` | pass |
| T4 | Pin CI | `git diff --name-only origin/main...HEAD \| bash .github/scripts/check-auth-scope.sh`; `node --test test/ci-approved-d03-scope.test.js` | OK |
| T5 | Toàn bộ suite | `mvn -f services/document-service/pom.xml test` | không hồi quy |

## 7. Dependencies and prerequisites
Maven deps đã có trong `~/.m2`; replica set Mongo tạm cục bộ.

## 8. Testing and verification strategy
| AC | Check | Level |
| --- | --- | --- |
| AC1 | test: excerpt = trang 1 + trang 3 (bỏ trang trống), `excerptAvailable: true` | integration |
| AC2 | test: bỏ qua trang của version khác và operation khác; tenant khác → null | integration |
| AC3 | test: ≤4000 ký tự, không cắt đôi surrogate | integration |
| AC4 | test: PROCESSING/FAILED/đã xóa/generation khác → null, `excerptAvailable: false` | integration |
| AC5 | test: excerpt của worker vẫn được ưu tiên; `publicDocument` (list/summary) không đọc trang | integration |
| AC6 | toàn bộ `mvn test`, Node contract tests | regression |

## 9. Risks and mitigations
- Lộ văn bản: chỉ ở endpoint chi tiết vốn đã yêu cầu quyền đọc course và vốn khai báo `extractedText`; giới hạn 4000 ký tự như cũ.
- Hiệu năng: thêm 1 truy vấn theo index cho chi tiết, tối đa 50 trang, chỉ lấy field `extractedText`.
- Xung đột merge với #109 ở `check-auth-scope.sh`/`auth-features.yml` (cùng vùng pin) — PR merge sau cần rebase và tính lại blob/hash.

## 10. Acceptance criteria
- [ ] AC1–AC6 như bảng trên.

## 11. Rollback or recovery
Revert commit; không có migration hay ghi dữ liệu.

## 12. Completion checklist
- [ ] Tasks done
- [ ] `$test` report
- [ ] `$review` decision (độc lập)
- [ ] Contract updated
- [ ] Handoff updated
