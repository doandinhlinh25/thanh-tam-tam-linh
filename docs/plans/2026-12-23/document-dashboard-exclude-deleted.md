# Plan: Dashboard không tính tài liệu đã xóa

- Task ID: `2026-12-23-document-dashboard-exclude-deleted`
- Status: `APPROVED (by Thanh, 2026-12-23: "chạy lần lượt từng phần một nhé, tạo thành nhiều PR chuyên về một phần" / "tiếp tục nhé")`
- Inputs: `docs/handoffs/2026-12-22-be-fixes-needed-for-fe.md` mục 10 (worktree FE), scout `docs/reports/2026-12-23/2026-12-23-be-fixes-for-fe-scout.md` (worktree chính)
- Baseline: `origin/main` at `40e37cc`

## 1. Objective and background
`POST /internal/reporting/summary` (Document), được tenant-service gọi cho `GET /api/v1/tenants/{tenantId}/dashboard`, đang tính tài liệu đã xóa (`DELETING`/`DELETED`) vào `total` và `byStatus.pending`, và trả chúng trong `recentDocuments` với `fileName: null` (sai hợp đồng, làm FE từ chối cả phản hồi).

## 2. Scope and non-goals
- Trong phạm vi: loại tài liệu có `deletedAt` khỏi `total`, `byStatus`, `recentDocuments`; test hồi quy.
- Ngoài phạm vi: thêm trường `deleted` mới (đổi hợp đồng và whitelist ở tenant `reporting.route.ts`); sửa FE.

## 3. Current-state findings
- Verified: `DocumentOperationsController.java:111` filter chỉ gồm `tenantId`, `courseId $in`, `createdAt`; không có `deletedAt`.
- Verified: xóa tài liệu môn học đặt `deletedAt` và `status: DELETING` (`CourseDocumentDeletion.java:71-72`), sau đó `DELETED` (`CourseDeletionCleanup.java:160`); `uiStatus` map mọi trạng thái lạ thành `pending` (`DocumentOperationsService.java:50-58`).
- Verified: danh sách tài liệu dùng `deletedAt: null` (`DocumentOperationsService.java:88`); chi tiết cũng vậy (`:79`).
- Verified: không có test nào cho summary.

## 4. Proposed design
Chuyển aggregation sang `DocumentOperationsService.reportingSummary(tenant, courses, from, to, limit)` (để test được bằng Mongo thật), filter thêm `deletedAt: null`. Controller giữ nguyên xác thực, phân quyền, kiểm tra input, kiểm tra `scopeFingerprint` và hình dạng phản hồi.

## 5. Files and components affected
| Path | Change | Task |
| --- | --- | --- |
| `services/document-service/src/main/java/com/linh/document/services/business/DocumentOperationsService.java` | thêm `reportingSummary` | T1 |
| `services/document-service/src/main/java/com/linh/document/controller/DocumentOperationsController.java` | gọi `reportingSummary` | T1 |
| `services/document-service/src/test/java/com/linh/document/services/business/DocumentOperationsMongoTest.java` | test hồi quy | T2 |

Lệch so với bản đầu: `DocumentOperationsService.java` có pin blob riêng (`linh_blob`), nên đã thêm pin đã review trong `.github/scripts/check-auth-scope.sh` và cập nhật hash trong `.github/workflows/auth-features.yml`.

## 6. Ordered implementation tasks
| ID | Task | Files | Verify with | Expected | Depends on |
| --- | --- | --- | --- | --- | --- |
| T1 | Tách aggregation, thêm `deletedAt: null` | Service, Controller | `mvn -o -q -f services/document-service/pom.xml compile` | build OK | – |
| T2 | Test: live QUEUED + COMPLETED, DELETING, DELETED (`fileName` null), tài liệu khác course | MongoTest | `mvn -o -f services/document-service/pom.xml test -Dtest=DocumentOperationsMongoTest` với replica set cục bộ | test mới pass | T1 |
| T3 | Toàn bộ test Document | – | `mvn -o -f services/document-service/pom.xml test` | không hồi quy | T2 |

## 7. Dependencies and prerequisites
Maven offline (`~/.m2` có sẵn); `mongod` 7.0.24 cục bộ cho replica set tạm. Không pull image.

## 8. Testing and verification strategy
| Acceptance criterion | Check | Level |
| --- | --- | --- |
| AC1 | `reportingSummaryExcludesDeletedDocuments` assert total/byStatus | integration (Mongo thật) |
| AC2 | cùng test assert `recentDocuments` không có id đã xóa, mọi `fileName` khác null | integration |
| AC3 | toàn bộ `mvn test` | unit/integration |

## 9. Risks and mitigations
- Thay đổi hành vi: dashboard sẽ báo số nhỏ hơn trước — đúng mong muốn.
- Hiệu năng: thêm điều kiện bằng trên field có sẵn; không đổi index.

## 10. Acceptance criteria
- [ ] AC1: Tài liệu có `deletedAt` không được tính vào `total` hay bất kỳ `byStatus`.
- [ ] AC2: `recentDocuments` không chứa tài liệu có `deletedAt`.
- [ ] AC3: Không hồi quy test Document hiện có.

## 11. Rollback or recovery
Revert commit; không có migration hay dữ liệu thay đổi.

## 12. Completion checklist
- [ ] All tasks done or explicitly deferred with approval
- [ ] Acceptance criteria verified by `$test` with evidence
- [ ] `$review` decision recorded
- [ ] Docs, config examples, migrations updated where required
- [ ] Handoff updated
