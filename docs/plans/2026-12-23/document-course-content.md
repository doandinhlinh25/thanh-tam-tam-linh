# Plan: API xem/tải tệp gốc của tài liệu môn học

- Task ID: `2026-12-23-document-course-content`
- Status: `APPROVED (by Thanh, 2026-12-23: "cứ tiếp tục từng phần một nhé nhớ phải test và review"; chỉ làm BE)`
- Inputs: mục 11 của `docs/handoffs/2026-12-22-be-fixes-needed-for-fe.md` (worktree FE); scout `docs/reports/2026-12-23/2026-12-23-be-fixes-for-fe-scout.md` (worktree chính)
- Baseline: `origin/main` @ `40e37cc`

## 1. Objective and background
Tài liệu cá nhân có `GET /api/v1/personal-documents/{id}/content`; tài liệu môn học không có đường tương ứng, nên giảng viên/sinh viên không xem lại được tệp đã tải lên.

## 2. Scope and non-goals
- Trong phạm vi: `GET /api/v1/courses/{courseId}/documents/{documentId}/content` (PDF inline), route Kong, hợp đồng, test.
- Ngoài phạm vi: tải phiên bản cũ (`/versions/{n}/content`), presigned URL, Range/streaming, FE.

## 3. Current-state findings
- Verified: `PersonalDocumentController.content` (`:71-79`) trả bytes với `no-store`, `nosniff`, CSP `sandbox`, inline cho PDF; kiểm checksum (`PersonalDocumentService.content:205-211`).
- Verified: chi tiết tài liệu môn học (`DocumentOperationsController.read`) dùng `ReportingAuthorizationGateway.authorize(request, tenant, courseId, false)`, `operations.document(...)` (lọc `deletedAt: null`) và `unchanged(...)` kiểm `scopeFingerprint` lần hai.
- Verified: `documents` lưu `storageKey`, `byteSize`, `checksumSha256`, `fileName`, `documentVersion` (upload `UploadServiceImpl:75-90`; version mới đổi cả `storageKey`/`checksumSha256` trong một update, `DocumentVersionService:206-218`). Chỉ nhận PDF.
- Verified: `IDocumentObjectStore.get(key, expectedBytes, maxBytes)` (S3 impl kiểm kích thước, lỗi → 503 `DOCUMENT_STORAGE_UNAVAILABLE`), một bean duy nhất.
- Verified: CORS `/api/v1/courses/*/documents/**` đã cho GET/HEAD (`DocumentOperationsCors`). Kong `document-read-operations` không khớp `/content`.

## 4. Proposed design
Endpoint trong `DocumentOperationsController` (để không đụng `DocumentOperationsService.java` đang bị pin blob trong CI và đang được #109/#110 sửa): authorize → đọc row → kiểm tra có nguồn và kích thước ≤ max(`MAX_UPLOAD_BYTES`, `document.versions.max-bytes`) → đọc object với kích thước chính xác → so SHA-256 → đọc lại row (404 nếu đã xóa, 409 `VERSION_CONFLICT` nếu `storageKey`/`documentVersion` đổi) → `unchanged` → PDF inline với header bảo mật. Không nhận query string.

## 5. Files and components affected
| Path | Change | Task |
| --- | --- | --- |
| `services/document-service/.../controller/DocumentOperationsController.java` | endpoint `content` | T1 |
| `services/document-service/.../services/business/DocumentOperationsMongoTest.java` | test | T2 |
| `infrastructure/gateway/kong/kong.yml` | route `course-document-content` | T3 |
| `test/operations-config.test.js` | test route | T3 |
| `contracts/openapi/document-operations.v1.yaml` | path `/content` | T4 |
Tất cả nằm trong danh sách path đã duyệt của `check-auth-scope.sh`; không cần pin.

## 6. Ordered implementation tasks
| ID | Task | Verify with | Expected |
| --- | --- | --- | --- |
| T1 | Endpoint | `mvn -o -q -f services/document-service/pom.xml compile` | OK |
| T2 | Test Mongo thật + mutation check | `mvn ... test -Dtest=DocumentOperationsMongoTest` | pass; fail khi bỏ recheck/checksum |
| T3 | Kong + test | `node --test test/operations-config.test.js` | pass |
| T4 | Hợp đồng | parse YAML; Node contract tests | pass |
| T5 | Hồi quy | `mvn ... test`; Node tests có đọc `kong.yml`; scope check | pass |

## 7. Dependencies and prerequisites
Không có dependency mới.

## 8. Testing and verification strategy
| AC | Check | Level |
| --- | --- | --- |
| AC1 | 200, bytes đúng, PDF, inline + tên tệp UTF-8, no-store, nosniff, CSP sandbox, authorize 2 lần | integration |
| AC2 | id không tồn tại / course khác / tenant khác → 404 | integration |
| AC3 | checksum lệch → 503 | integration |
| AC4 | xóa trong lúc đọc → 404; version đổi trong lúc đọc → 409 | integration |
| AC5 | scope đổi → 403; query string → 400; thiếu checksum / vượt giới hạn → 404 `DOCUMENT_SOURCE_MISSING` | integration |
| AC6 | Kong: chỉ GET/HEAD/OPTIONS, HTTPS, đúng một route khớp; biến thể sai không khớp | config |
| AC7 | không hồi quy | regression |

## 9. Risks and mitigations
- Bộ nhớ: đọc toàn bộ tệp (≤ giới hạn upload, mặc định 10 MiB), giống `/personal-documents/{id}/content`.
- HEAD vẫn đọc object (Spring xử lý HEAD qua GET); chấp nhận được.
- Kong `read_timeout` 10 s cho service này; với tệp ≤ 10 MiB trong mạng nội bộ là đủ.

## 10. Acceptance criteria
- [ ] AC1–AC7.

## 11. Rollback or recovery
Revert commit; không có migration. Có thể gỡ riêng route Kong để đóng endpoint.

## 12. Completion checklist
- [ ] Tasks done
- [ ] `$test` report
- [ ] `$review` (độc lập)
- [ ] Contract updated
- [ ] Handoff updated
