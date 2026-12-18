# L01 · Chốt hợp đồng Document và Retrieval

Đọc [quy tắc chung](README.md) trước khi làm. Đây là bước đầu tiên.

## Đầu vào

Đối chiếu contracts/openapi/{document.v1,retrieval.v1,retrieval-evidence,actor-delegation.v1}.yaml, sự kiện document-ingest-requested.v1 và app/clients/document_client.py của Retrieval. So với controller Java và route Python trên cùng SHA. Phân biệt API Chat gọi Retrieval với đề xuất POST /internal/v1/documents/vector-search do Document phục vụ.

## Công việc

Lập bảng trường và ví dụ JSON cho actor đã xác thực, service credential, request ID, tenant/course, K, timeout, thứ tự khi bằng điểm, trang, snippet, ID và version. Chốt chủ thể tạo evidence ID, cách báo sai index, mất quyền, mất phụ thuộc và tập rỗng với Tenant, Retrieval và Chat.

## Điều kiện bàn giao

Bàn giao diff OpenAPI cùng ví dụ hợp lệ và bị từ chối, đối chiếu serialization hai phía. Ghi quyết định chưa được xác nhận, không tự mở endpoint.
