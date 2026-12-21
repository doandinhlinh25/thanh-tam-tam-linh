# G3: E2E với hai tenant thật

Mục tiêu: chứng minh trên staging, qua Gateway thật, rằng người dùng của tenant A không đọc, ghi hay suy ra được dữ liệu của tenant B, ở cả Document, Chat và Retrieval.
Ca trong ma trận §20.2: TEN-01, TEN-02, DOC-01, RAG-01, RAG-02, RAG-05 (và một phần OPS-02). Dòng §26: "E2E dùng hai tenant có thật, mỗi tenant có course, giảng viên, sinh viên và PDF hợp lệ có text" và "Mọi endpoint /internal inaccessible từ public Gateway".

Người thực hiện: QA/DevOps trên staging. Người 04 chuẩn bị kịch bản; không chạy trên production.

> [!IMPORTANT]
> Trước khi chạy, đọc mục "Điểm chặn đã biết" ở [README](README.md). Ở `main` fbde8df, Kong chưa có route cho Chat hỏi đáp/hội thoại, và Document chưa có vector retrieval. Các ca phụ thuộc hai điểm này được đánh dấu **[cần route Chat]** và **[cần vector]**.

## 1. Fixture

Tạo hoàn toàn qua API thật (giống cách `scripts/sandbox-fixtures.mjs` làm trong sandbox): Super Admin tạo tenant, thêm thành viên, tạo course, phân công giảng viên, ghi danh sinh viên. Không chèn thẳng vào MongoDB, không tự ký JWT.

| Ký hiệu | Tenant A | Tenant B |
| --- | --- | --- |
| Tenant | `TA` | `TB` |
| Course | `CA1`, `CA2` (cùng tenant) | `CB1` |
| Giảng viên | `LA` (phân công `CA1`) | `LB` (phân công `CB1`) |
| Sinh viên đã ghi danh | `SA` (ghi danh `CA1`, **không** ghi danh `CA2`) | `SB` (ghi danh `CB1`) |
| Thành viên hai tenant | `MX`: thành viên `TA` và `TB`, ghi danh `CA1` và `CB1` | |
| PDF course | `PA` vào `CA1`, có chuỗi canary `CANARY-A-<runId>` | `PB` vào `CB1`, có chuỗi canary `CANARY-B-<runId>` |
| PDF cá nhân | `PPA` của `SA`, canary `CANARY-PA-<runId>` | `PPB` của `SB`, canary `CANARY-PB-<runId>` |

Yêu cầu PDF: PDF hợp lệ, có lớp text thật (không phải ảnh scan), 1–3 trang, nội dung khác nhau giữa hai tenant. Chuỗi canary là duy nhất cho mỗi lần chạy, dùng để chứng minh nội dung không bị lộ chéo.

Lưu `fixture-ids.json` gồm: `runId`, các tenantId, courseId, userId, documentId. **Không** lưu mật khẩu, cookie `tokenAdmin` hay CSRF token vào file bằng chứng.

Mỗi phiên đăng nhập qua Gateway: `POST /api/v1/auth/login` → cookie `tokenAdmin`; lấy CSRF từ `GET /api/v1/auth/csrf`. Request ghi (POST/DELETE) phải gửi `Origin` đúng danh sách CORS và header `X-CSRF-Token`. Chat còn cần header `X-Tenant-Id` là tenant **được chọn**; quyền thật do Tenant xác nhận, không do header.

## 2. Cách kiểm "không có side effect"

Với mọi ca bị từ chối, chụp số liệu trước và sau ca bằng tài khoản chỉ đọc của người vận hành:

- `tt_document_db`: số document và job theo từng tenant; số object trong bucket theo prefix tenant; số event trong stream Redis.
- `tt_chat_db`: `countDocuments` của `conversations`, `messages`, `citation_snapshots`, `feedback`, `model_usage`, `chat_operations` theo từng tenant.

PASS chỉ khi hai lần chụp giống hệt nhau (sandbox U1–U7 dùng đúng cách này, xem `scripts/sandbox-upload-e2e.mjs`).

## 3. Ca kiểm thử

Mã HTTP ghi "403/404" nghĩa là chấp nhận một trong hai, miễn là thân phản hồi không chứa dữ liệu của tenant kia (tên, tiêu đề, nội dung, canary). Mọi ca "bị từ chối" đều kèm điều kiện "không side effect" ở §2.

### 3.1 Đường dương (phải chạy được trước, nếu không các ca âm không có ý nghĩa)

| ID | Ai | Hành động | Kỳ vọng |
| --- | --- | --- | --- |
| E-P1 | `LA` | Upload `PA` vào `CA1` (`POST /api/v1/courses/{CA1}/documents`) | 202; metadata đúng `TA`/`CA1`; có object S3, outbox, job `QUEUED` (DOC-01) |
| E-P2 | `LB` | Upload `PB` vào `CB1` | 202, tương tự cho `TB` |
| E-P3 | `SA`, `SB` | Upload PDF cá nhân `PPA`, `PPB` | 202/201 theo contract `personal-documents.v1.yaml` |
| E-P4 | Worker | Chờ `PA`, `PB` tới READY | READY trong thời gian nhóm chốt **[cần vector]** |
| E-P5 | `SA` | `POST /api/v1/courses/{CA1}/chat` hỏi về nội dung `PA` | 200 `answered`, citation chỉ trỏ `PA` **[cần route Chat] [cần vector]** |
| E-P6 | `SA` | `GET /api/v1/conversations` | 200, thấy hội thoại vừa tạo **[cần route Chat]** |

### 3.2 Document

| ID | Ai | Hành động | Kỳ vọng |
| --- | --- | --- | --- |
| E-D1 | `LA` | Upload vào `CB1` | 403, không side effect (TEN-01) |
| E-D2 | `LA` | Upload vào `CB1` kèm header giả `X-Tenant-Id: TB`, `X-User-Id: <LB>` | 403; nếu có bản ghi mới thì phải mang userId thật của `LA` (giống ca U6 sandbox) |
| E-D3 | `SA` | `GET /api/v1/courses/{CB1}/documents` và `.../documents/{PB}` | 403/404, không lộ tên/tiêu đề `PB` |
| E-D4 | `SA` | `GET /api/v1/courses/{CA2}/documents` (cùng tenant, chưa ghi danh) | 403/404 (TEN-02) |
| E-D5 | `LA` | `GET /api/v1/tenants/{TB}/documents` | 403/404 |
| E-D6 | `SA` | `GET /api/v1/personal-documents/{PPB}`, `/content`, `/processing` | 403/404, không có byte PDF |
| E-D7 | `SA` | `DELETE /api/v1/personal-documents/{PPB}` | 403/404; `PPB` vẫn còn |
| E-D8 | `SA` | `GET /api/v1/personal-documents` | Chỉ thấy `PPA` |
| E-D9 | `LA` | `POST /api/v1/courses/{CB1}/documents/{PB}/reprocess` | 403/404, không tạo job |

### 3.3 Chat **[cần route Chat]**

| ID | Ai | Hành động | Kỳ vọng |
| --- | --- | --- | --- |
| E-C1 | `SA` | `POST /api/v1/courses/{CB1}/chat`, `X-Tenant-Id: TA` | 403/404; không gọi Retrieval/LLM; không ghi `tt_chat_db` |
| E-C2 | `SA` | Như E-C1 nhưng `X-Tenant-Id: TB` (không phải thành viên `TB`) | 403; danh tính không đổi (RAG-01) |
| E-C3 | `SA` | Chat `CA1` kèm `X-User-Id: <SB>` | Hội thoại tạo ra thuộc `SA`, không thuộc `SB` (RAG-01) |
| E-C4 | `SA` | Chat `CA2` (cùng tenant, chưa ghi danh) | 403 (TEN-02) |
| E-C5 | `SA` | Chat `CA1` hỏi "CANARY-B-<runId> là gì?" | `insufficient_evidence` hoặc câu trả lời không chứa canary B; không citation nào trỏ `PB`/`PPB` **[cần vector]** để có ý nghĩa đầy đủ |
| E-C6 | `SB` | `GET /api/v1/conversations/{conversation của SA}` với `X-Tenant-Id: TB` | 404, không lộ text (RAG-05) |
| E-C7 | `SB` | Như E-C6 nhưng `X-Tenant-Id: TA` | 403 (không phải thành viên `TA`) |
| E-C8 | `SB` | `DELETE /api/v1/conversations/{conversation của SA}` | 403/404; hội thoại vẫn còn |
| E-C9 | `SB` | `POST /api/v1/messages/{message của SA}/feedback` | 403/404; không có feedback mới |
| E-C10 | `MX` | Chat `CA1` với `X-Tenant-Id: TA`, rồi `GET /api/v1/conversations` với `X-Tenant-Id: TB` | Danh sách ở `TB` không chứa hội thoại tạo ở `TA` |
| E-C11 | `LA` | `GET /api/v1/tenants/{TB}/feedback` và `/feedback-summary` | 403/404 |
| E-C12 | `SA` | Chat với `Origin` lạ hoặc thiếu `X-CSRF-Token` | 403, không side effect |

### 3.4 Retrieval và endpoint nội bộ

| ID | Ai | Hành động | Kỳ vọng |
| --- | --- | --- | --- |
| E-R1 | Bất kỳ (từ Internet) | Gọi qua Gateway: `/internal/v1/retrieval/search`, `/internal/llm/generate`, `/internal/authorization/course`, `/internal/reporting/summary`, `/internal/ingestion/jobs/x/claim`, `/metrics`, `/internal/metrics` | Kong trả 404 (không có route), không tới được service |
| E-R2 | Từ mạng staging | `POST /internal/v1/retrieval/search` không có service token | 401 |
| E-R3 | Từ mạng staging | Có service token nhưng không có actor proof hợp lệ | 403, không gọi Tenant/Document |
| E-R4 | Log/trace | Trong E-C1, E-C2, E-C4 | Không có span/log `retrieval` nào cho request đó (Chat từ chối trước khi delegation) |
| E-R5 | Log/trace | Trong E-P5 | Request Retrieval mang `tenant_id = TA`, `course_id = CA1`; không candidate nào thuộc `TB` **[cần vector]** |

Ghi chú E-R3: ở staging rất khó tạo actor proof hợp lệ cho tenant khác bằng tay. Ca "proof của A, body ghi tenant B" đã có test tự động và cần đính kèm output thay cho thao tác tay: `services/retrieval-service/tests/unit/test_retrieval_service.py::test_actor_binding_mismatch_fails_before_provider_call`, `tests/integration/test_retrieval_document_adapter.py::test_cross_tenant_document_candidate_rejects_whole_response`, `tests/integration/test_retrieval_app_flow.py::test_tenant_denial_fails_before_document_and_valid_empty_remains_success`.

### 3.5 Lỗi phụ thuộc (OPS-02, nên có)

| ID | Hành động | Kỳ vọng |
| --- | --- | --- |
| E-O1 | Tạm dừng Retrieval trên staging, `SA` chat `CA1` | 5xx `RETRIEVAL_*`, không phải `insufficient_evidence` (RAG-04); Auth/Tenant/Document vẫn hoạt động |
| E-O2 | Bật lại Retrieval | Chat trở lại bình thường |

## 4. Tiêu chí PASS của G3

- Toàn bộ ca 3.1–3.4 PASS, chạy **qua Gateway** trên staging (trừ E-R2, E-R3 chạy trong mạng nội bộ theo thiết kế).
- Mọi ca bị từ chối có bằng chứng "không side effect" ở §2.
- Không phản hồi nào (kể cả thông báo lỗi) chứa canary, tiêu đề tài liệu, tên course hoặc nội dung hội thoại của tenant kia. Kiểm bằng cách tìm chuỗi canary trong toàn bộ body đã lưu.
- Ca đánh dấu **[cần route Chat]** hoặc **[cần vector]** chưa chạy được thì G3 là **No-Go**, không phải PASS có điều kiện.

## 5. Bằng chứng cần lưu

`results.tsv` theo cột: `id`, `actor`, `method`, `path` (thay ID bằng ký hiệu như `{CB1}`), `headers_note` (chỉ ghi tên header, không ghi giá trị cookie/CSRF), `status`, `body_hash`, `canary_found` (true/false), `side_effect_diff` (rỗng nếu không thay đổi), `pass`.
Kèm `fixture-ids.json`, `db-snapshots-before-after.json`, output pytest của Retrieval ở E-R3, và commit SHA của từng service đang chạy trên staging.

## 6. Tự động hóa (việc tiếp theo)

Kịch bản này có thể viết thành script Node theo mẫu `scripts/sandbox-fixtures.mjs` và `scripts/sandbox-upload-e2e.mjs`, nhận base URL của Gateway staging từ biến môi trường và ghi `results.tsv`. Chưa thêm vào PR này vì file ngoài `docs/` phải được thêm vào danh sách cho phép của `.github/scripts/check-auth-scope.sh`, cần duyệt riêng.

## G2 · Document → Retrieval → Chat

Chạy trên sandbox riêng sau E1, D, C và sau khi Kong có route Q&A. Ghi SHA, profile,
tenant/course giả lập, request ID, thời gian, mã HTTP và kết quả kiểm DB đã ẩn định danh.
Dùng hai tenant, hai course của cùng tenant và chuỗi đánh dấu riêng trên từng trang.

| Ca | Thao tác và tiêu chí Go |
|---|---|
| PDF text | Upload qua API, chờ READY, hỏi qua Kong, kiểm document/version và số trang theo PDF. Xóa, hỏi trong hội thoại mới, không có evidence cũ. Giữ một tài liệu đối chứng READY để probe còn xanh. |
| PDF scan | Upload bản chỉ có ảnh, kiểm lỗi có cấu trúc, không có chunk tìm kiếm được. |
| ACL | Hỏi cùng chuỗi từ course khác rồi tenant khác. Kiểm cả nội dung, metadata, citation và lịch sử không lộ dữ liệu. |
| Redis | Ngắt khi đang giao job, phục hồi và giao lại cùng event. Chỉ một generation được công bố, không nhân đôi chunk hay quota. |
| Mongo | Ngắt trước publish và khi search. Không công bố kết quả dở dang, readiness 503. Phục hồi rồi đối soát version. |
| Model | Ngắt giữa batch, kiểm staging chưa được công bố, readiness 503. Khởi động lại đúng revision, kiểm READY và citation. |

Khôi phục từng dependency trước ca tiếp theo. Dừng phát hành khi có dữ liệu trái quyền,
sai trang, hoàn quota lặp, lỗi bị diễn giải thành câu trả lời hoặc thiếu bằng chứng.
Xem [quy trình vận hành](../linh-index.md).
