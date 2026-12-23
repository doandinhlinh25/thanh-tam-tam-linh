# Review: Chi tiết tài liệu trả đoạn trích (mục 12)

- Task ID: `2026-12-23-document-detail-excerpt`
- Branch: `fix/document-detail-excerpt` @ `527cb9d` (1 commit trên `origin/main` @ `40e37cc`)
- Inputs: plan `docs/plans/2026-12-23/document-detail-excerpt.md`, test report `docs/reports/2026-12-23/2026-12-23-document-detail-excerpt-test.md`, handoff `docs/handoffs/2026-12-23-document-detail-excerpt.md`, `git diff origin/main...HEAD` (đọc trực tiếp)
- Reviewer: agent độc lập, read-only. Không chạy Maven/Docker/npm. Theo yêu cầu của người giao việc, chỉ ghi file report này; chưa thêm mục Review vào handoff.

## Summary
Thay đổi nhỏ và đúng phạm vi: `DocumentOperationsService.detail(row)` giữ ưu tiên excerpt của worker, nếu không có thì đọc tối đa 50 trang `extracted_pages` khớp `tenantId + documentId + documentVersion + extractionOperationId == activeGeneration`, chỉ với tài liệu `COMPLETED` chưa xóa. Chỉ controller chi tiết được đổi sang dùng hàm này. Mọi đường hoàn tất đều cho `activeGeneration == extractionOperationId`, nên không thể hiện trang cũ của generation/version khác. Không có finding Critical hoặc High.

## Đã kiểm tra các đường hoàn tất (generation khớp với trang)
| Đường | Bằng chứng | Kết luận |
| - | - | - |
| Publish D03 lần đầu | `IndexPublication.publish` (`:166-176`) đặt `activeGeneration = operation`, guard job `attemptToken = operation`; trang được ghi bởi `ExtractionCommitService` → `replaceInTransaction(..., attemptToken, ...)` (`ExtractedPagesRepository:84`) | Khớp |
| Retry indexing thủ công (`retryIndexing`, `DocumentOperationsService:309-343`) | ledger phải có `attemptToken == failedGeneration` và `state EXTRACTED`; chỉ đặt `publishAttemptId`, publish lại với cùng operation; trang không bị ghi lại | Khớp. `currentAttemptId` đổi thành id mới nên excerpt của worker không được dùng, fallback lo phần đó |
| Retry extraction đầy đủ (prepared attempt) | chỉ từ `FAILED` (`:212,225`); commit trang mới yêu cầu document `PROCESSING` (`ExtractionCommitService:93-97`), `replace` xóa toàn bộ trang của version trước khi ghi; unique index `extracted_page_identity` (tenant, doc, version, pageNumber) đảm bảo mỗi version chỉ có trang của một operation | Không thể có trang của operation mới trong khi document vẫn `COMPLETED` với generation cũ |
| Version mới hoặc khôi phục (`DocumentVersionService:206-218`) | `documentVersion = next`, `unset activeGeneration`, status `UPLOADED` trong cùng transaction; trang của version cũ nằm dưới khóa version cũ | Fallback trả null cho tới khi version mới publish; không lộ trang của version cũ |
| Worker legacy (`IngestionLifecycleService:211`) | `activeGeneration = generation` của worker, thường không có trang khớp | Fallback trả null, vô hại; nếu có thì `artifactExcerpt` vẫn được ưu tiên |
| Xóa (`CourseDocumentDeletion.accept:66-75`) | đặt tombstone `deletedAt`, `status DELETING`, `unset activeGeneration` trong transaction; `document()` lọc `deletedAt: null` (`:121-122`); cleanup trang chạy sau đó | Không có cửa sổ rò rỉ sau khi tombstone commit |
| Cleanup version (`DocumentVersionCleanup:186-190`) / cleanup course | chỉ xóa scope theo version đã lưu trữ | Không ảnh hưởng version đang active |

Tenant/course: lấy `row` từ `operations.document(tenant, courseId, id)` sau `authorization.authorize`; truy vấn trang dùng `tenantId` và `_id` của chính row đó. `unchanged(...)` vẫn chạy trước khi trả response. Không thấy lỗ hổng cô lập.

## Findings (theo mức độ)

### F1 — Medium — Concern (merge ordering, CI pin)
- **Location**: `.github/scripts/check-auth-scope.sh:4-13`, `.github/workflows/auth-features.yml:60`
- **Finding**: Pin hiện tại đúng: `git hash-object --no-filters` của script là `99e4b0c2…`, khớp với workflow; blob đã pin `cc80feb4…` khớp `git ls-files --stage` của `DocumentOperationsService.java`; `check-auth-scope.sh` exit 0. Tuy nhiên PR #109 (`fix/document-dashboard-exclude-deleted`, OPEN) sửa cùng `check-auth-scope.sh`, `auth-features.yml`, **và cả** `DocumentOperationsService.java`, `DocumentOperationsController.java`, `DocumentOperationsMongoTest.java`.
- **Impact**: PR nào merge sau sẽ conflict ở vùng pin. Sau khi rebase, blob của `DocumentOperationsService.java` sẽ đổi, nên pin của PR merge trước trở nên lỗi thời và cần tính lại cả blob pin lẫn hash script, nếu không job auth-features sẽ fail.
- **Recommendation**: Merge tuần tự. PR thứ hai rebase lên main mới, tính lại `detail_excerpt_blob` (hoặc pin của #109) theo `git ls-files --stage`, cập nhật hash trong workflow, rồi chạy lại lệnh scope check. Không cần sửa gì trên nhánh này lúc này.

### F2 — Low — Concern (test coverage)
- **Location**: `DocumentOperationsMongoTest.java:190-230`; `DocumentOperationsController.java:75`
- **Finding**: Test gọi thẳng `operations.detail(...)`. Không có test HTTP/controller cho chi tiết, nên nếu controller quay lại dùng `publicDocument` thì không test nào fail. Ngoài ra test Mongo bị skip trong CI vì không workflow nào đặt `DOCUMENT_TEST_MONGODB_URI` (đã xác nhận bằng grep `.github`; tình trạng này có từ trước). Test cũng không bao phủ giới hạn 50 trang, cũng như việc dừng sớm khi nối nhiều trang vượt 4000 ký tự.
- **Impact**: Hồi quy ở phần nối controller, hoặc toàn bộ fallback trong CI, sẽ không bị phát hiện tự động. Test report có xác nhận test fail khi tắt fallback, nhưng chỉ khi chạy cục bộ.
- **Recommendation**: Tùy chọn: thêm một assert trong test controller/MockMvc sẵn có cho đường đọc chi tiết (hoặc mock `operations.detail`), và một case nhiều trang vượt 4000 ký tự. Bật Mongo test trong CI là việc riêng.

### F3 — Low — Suggestion (performance)
- **Location**: `DocumentOperationsService.java:101-112`
- **Finding**: Truy vấn dùng tiền tố bằng của index `extracted_page_identity` cùng sort theo `pageNumber`; `extractionOperationId` được lọc trên các trang đã lấy theo index (mỗi version chỉ có một operation nên không lãng phí). Projection chỉ lấy `extractedText`. Tuy nhiên driver tải trọn văn bản của từng trang (tối đa 50 trang trong batch đầu) dù chỉ cần 4000 ký tự. Với PDF dày chữ, mỗi lần mở chi tiết có thể kéo về vài trăm KB đến vài MB.
- **Impact**: Tăng độ trễ và băng thông ở mức vừa phải trên endpoint chi tiết. Không ảnh hưởng tính đúng.
- **Recommendation**: Tùy chọn: thêm `.cursorBatchSize(5)` hoặc giảm `EXCERPT_MAX_PAGES`, hoặc dùng aggregation `$project: {$substrCP: ["$extractedText", 0, 4000]}`. Có thể để sau.

### F4 — Low — Suggestion (cửa sổ đọc không snapshot)
- **Location**: `DocumentOperationsController.read:74-75`
- **Finding**: Đọc row và đọc trang là hai truy vấn riêng. Nếu yêu cầu xóa commit giữa hai lần đọc, response vẫn có thể chứa excerpt của tài liệu vừa bị xóa, vì trang chỉ bị dọn sau đó.
- **Impact**: Không đáng kể. Người gọi đã có quyền đọc course, và kết quả này tương đương với một request đến sớm hơn vài ms. Không phải rò rỉ xuyên tenant.
- **Recommendation**: Không cần làm gì.

## Đúng đắn của truncation và contract
- Nối các trang không trống (`strip()`) bằng `\n\n`, dừng khi độ dài ≥ 4000, cắt tại 4000 và lùi 1 nếu ký tự cuối là high surrogate. Cách này đúng: kết quả ≤ 4000 code unit và không bao giờ cắt đôi cặp surrogate. Dải ký tự kết hợp (combining mark) có thể bị cắt, nhưng chấp nhận được.
- Contract `ExtractedText`: vẫn `maxLength: 4000`, `nullable`. Mô tả mới mô tả đúng hành vi: chỉ endpoint chi tiết đọc trang; list, dashboard và `processing.document` (`:160`, vẫn dùng `publicDocument`) không đọc. Không đổi schema, tương thích ngược.
- `EXCERPT_LIMIT` đặt package-private nhưng không được tham chiếu ở chỗ nào khác. Đây chỉ là chi tiết nhỏ, không phải finding.

## Đối chiếu acceptance criteria
| AC | Trạng thái | Ghi chú |
| - | - | - |
| AC1 excerpt từ trang của generation hiện hành, bỏ trang trống | Verified (code + test) | |
| AC2 bỏ trang của version/operation khác; tenant khác → null | Verified | Unique index cũng đảm bảo trong thực tế |
| AC3 ≤ 4000 ký tự, không cắt đôi surrogate | Verified | |
| AC4 PROCESSING/FAILED/đã xóa/generation khác → null | Verified | |
| AC5 excerpt của worker được ưu tiên; list/summary không đọc trang | Verified | |
| AC6 không hồi quy | Có bằng chứng trong test report (243 run, 0 fail cục bộ; Node 31/31), reviewer không chạy lại | Mongo test bị skip trong CI (F2) |

## Đánh giá bằng chứng test
Test report có lệnh và kết quả cụ thể, gồm cả lần chạy đối chứng khi tắt fallback. Reviewer đã tự chạy lại phần scope check (rc=0) và đối chiếu hash/blob. Phần Maven và Node chưa được chạy lại theo giới hạn của lần review này.

## Rủi ro còn lại
- Merge thứ tự với #109 (F1).
- Fallback không được CI kiểm tra (F2).
- Chưa kiểm end-to-end qua Kong/FE.

## Quyết định: APPROVE WITH CONDITIONS
Điều kiện:
1. (F1) Merge tuần tự với PR #109. PR merge sau phải rebase, tính lại blob pin và hash script, rồi chạy lại scope check trước khi merge.
2. (F2, khuyến nghị) Nên bổ sung một assert ở mức controller cho đường đọc chi tiết; có thể theo dõi ở follow-up.

`git status`: không có file mã nguồn nào bị sửa; chỉ thêm file report này (chưa commit).
