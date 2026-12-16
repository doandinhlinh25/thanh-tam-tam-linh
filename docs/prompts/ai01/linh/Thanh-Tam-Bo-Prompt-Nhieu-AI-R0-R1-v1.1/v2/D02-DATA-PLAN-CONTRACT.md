# D02 — PLAN và Data Contract

> **Ghi chú trạng thái (16/12/2026):** [ADR 0001](../../../../../architecture/adr/0001-standalone-retrieval-service.md) đề xuất route provider của Document là `POST /internal/v1/documents/vector-search`, khác với ví dụ `/internal/v1/vector-search` bên dưới; route chính thức phải được Document và Retrieval chốt.

## Điều kiện bắt đầu

Chỉ bắt đầu sau `APPROVED: D01`. Đọc báo cáo D01 và xác minh SHA hiện hành. Không sửa implementation. Chỉ một nhiệm vụ/AI thực hiện.

## Công việc

Chuyển gap đã xác minh thành plan thứ tự, phạm vi DATA, dependency, rủi ro, file dự kiến tác động và tiêu chí nghiệm thu từng D03–D10. Phân định với Model AI (model/query-document encoding), Retrieval (candidate consumption/reranking), Auth/Tenant/Document (nguồn quyền và lifecycle). Không nhận trách nhiệm ngoài DATA nếu chưa thống nhất.

Soạn contract để Tâm, Retrieval và Model AI duyệt: endpoint/method/auth context; raw query và Candidate-K; filter course/document nếu có; schema response và toàn bộ candidate metadata; empty result; score unit/direction, sorting/rank/tie; error schema/codes; deadlines, per-dependency timeouts, cancellation; versioning/compatibility; embedding model/version/dimension/normalization/metric; ACL semantics; READY/published/deleted/current-version rules; provider contract tests/fixture. OpenAPI/JSON có thể là bản đề xuất, phải ghi `DRAFT — NOT APPROVED` cho đến khi có xác nhận.

Endpoint `POST /internal/v1/vector-search`, cosine similarity cao hơn tốt, chunkId làm tie-breaker, chunk size 512/overlap 64, mã lỗi và các ví dụ có trong package chỉ để gợi ý. Xác minh với repo và bên liên quan; không biến thành quyết định mặc định.

## Đầu ra và gate PLAN

Trả (1) plan theo dependency, (2) decision log gồm câu hỏi/người quyết định/ảnh hưởng, (3) bản contract/OpenAPI/JSON draft, (4) acceptance criteria, (5) phạm vi file dự kiến, (6) điều kiện test/review/handoff. Kết thúc `PLAN: READY FOR APPROVAL` hoặc `PLAN: BLOCKED`. Không triển khai. Chờ `APPROVED: D02` và phê duyệt triển khai riêng, rõ phạm vi, trước D03.

