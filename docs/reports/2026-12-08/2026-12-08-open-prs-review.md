# Review các PR đang mở của duy-tam — 2026-12-08

## Kết luận

**REQUEST CHANGES** cho #26, #27, #28, #29, #30 và #36.
Có **2 lỗi High/P1 và 4 lỗi Medium/P2 đã xác nhận**. Không có bằng chứng conflict
Git với main trong snapshot này; CI báo success nhưng cơ chế pipeline hiện có thể
che exit code lỗi, nên màu xanh không thay thế các ca tái hiện bên dưới.

Đây là tự rà soát trong cùng chat đã viết code, không tự nhận là review độc lập.
Đã đọc diff/source, review/comments GitHub và chạy lại kiểm tra mục tiêu. Bốn
nhận xét đã có của bot trên #30 được kiểm chứng lại; thêm lỗi CI và adapter 401.
Không gửi comment/review verdict lên GitHub, không sửa implementation hay merge.

## Phạm vi và publication còn dở

- Tài khoản xác minh qua GitHub API: `tamduyngn`.
- Repository: `doandinhlinh25/thanh-tam-tam-linh`.
- Main được fetch bằng refspec tường minh: `7792d1eea5e583e4ff5d31eb41b9f1e72d8fca03`
  (merge PR #25). Không dùng ref origin/main cũ `365ca45` để tính diff cuối.
- Trước review đã hoàn tất yêu cầu publish thư viện cá nhân: commit
  `de34fd9e5cd8ead2d5b26d6fe78f0d063335643f`, [PR #36](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/36), Draft, target main, chưa merge.
- PR #16 đã đóng nhưng không merge; không phải ứng viên merge đang hoạt động.
  Quyết định bên dưới dành cho 6 PR đang mở, không đề nghị mở lại PR cũ.

| PR | Head được review | Số file diff thực với main | Draft | Latest CI trên head | Quyết định |
| --- | --- | ---: | --- | --- | --- |
| [#26 Gateway/Auth](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/26) | `176cd0e7909d5379106f6a6b2efb768d6c55794b` | 25 | Không | gateway-auth/auth-features success | REQUEST CHANGES: F1 |
| [#27 Dashboard/feedback/document](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/27) | `7a1b3821f15de50f8cb30251fd424e6ad7bcf2ac` | 86 | Có | 3 checks success | REQUEST CHANGES: F1–F6 |
| [#28 Search/filter/page](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/28) | `6a05c5702a6c0c368a57094ec0700f84f85fd50f` | 89 | Có | 3 checks success | REQUEST CHANGES: F1–F6 kế thừa |
| [#29 Document tracking](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/29) | `8f61a20f2a4991a9e6d280266100647eebb3c45f` | 92 | Có | 3 checks success | REQUEST CHANGES: F1–F6 kế thừa |
| [#30 Feedback review](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/30) | `11cf7ea82907209f40da095f8e2a23b1fbf7aa39` | 95 | Không | 3 checks success | REQUEST CHANGES: F1–F6 |
| [#36 Personal library](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/36) | `de34fd9e5cd8ead2d5b26d6fe78f0d063335643f` | 114 | Có | 3 checks success | REQUEST CHANGES: lỗi nền F1–F6 vẫn trong diff |

Các checks latest được chọn theo check-run ID mới nhất mỗi tên; các run cancelled
cũ không bị gọi là failure hiện tại. Ví dụ [CI Auth #36](https://github.com/doandinhlinh25/thanh-tam-tam-linh/actions/runs/47981882257/job/147192896352)
và [CI operations #36](https://github.com/doandinhlinh25/thanh-tam-tam-linh/actions/runs/47981882215/job/147193006205).
GitHub API của PR cũ còn hiển thị base SHA/số file từ snapshot trước; bảng dùng
`git diff origin/main...<head>` sau fetch đúng main. Tất cả 6 lần
`git merge-tree --write-tree origin/main <head>` trả 0, không checkout/merge branch.
Không có file `apps/web/**` trong diff thực của sáu PR.

## Findings — đã xác nhận

### F1 — High/P1: CI có thể xanh dù test/integration thất bại

- **Phân loại:** Confirmed defect.
- **Vị trí:** `.github/workflows/gateway-auth.yml:41`; tương tự
  `.github/workflows/backend-operations.yml:42` và `:47`.
- **PR:** #26 và toàn bộ PR kế thừa; operations workflow từ #27.
- **Lỗi:** npm/Maven test được pipe qua tee, nhưng step không bật pipefail và
  workflow không đặt shell bash tường minh để nhận cờ đó. Exit của tee che lỗi
  lệnh test đứng trước.
- **Tác động:** regression hoặc lỗi TLS/CSRF/E2E có thể không làm check fail;
  điều kiện CI trước merge không đáng tin cậy.
- **Bằng chứng:** log GitHub Auth job #36 ghi `shell: /usr/bin/bash -e {0}`.
  Tái hiện cùng cờ: `bash -e -c 'false | tee /dev/null'` trả 0;
  thêm `-o pipefail` trả 1. Source của gateway/operations không bật pipefail.
  Không khẳng định test của run hiện tại đã fail: log đã lấy cho thấy `# fail 0`;
  lỗi là việc failure trong tương lai có thể bị che.
- **Sửa tối thiểu:** bật `defaults.run.shell: bash` hoặc `set -o pipefail` ở mọi
  step dùng pipeline test; kiểm tra có chủ đích một upstream exit khác 0 làm job
  fail. Rà cùng mẫu ở auth-features workflow hiện có, không chỉ gateway.

### F2 — High/P1: retry dùng job ID khác upload, đụng unique index và luôn 503

- **Phân loại:** Confirmed defect.
- **Vị trí:** `services/document-service/src/main/java/com/linh/document/services/business/DocumentOperationsService.java:176`;
  đối chiếu `services/document-service/src/main/java/com/linh/document/utils/IngestionJobIds.java:20`.
- **PR:** #27–#30, #36.
- **Lỗi:** upload tạo `ingest-<id>-v-1`; retry tạo `ingest-<id>-v1`. Job gốc đã
  tồn tại với cùng documentId/documentVersion, trong khi ingestion_jobs có unique
  index trên cặp đó. Retry cố upsert ID mới và bị duplicate key.
- **Tác động:** tài liệu FAILED từ luồng upload bình thường không thể nhận retry,
  dù source còn tồn tại, quyền hợp lệ và worker gate được bật.
- **Bằng chứng:** fixture Mongo replica-set tạm dùng chính
  `IngestionJobIds.forDocument()`, seed job gốc và unique index như repository.
  Gọi implementation `reprocess()` trả `503 DEPENDENCY_UNAVAILABLE` sau retries;
  job gốc là `ingest-11111111-1111-1111-1111-111111111111-v-1`.
  Các fixture `DocumentOperationsMongoTest.failed()` chỉ tạo document, không tạo
  job upload gốc nên không bắt được đường đi này.
- **Sửa tối thiểu:** dùng cùng canonical job-ID builder/job gốc, giữ nguyên content
  version. Thêm test upload/markQueued → worker FAILED → reprocess với index thật,
  xác minh vẫn đúng một ingestion_job và có attempt/outbox mới.
- **Đối chiếu nhận xét độc lập đã có:** [comment #30](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/30#discussion_r4827543962).

### F3 — Medium/P2: snapshot feedback có thể ghép câu hỏi B với câu trả lời A

- **Phân loại:** Confirmed defect.
- **Vị trí:** `services/chat-service/app/repositories/mongodb/feedback_repository.py:65`.
- **PR:** #27–#30, #36.
- **Lỗi:** chọn user message gần nhất trước timestamp assistant, không có liên kết
  turn/request rõ ràng. Chat pipeline không serialize toàn bộ thời gian sinh đáp
  án; hai lượt trong cùng conversation có thể hoàn tất khác thứ tự.
- **Tác động:** quản trị/giảng viên xem sai Q/A; opt-in cho answer A có thể công
  khai câu hỏi khác chưa được chọn chia sẻ.
- **Bằng chứng:** seed qA(t0), qB(t1), answerB(t2), answerA(t3) trong cùng owner/
  tenant/course. Gọi FeedbackService cho answerA với shareForReview=true, snapshot
  thực tế lấy `question-B`, còn answer là `answer-A`. Đã kiểm tra source
  ChatService lưu user/assistant sau pipeline và không có turn association.
- **Sửa tối thiểu:** lưu và dùng replyTo/userMessageId hoặc turn ID được server
  tạo, không đoán cặp bằng timestamp. Với legacy thiếu association, không tự
  khẳng định câu hỏi là đúng; bổ sung test lượt chat chồng nhau và đồng mili-giây.
- **Đối chiếu:** [comment #30](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/30#discussion_r4827543929).

### F4 — Medium/P2: pseudonym chỉ dùng timestamp ObjectId, nhiều học viên trùng tên

- **Phân loại:** Confirmed defect.
- **Vị trí:** `services/chat-service/app/repositories/mongodb/feedback_repository.py:84`.
- **PR:** #27–#30, #36.
- **Lỗi:** owner_user_id[:8] của Mongo ObjectId chỉ là phần thời điểm tạo, không
  phải định danh đầy đủ. Hai tài khoản tạo cùng giây nhận cùng student label.
- **Tác động:** danh sách và bộ lọc student không phân biệt được học viên; bulk
  registration/provisioning có thể gây trùng thường xuyên.
- **Bằng chứng:** hai ObjectId hợp lệ `65a1b2c31111111111111111` và
  `65a1b2c32222222222222222` khác nhau, cùng creation second, đều sinh nhãn
  `Học viên 65a1b2c3` theo đúng biểu thức của repository.
- **Sửa tối thiểu:** pseudonym ổn định từ toàn bộ owner ID, ưu tiên tenant-scoped
  keyed hash hoặc mapping opaque; thêm test hai account cùng giây. Không thay
  bằng email/tên thật để né collision và làm rộng chính sách riêng tư.
- **Đối chiếu:** [comment #30](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/30#discussion_r4827543944).

### F5 — Medium/P2: management introspection bị router internal rộng hơn chặn

- **Phân loại:** Confirmed defect.
- **Vị trí:** `services/auth-service/app.ts:55`–`:56`;
  `services/auth-service/routes/internal.route.ts:7`.
- **PR:** #27–#30, #36.
- **Lỗi:** /internal được mount trước /internal/management-actors và chạy
  router-wide verifyService(AUTH_TENANT_TOKEN). Reporting credentials Chat/Document
  đã được contract/handler cho phép không thể đi đến handler mới.
- **Tác động:** direct consumers tuân contract chính thức vẫn bị 401. Luồng Tenant
  dùng AUTH_TENANT_TOKEN có thể chạy nên test dashboard không bắt được.
- **Bằng chứng:** server Auth loopback thật, management enabled, ba credentials
  fixture khác nhau. Cùng invalid tenant selector: AUTH_TENANT_TOKEN đến validator
  và nhận 400; CHAT_REPORTING_TOKEN và DOCUMENT_REPORTING_TOKEN đều nhận
  401 SERVICE_CREDENTIAL_INVALID trước validator. Không cần DB để chứng minh.
- **Sửa tối thiểu:** mount router cụ thể trước router /internal rộng, hoặc scope
  middleware cũ vào các route cũ. Giữ nguyên credential boundary cho lookup/
  provision; test riêng từng consumer và token sai purpose.
- **Đối chiếu:** [comment #30](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/30#discussion_r4827543974).

### F6 — Medium/P2: Document reporting biến session-invalid thành dependency 503

- **Phân loại:** Confirmed defect; bổ sung ngoài bốn comment #30.
- **Vị trí:** `services/document-service/src/main/java/com/linh/document/services/authorization/ReportingAuthorizationGateway.java:48`.
- **PR:** #27–#30, #36.
- **Lỗi:** đường nhận response 401 bằng transport hiện tại không bảo toàn/diễn giải
  được error body như contract mong đợi, rơi vào generic dependency handling.
- **Tác động:** khi session hết hiệu lực, document list/detail/reprocess có thể
  trả 503 thay vì 401 SESSION_INVALID; client retry lỗi hạ tầng thay vì xử lý login.
  Fail-closed vẫn giữ, chưa có bằng chứng đọc được dữ liệu trái phép.
- **Bằng chứng:** gọi chính class đã compile tới loopback Tenant trả
  `401 {code:error,reasonCode:SESSION_INVALID}`; kết quả là
  `503 DEPENDENCY_UNAVAILABLE`. Repro không giả định từ tên class hay từ CI.
- **Sửa tối thiểu:** client bảo toàn status/body với timeout và không redirect,
  như private authorization adapter dùng JDK transport; phân biệt explicit
  SESSION_INVALID với sai service credential. Test 401 session/401 service/403/
  malformed response riêng cho ReportingAuthorizationGateway, không chỉ mock scope.

## Bao phủ yêu cầu và acceptance

| Nhóm | Kết quả review |
| --- | --- |
| Gateway login/register/logout, exact routes, trusted proxy, cookie/CSRF | Source và remote CI có bằng chứng; F1 làm merge gate chưa đáng tin. Không phát hiện thêm lỗi chặn riêng trong logic route mới của #26 |
| Dashboard theo current tenant/course, partial/null, không fake evaluation | Thiết kế/API có; management contract bị F5 và test summary dùng adapter. Giữ worker/evaluation unavailable đúng như tài liệu |
| Search/filter/page | Có native coverage và query có scope; student filter bị F4. Chưa có load evidence ở scope hàng nghìn course |
| Document detail/status/retry | Metadata/lease fences có; retry normal-upload bị F2, session error bị F6; chưa đủ acceptance |
| Feedback minimal snapshot, reason/source, private consent | Owner/course/consent guard có; F3 phá association/ranh giới Q/A đã chọn, F4 phá phân biệt học viên |
| Personal library owner-private | Collection/stream riêng, owner filter, private read/delete fences và gate có coverage. Không phát hiện thêm lỗi chặn ownership trong delta #36; toàn PR vẫn chứa F1–F6 từ nền |
| CI/migration/real runtime | Additive fixture migrations có evidence; F1 cần sửa. Full real private/course ingestion và independent human approval chưa được xác minh |
| Frontend / nhánh người khác / merge | Không frontend diff; chỉ publish nhánh duy-tam đã được yêu cầu. Review không thay source hoặc merge |

## Concerns và giới hạn, không gọi là confirmed defect

- **Medium, runtime worker:** chưa có real parser/vector consumer và cleanup
  integration cho đầy đủ luồng. Gates mặc định false là mitigation đã khai báo;
  không coi việc thiếu full engine là bug âm thầm trong storage-only scope, nhưng
  không được bật gate/claim production E2E trước evidence thật.
- **Medium, Tenant reporting performance:** `ReportingAuthorizationService.resolve`
  gọi canAccessCourse từng course, lặp lại ở composition/recheck. Fixture ít course
  chưa chứng minh deadline/load ở hàng nghìn course. Cần benchmark và bounded/bulk
  authorization hợp lệ; không bỏ ACL để tối ưu.
- Review này không phải pentest toàn hệ thống hay review độc lập của con người.
  Không suy ra an toàn production chỉ từ test/CI xanh.

## Lệnh và evidence mới trong lượt review

- GitHub API: profile, open/closed PRs, exact head/base, check-runs/status,
  reviews/inline comments; không ghi comment hoặc cập nhật verdict GitHub.
- Fetch main và từng head bằng refspec; diff thực; 6 merge-tree checks exit 0.
- Auth server request matrix (400 Tenant credential vs 401 two reporting keys).
- Temporary native Mongo replica-set + compiled Java: original upload job retry
  → 503; real ReportingAuthorizationGateway loopback 401 → 503.
- Temporary Mongo + FeedbackService: qB được snapshot cho answerA.
- ObjectId pseudonym expression: two owners, same creation second, same label.
- Actual CI shell selection + Bash pipeline failure injection: 0 without
  pipefail, 1 with pipefail. Lần tìm Git Bash ở C: thất bại; dùng đúng D: rồi
  tái hiện thành công, không gọi lần thất bại là evidence pass.
- Không rerun toàn suite chỉ để tăng count; targeted repro chỉ ra gap của các
  suite đã xanh. Raw local evidence trong ignored `.test-data/pr-review-20261208/`.

## Thứ tự xử lý đề nghị

1. Sửa F1 ở workflow nền #26 và operations workflow, chứng minh fault exit làm CI đỏ.
2. Sửa F2 ở nhánh nền Document/operations; dùng normal-upload regression.
3. Sửa F3–F6 cùng các test còn thiếu, đồng bộ các nhánh phụ thuộc.
4. Cập nhật diff/CI theo chuỗi #26 → #27 → #28 → #29 → #30 → #36; có thể giữ
   PR riêng như người dùng yêu cầu, không cần trộn thêm công việc người khác.
5. Review lại các head mới và xin phê duyệt theo repository trước merge/rollout.
   Không tự merge, rewrite history, bật gate hay deploy trong lượt review này.
