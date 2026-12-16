# D01 — SCOUT hiện trạng DATA (chỉ đọc)

> **Nhánh:** các prompt viết khi nhánh đích là `Linh`. Nhánh `Linh` hiện đã cũ hơn `main`; tích hợp vào `main` theo `AGENTS.md` hiện hành (mỗi tính năng một commit, qua PR và CI).

## Nhiệm vụ

Rà soát hiện trạng repo `https://github.com/doandinhlinh25/thanh-tam-tam-linh` trên nhánh `Linh`, xác minh từng yêu cầu của Tâm bằng chứng cứ. Đây là bước đầu tiên duy nhất. Trong D01 chỉ đọc: **không sửa code/tài liệu/cấu hình, không cài dependency, không tạo file trong repo, không commit/push/merge**. Không dùng agent hoặc phiên song song.

## Khảo sát

Ghi branch, HEAD SHA, working tree state và khả năng xác minh remote. Tìm kiếm kiến trúc và implementation hiện có về document service/storage, extraction, chunking/page metadata, embedding provider/model, vector DB/index, search API/OpenAPI, auth/tenant/course/document ACL, lifecycle/version, contract/integration/security tests và PDF fixture. Đọc tests/CI liên quan. Chỉ nêu điều quan sát được; ghi rõ phần không truy cập được.

Đối chiếu các yêu cầu của Tâm:

1. Branch/commit mới nhất.
2. OpenAPI Vector Search.
3. Request/response JSON.
4. Embedding model/version/dimension.
5. Vector DB/index config.
6. ACL pre-filter tenant/course/document và quyền hiện hành.
7. READY/published/deleted/document version.
8. Score direction/ranking/ties.
9. Error codes/timeout/cancellation.
10. Provider contract tests và PDF integration fixture.
11. Pipeline extraction → chunking → embedding → indexing.
12. Đủ metadata candidate: tenantId, courseId, chunkId, documentId, documentVersion, documentName, pageFrom, pageTo, text, retrievalScore, rank, indexVersion, embeddingModelVersion.

## Đầu ra

Tạo báo cáo trong câu trả lời, không tạo/sửa tệp repo: (a) SCOUT REPORT có file:dòng/SHA; (b) GAP ANALYSIS với trạng thái `PASS/PARTIAL/MISSING/BLOCKED/UNVERIFIED`; (c) dependency map DATA/Auth/Tenant/Document/Retrieval/Model AI; (d) backlog đề xuất có ưu tiên và acceptance criteria; (e) điểm cần Tâm/đồng đội quyết định. Phân biệt đề xuất với fact. Cập nhật tracker chỉ khi được phép sửa artefact bên ngoài repo; nếu không, trả nội dung tracker dạng patch để người dùng áp dụng.

## Gate SCOUT

Kết thúc ở `SCOUT: READY FOR D02` hoặc `SCOUT: BLOCKED`. Không tự chuyển sang D02. Chờ người dùng/phụ trách xác nhận `APPROVED: D01`.

