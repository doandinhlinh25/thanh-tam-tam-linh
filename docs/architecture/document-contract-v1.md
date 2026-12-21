# Hợp đồng Document v1 — đề xuất để rà soát

**Trạng thái:** Đã có API upload đầu tiên và bản di trú cơ sở dữ liệu; chưa có tiến trình xử lý hàng đợi, API truy xuất hay tích hợp quyền Tenant thực tế.
**Người phụ trách:** Người 3. **Cần rà soát:** Người 2 (Platform/Tenant), Người 4 (Chat/RAG), Người 1 (UI).

## Các file hợp đồng

- `contracts/openapi/document.v1.yaml`: API công khai và API truy xuất nội bộ.
- `contracts/events/document-ingest-requested.v1.schema.json`: dữ liệu thông điệp hàng đợi có phiên bản.
- `services/document-service/database/schema.dbml`: dữ liệu chỉ do Document Service sở hữu.

API thành công dùng `ApiResponse` của `@saas/common`; API lỗi dùng `ApiFailureResponse` trong `contracts/openapi/common.yaml`. Tên trường JSON theo quy ước `camelCase` của hợp đồng v1. Lược đồ cơ sở dữ liệu dùng `snake_case`.

## Quyền và ranh giới dữ liệu

1. Gateway xác thực yêu cầu công khai. Document Service vẫn kiểm tra quyền quản lý hoặc xem tài liệu bằng API của Tenant Service. Không coi `tenantId`, `actorUserId`, vai trò hoặc header do client tự gửi là bằng chứng cấp quyền.
2. `/internal/v1/documents/vector-search` chỉ cho Retrieval Service gọi bằng thông tin xác thực giữa các service và không mở qua Kong. Document Service kiểm tra lại quyền môn học hiện tại của `actorUserId` với Tenant Service. Xác thực service gọi không thay thế việc kiểm tra quyền của người hỏi.
3. Truy xuất giới hạn theo tenant, môn học, quyền tài liệu, trạng thái `READY`, phiên bản tài liệu và phiên bản chỉ mục đang hoạt động **trước khi trả các ứng viên**. `COURSE` dành cho người có quyền môn học; `RESTRICTED` yêu cầu thêm quyền được cấp theo người dùng. Không đọc trực tiếp cơ sở dữ liệu Tenant/Identity/Chat.
4. Khi xóa, ghi nhận `DELETING` trước khi dọn tệp, chunk và vector. Truy xuất loại `DELETING` và `DELETED` ngay; tiến trình xử lý hàng đợi phải kiểm tra lại trạng thái trước khi ghi dữ liệu hoặc chuyển sang `READY`.
5. Retrieval Service tạo `evidenceId` sau khi kiểm tra ứng viên, Document không trả trường này. `evidenceId` chỉ định một ứng viên trong phản hồi truy xuất; Chat lưu ảnh chụp tập bằng chứng của lượt hỏi và chỉ chấp nhận ID trích dẫn thuộc tập đó. `chunkId` là ID ổn định của chunk thuộc một phiên bản tài liệu.

## Tìm kiếm vector, đã chốt ngày 19/12/2026 (L01)

Linh giao Tam quyền chốt. Bản chuẩn là cách gọi mà Retrieval đã cài đặt, vì phía Document chưa có mã nguồn nào cho API này. Riêng lỗi 409 thì Retrieval phải sửa theo Document.

| Chỗ lệch | Quyết định | Bên phải sửa |
|---|---|---|
| Đường dẫn | `POST /internal/v1/documents/vector-search`. `/internal/v1/retrieval/search` là API của Retrieval dành cho Chat | Hợp đồng Document |
| `scope`, `action` | Bắt buộc, giá trị cố định `course_only` và `chat:ask` | Hợp đồng Document |
| Trường của ứng viên | Thêm `tenantId`, `courseId`, `rank`; bỏ `evidenceId`. Không nhận trường lạ | Hợp đồng Document |
| Bên tạo `evidenceId` | Retrieval | Hợp đồng Document |
| Index cũ | Document trả 409 `INDEX_VERSION_MISMATCH`. Retrieval trả cho Chat mã đó kèm HTTP 503, không còn là 502 | Mã nguồn Retrieval |
| Mã lỗi quyền | `ACCESS_DENIED` cho API này, không dùng `DOCUMENT_ACCESS_DENIED` | Hợp đồng Document |

Retrieval trả 503 thay vì chuyển tiếp 409 vì Chat đang đổi mọi lỗi 4xx lạ thành 400, tức là báo người hỏi gửi sai. Index vừa đổi phiên bản là lỗi tạm thời ở phía hệ thống.

Ví dụ hợp lệ và bị từ chối nằm ở `contracts/examples/document-vector-search.v1.json`; test hợp đồng của Retrieval chạy các ví dụ này với cả OpenAPI lẫn DTO. Muốn thêm trường vào phản hồi thì sửa hợp đồng và DTO của Retrieval trước.

Trên nhánh `codex/linh-ready-search`, Document đã có embedding, index và controller nhưng tắt mặc định và chưa chạy với model thật. Nếu một tài liệu đã xuất bản có index thiếu hoặc sai, tìm kiếm bỏ qua riêng tài liệu đó và ghi cảnh báo kèm mã tài liệu. API chỉ trả 503 `RETRIEVAL_UNAVAILABLE` khi không còn tài liệu nào dùng được. API để Chat kiểm tra nguồn còn hiệu lực trước khi trả lời cũng chưa có trong hợp đồng.

## Xử lý tài liệu và chống xử lý trùng

`UPLOADED → QUEUED → PROCESSING → READY` hoặc `FAILED`; xóa đi qua `DELETING → DELETED`. Khi tải lên, máy chủ xác minh MIME, chữ ký tệp, kích thước và mã băm SHA-256; sau đó lưu tệp ở kho riêng tư và tạo tác vụ theo `(documentId, documentVersion)`. Cùng `Idempotency-Key` và cùng nội dung yêu cầu sẽ trả về tài liệu đã tạo; cùng khóa nhưng nội dung khác trả `409`. Tiến trình xử lý hàng đợi đọc lại dữ liệu Document, xác minh tenant, phiên bản và trạng thái; thử lại có giới hạn và không tạo trùng chunk hoặc embedding. PDF dạng ảnh không có lớp văn bản chuyển sang `FAILED` với mã `PDF_TEXT_NOT_FOUND`.

`ingestion_jobs` ghi trạng thái từng phiên bản và số lần thử. `chunks` có ràng buộc duy nhất `(document_id, document_version, chunk_index)`; `embeddings` có ràng buộc duy nhất `(chunk_id, model_version, index_version)`. Dữ liệu thuộc phiên bản cũ không được truy xuất. Khi đổi bộ tách văn bản, cách chia chunk hoặc mô hình embedding, cần lập chỉ mục lại có phiên bản và chỉ kích hoạt một chỉ mục đồng nhất.

## Mã lỗi đề xuất

| Mã | Tình huống |
|---|---|
| `DOCUMENT_FILE_INVALID` | File không phải PDF hợp lệ |
| `DOCUMENT_FILE_TOO_LARGE` | Vượt giới hạn cấu hình |
| `DOCUMENT_IDEMPOTENCY_CONFLICT` | Dùng lại khóa với nội dung khác |
| `DOCUMENT_NOT_FOUND` | Không tồn tại hoặc đã xóa |
| `DOCUMENT_ACCESS_DENIED` | Không có quyền môn học hoặc tài liệu |
| `PDF_TEXT_NOT_FOUND` | PDF dạng ảnh hoặc không có lớp văn bản |
| `ACCESS_DENIED` | Người hỏi không có quyền, dùng riêng cho API tìm kiếm vector |
| `INDEX_VERSION_MISMATCH` | Phiên bản chỉ mục yêu cầu khác phiên bản đang hoạt động (HTTP 409) |
| `RETRIEVAL_UNAVAILABLE` | Không thể kiểm tra quyền hoặc truy xuất index |
| `DOCUMENT_DEPENDENCY_UNAVAILABLE` | Dịch vụ xác minh quyền upload chưa sẵn sàng |

Lỗi kỹ thuật dùng `successful: false`; không diễn giải thành `insufficient_evidence`. Hạn mức, kích thước tệp tối đa, số lần thử lại và `candidateK` tối đa lấy từ cấu hình khi triển khai.

## Cần xác nhận trước khi triển khai

| Người | Quyết định cần chốt |
|---|---|
| Người 2 | Cookie/CSRF qua gateway, thông tin xác thực giữa các service, API kiểm tra quyền môn học, mã lỗi chung, PostgreSQL/pgvector, Redis, kho lưu trữ tệp và hạn mức tải lên. |
| Người 4 | Ảnh chụp tập bằng chứng, `candidateK`, phiên bản chỉ mục đang hoạt động và cách xử lý tài liệu bị xóa trong lúc chat. |
| Người 1 | Cách hiển thị tiến độ/trạng thái, mã lỗi PDF dạng ảnh, thông tin tài liệu và trang trích dẫn. |

Khi chốt mô hình embedding, bản di trú cơ sở dữ liệu phải khai báo số chiều vector cố định và chỉ mục tương ứng. Không chọn mô hình, số chiều, giới hạn tệp hay ngưỡng truy xuất chỉ dựa trên giá trị ví dụ trong sổ tay.

### Cấu hình embedding Qwen3 cho sandbox

Document gửi `Qwen/Qwen3-Embedding-0.6B@97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3` tới `http://127.0.0.1:8090/v1/embeddings`. Chỉ mục `qwen3e-0.6b-1024-v1` dùng 1024 chiều, cosine và vector chuẩn hóa. Phản hồi phải đúng tên deployment, đủ vector hữu hạn và khác vector không. Không công bố READY khi kiểm tra thất bại.

D04 tiếp tục chia văn bản bằng `cl100k_base` với 512 token và phần chồng lặp 64 token. Đây là cách tính kích thước chunk, không thay thế tokenizer Qwen. Worker gửi nguyên văn từng chunk. Document thêm giá trị `document.embedding.query-instruction` và một dấu cách vào đầu câu hỏi sau khi kiểm tra quyền. Cấu hình rỗng mặc định giữ nguyên câu hỏi. Mẫu `.env.example` để trống vì trên split test của synthetic-se v0.2 tiền tố làm nDCG@8 giảm (0,860 so với 0,877) và tăng khoảng 260 ms p95 ([báo cáo F](../reports/2026-12-21/linh-v6-qwen-evaluation.md)). Khi muốn thử, dùng hai dòng sau, trong biến môi trường có thể biểu diễn xuống dòng bằng `\n`.

```text
Instruct: Given a question, retrieve passages that answer the question
Query: <câu hỏi>
```

Không thêm tiền tố lần nữa ở Chat hoặc Retrieval.

Hồ sơ embedding lấy hoàn toàn từ cấu hình, không ghi cứng trong mã. `document.embedding.request-dimensions` (`DOCUMENT_EMBEDDING_REQUEST_DIMENSIONS`, mặc định `true`) quyết định có gửi trường `dimensions` hay không. vLLM phục vụ Qwen3 ở 1024 chiều gốc và từ chối trường này nếu chưa bật Matryoshka, nên mẫu Qwen đặt `false`. Muốn dùng 512 chiều, chạy vLLM với `--hf-overrides '{"is_matryoshka": true}'`, đặt `DIMENSION=512`, `REQUEST_DIMENSIONS=true` và một indexVersion mới. Chunking chấp nhận `cl100k_base` làm thước đo cho mọi model ghim bằng commit đủ 40 ký tự hex và không có tiền tố tài liệu. Retrieval đọc hồ sơ chấp nhận từ `RETRIEVAL_EXPECTED_INDEX_VERSION`, `RETRIEVAL_EXPECTED_EMBEDDING_MODEL_VERSION` và `RETRIEVAL_EXPECTED_EMBEDDING_DIMENSION`, mặc định khớp bản Qwen ở trên; đổi ba giá trị này cùng lúc với Document. Khi thay revision hoặc dimension, tạo indexVersion riêng, lập chỉ mục lại và kiểm tra phạm vi trang, số chunk và số vector trước khi chuyển traffic. Không ghi đè generation cũ.
