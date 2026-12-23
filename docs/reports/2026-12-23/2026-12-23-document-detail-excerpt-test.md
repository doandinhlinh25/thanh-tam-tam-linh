# Test: Chi tiết tài liệu trả đoạn trích (mục 12)

- Plan: `docs/plans/2026-12-23/document-detail-excerpt.md`
- Diff kiểm tra: nhánh `fix/document-detail-excerpt` so với `origin/main` @ `40e37cc` (đọc `git diff` thực tế)
- Môi trường: JDK 21, Maven (deps trong `~/.m2`), replica set Mongo 7.0.24 một node tạm ở `127.0.0.1:27731`, Node 22 với `node_modules` mượn tạm từ worktree `thanh-tam-tam-linh-main-live` (symlink, đã gỡ)

## Lệnh đã chạy
| Lệnh | Kết quả |
| - | - |
| `mvn -o -q -f services/document-service/pom.xml compile` / `test-compile` | pass (lần đầu test-compile fail do helper dùng `appendAll`; đã sửa) |
| `mvn -f services/document-service/pom.xml test -Dtest=DocumentOperationsMongoTest#detailReadsExcerptFromActiveGenerationExtractedPages` (`DOCUMENT_TEST_MONGODB_URI` replica set) | pass (1/1) |
| Cùng test, tắt fallback (`committedExcerpt` → `null`) | **FAIL** như mong đợi: `expected: <Chương 1: Tham lam…` (test bắt được hồi quy) |
| `mvn -f services/document-service/pom.xml test` (toàn bộ) | pass: 243 run, 0 failure, 0 error, 43 skipped (suite cần Redis/S3/MinIO… tự skip bằng Assumptions) |
| `node --test test/operations-config.test.js test/ci-approved-d03-scope.test.js` | pass: 31/31 (lần đầu 1 fail do ESM không dùng `NODE_PATH` → `mongoose` không tìm thấy; lỗi môi trường, chạy lại với symlink thì pass) |
| `git diff --cached --no-renames --name-only origin/main \| bash .github/scripts/check-auth-scope.sh` | OK; hash script khớp `auth-features.yml` |

## Acceptance criteria
| AC | Trạng thái | Bằng chứng |
| - | - | - |
| AC1 đoạn trích từ trang của thế hệ hiện hành, bỏ trang trống | pass | assert `"Chương 1: Tham lam\n\nBài toán đổi tiền"`, `excerptAvailable: true` |
| AC2 bỏ trang của version/operation khác; tenant khác | pass | trang "OLD VERSION" (v1), "STALE" (op-stale) không xuất hiện; tenant khác → null |
| AC3 ≤4000 ký tự, không cắt đôi surrogate | pass | 3999 ký tự + emoji → kết quả dài 3999 |
| AC4 PROCESSING/FAILED/đã xóa/generation khác → null | pass | 5 assert null + `excerptAvailable: false` |
| AC5 worker excerpt ưu tiên; list/summary không đọc trang | pass | assert "worker excerpt"; `publicDocument(row)` → null |
| AC6 không hồi quy | pass | toàn bộ Maven + Node tests |

## Coverage gaps / giới hạn
- Test Mongo bị skip trong CI vì không workflow nào đặt `DOCUMENT_TEST_MONGODB_URI` cho `mvn test` (có từ trước; `document-r1` chạy qua `verify-mongo.mjs`). Đã chạy cục bộ.
- Chưa kiểm tra end-to-end qua Kong/FE trên stack đang chạy (không đụng stack `minhtam-main-live`).
- Hành vi controller (chọn `detail` thay vì `publicDocument`) chỉ được kiểm qua đọc code; không có HTTP test cho chi tiết.

## Overall: PASS
