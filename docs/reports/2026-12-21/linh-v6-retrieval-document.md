# Phần E — Chat, Retrieval A và Document với Qwen3

Nhánh `codex/linh-v6-qwen3` từ `4b72dd6`. Đã xác minh E2 và E3 trên loopback. E1 còn chờ Linh và Tam chốt giao thức probe. Chưa mở readiness mặc định và chưa nghiệm thu production.

## E1. Kiểm tra chỉ mục

Retrieval hỗ trợ `create_app(document_index_probe=...)` với callback bất đồng bộ đáng tin cậy trả về `DocumentIndex`. Khi dùng callback này, readiness và mỗi truy vấn phải kiểm tra lại các giá trị sau. Phần kiểm tra nằm trong ngân sách thời gian hiện có của Document.

| Thuộc tính nội bộ | Giá trị cần khớp |
| --- | --- |
| index_version | qwen3e-0.6b-1024-v1 |
| model_version | Qwen/Qwen3-Embedding-0.6B@97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3 |
| dimension | 1024 |
| acl_before_top_k | true |
| ready | true |

Thiếu dữ liệu, lệch profile, ACL không bảo đảm, lỗi hoặc quá hạn sẽ đóng readiness. Client gửi expectedIndexVersion trong vector-search, kiểm tra lại indexVersion và embeddingModelVersion trước khi nhận kết quả. Không ghép probe này với callback boolean hoặc provider tùy chỉnh. Entry point mặc định vẫn trả 503 khi chỉ có URL và token.

**Cần Linh và Tam chốt** đường dẫn và phương thức nội bộ, xác thực service, cấu trúc phản hồi, cách xác định sẵn sàng khi index trống hoặc model ngừng hoạt động và mã lỗi. Đề xuất dùng năm thuộc tính trên trong envelope của Document, kiểm tra thời gian thực và không trả dữ liệu tài liệu. Đây là đề xuất, chưa có route mới. Sau khi duyệt cần thêm contract, handler Document, client probe có timeout và kiểm thử lại với probe mạng thật. Không dùng upload health hoặc snapshot cố định để cấp traffic.

## E2 và E3. Kiểm thử

Java tạo PDF tổng hợp một trang, trích xuất qua PDFBox, lập chỉ mục với Qwen3 thật và xác nhận READY trong MongoDB. Tomcat dùng cổng ngẫu nhiên trên 127.0.0.1, chạy VectorSearchController và CourseVectorSearch thật. Pytest khởi động Retrieval bằng Uvicorn và gọi pipeline Chat ở tiến trình riêng. Auth, Tenant, LLM và kho đối tượng được mô phỏng. Fixture lấy index, model và dimension từ generation và vector đã lưu, giả lập hai cờ sẵn sàng và ACL. Chưa chạy Kong hoặc toàn bộ ứng dụng Document.

| Ca | Kết quả |
| --- | --- |
| Hỏi đáp trên PDF | PASS. Đúng tài liệu, chunk, version 1, trang 1, evidence ID và index |
| Thu hồi ở lần kiểm tra thứ hai của Retrieval | PASS. Chat 403, không trả bằng chứng, 0 lần gọi LLM |
| Thu hồi ở lần kiểm tra thứ hai của Document | PASS. Chat 403, không trả bằng chứng, 0 lần gọi LLM |
| Gửi phiên bản cũ tới Document | PASS. HTTP 409 thành lỗi 503 INDEX_VERSION_MISMATCH tại client Retrieval |
| Đổi index sau probe | PASS. Controller thứ hai chạy profile khác để mô phỏng đổi index. Chat 503 RETRIEVAL_SERVICE_UNAVAILABLE, 0 lần gọi LLM |

## Tái hiện

Chuẩn bị vLLM và MongoDB tạm theo [runbook Qwen3](linh-v6-qwen3.md). Chạy smoke trước để làm nóng CPU. Cần môi trường Python `services/retrieval-service/.venv` có các phụ thuộc test Retrieval và Chat. Từ thư mục gốc chạy PowerShell sau.

```powershell
Set-Location services/document-service
$env:DOCUMENT_PAGES_TEST_MONGODB_URI='mongodb://127.0.0.1:27166/d03_pages_fixture?directConnection=true'
$env:DOCUMENT_QWEN_IT='true'
$env:DOCUMENT_CHAT_FLOW_IT='true'
.\mvnw.cmd -q "-Dtest=QwenReadyIT#servesPublishedPdfToRetrieval" test
```

JUnit gọi `tests/e2e/test_chat_retrieval_document_flow.py -k live_document` trong thư mục Retrieval. 5 PASS, 10 ca thường nằm ngoài bộ lọc. Chạy toàn bộ `python -m pytest -q tests` từ môi trường Retrieval có 1.011 PASS và 5 SKIP do không có fixture Java, cả 5 đã chạy ở trên. Ruff PASS trên app và test thay đổi. Hồi quy Document theo runbook có 51 PASS và 2 SKIP, gồm luồng Chat đã chạy riêng và ca tắt model không chạy lại ở phần E. Auth scope trên diff PASS, Node 6 PASS và 10 SKIP trên Windows.

## Lịch sử thay đổi và kiểm tra

| Cha → commit | Phạm vi |
| --- | --- |
| 4b72dd6 → 006b49a → 43f8bf6 | document_provider.py, document_client.py, main.py, test_retrieval_app_flow.py và pin. 145 test adapter, contract và tích hợp qua |
| 43f8bf6 → b965f23 → 9870fb5 | CommittedChunkReaderIntegrationTest.java, QwenReadyIT.java, DocumentFlowFixture.java, test_chat_retrieval_document_flow.py và pin. 4 ca thật qua |
| 9870fb5 → c45eb34 → a563c7a | DocumentFlowFixture.java, test_chat_retrieval_document_flow.py và pin. Cả 5 ca thật qua |

Các commit pin chỉ thay check-auth-scope.sh và auth-features.yml. Dùng `git show --name-only <SHA>` để tra đường dẫn đầy đủ. Review độc lập đồng ý push riêng sau khi cập nhật pin và kiểm tra scope.
