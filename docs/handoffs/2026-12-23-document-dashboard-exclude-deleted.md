# Handoff: Dashboard không tính tài liệu đã xóa

- Task ID: `2026-12-23-document-dashboard-exclude-deleted`
- Nguồn: mục 10 của `docs/handoffs/2026-12-22-be-fixes-needed-for-fe.md` (nhóm FE)
- Plan: `docs/plans/2026-12-23/document-dashboard-exclude-deleted.md` (APPROVED)
- Baseline: `origin/main` @ `40e37cc`; nhánh `fix/document-dashboard-exclude-deleted`

## Cook
- `DocumentOperationsService.reportingSummary(...)`: aggregation của `/internal/reporting/summary` chuyển từ controller sang service; `$match` thêm `deletedAt: null` (khớp list/detail đang dùng). Tài liệu `DELETING`/`DELETED` không còn trong `total`, `byStatus`, `recentDocuments`.
- `DocumentOperationsController`: gọi service; giữ nguyên xác thực service token, actor delegation, whitelist body, `recentLimit`, khoảng thời gian, kiểm tra `scopeFingerprint` hai lần, hình dạng phản hồi. Bỏ field `MongoTemplate` không còn dùng.
- `DocumentOperationsMongoTest`: thêm `reportingSummaryExcludesDeletedDocuments`; sửa lời gọi constructor controller trong test có sẵn.
- CI: pin blob đã review cho `DocumentOperationsService.java` trong `.github/scripts/check-auth-scope.sh` và cập nhật hash script trong `.github/workflows/auth-features.yml` (theo cách của #108).
- Lệch plan: thêm bước pin CI (plan ghi nhầm là không cần — file service có pin blob riêng của nhóm Linh).

## Test — PASS
Môi trường: replica set Mongo 7.0.24 tạm (1 node, `127.0.0.1:27731`), JDK 21, Maven.
| Lệnh | Kết quả |
| - | - |
| `mvn -f services/document-service/pom.xml test -Dtest=DocumentOperationsMongoTest` | 24 run, 0 fail |
| Cùng test mới, **bỏ** điều kiện `deletedAt` | FAIL `expected: <2> but was: <4>` (tái hiện đúng lỗi FE báo) |
| `mvn -f services/document-service/pom.xml test` (toàn bộ, có `DOCUMENT_TEST_MONGODB_URI`) | 243 run, 0 fail, 0 error, 43 skipped (test cần Redis/S3/tích hợp khác, bị skip bằng Assumptions) |
| `git diff --name-only origin/main...HEAD \| bash .github/scripts/check-auth-scope.sh` + kiểm hash script | OK |
| `node --test test/ci-approved-d03-scope.test.js test/tenant-course-contract.test.js` | 22 pass, 0 fail |

| AC | Trạng thái | Bằng chứng |
| - | - | - |
| AC1 không tính tài liệu có `deletedAt` | pass | assert `total=2`, `byStatus={pending:1,completed:1,...}` |
| AC2 `recentDocuments` không chứa tài liệu đã xóa | pass | assert tập id, mọi `fileName` khác null |
| AC3 không hồi quy | pass | toàn bộ suite |

Chưa chạy: e2e qua tenant-service/Kong (không đụng stack đang chạy). Root `npm test` không liên quan (không đổi Node).

## Review (độc lập) — APPROVE WITH CONDITIONS
Báo cáo: `docs/reports/2026-12-23/2026-12-23-document-dashboard-exclude-deleted-review.md` (reviewer read-only độc lập, không có finding Critical/High).

## Fix sau review
- F1 (lo test Mongo bị skip trong CI): **không đúng**. Job `document-r1` chạy `mvn test` với replica set qua `infrastructure/sandbox/verify-mongo.mjs`; log CI ở `cbf457b`: `DocumentOperationsMongoTest` 24 run, 0 skipped. Không cần sửa.
- F2: thay phần review tự viết bằng kết quả review độc lập (mục này).
- F3: test thêm dòng `deletedAt: null` tường minh và dòng của tenant khác cùng `courseId`. Chạy lại: `DocumentOperationsMongoTest` 24/24 pass; toàn bộ `mvn test` 243 run, 0 failure, 43 skipped.
- F4: plan §5 ghi chú lệch về pin CI.
