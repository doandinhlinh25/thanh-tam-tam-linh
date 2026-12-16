# D08 — Vector Search API

## Điều kiện bắt đầu

Chỉ sau `APPROVED: D07`. Dùng contract D02 đã được Tâm/Retrieval/Model AI duyệt; mọi thay đổi contract cần quay lại PLAN và xin duyệt trước.

## Thực hiện

Triển khai API nhận raw query và Candidate-K theo contract. Luồng: validate → lấy authenticated security context → authorize hiện hành → tạo query embedding tương thích → vector search với ACL pre-filter → kiểm tra lifecycle/version → sắp xếp/rank ổn định → trả candidate metadata đầy đủ. Candidate gồm tenantId, courseId, chunkId, documentId, documentVersion, documentName, pageFrom, pageTo, text, retrievalScore, rank, indexVersion, embeddingModelVersion.

Cung cấp OpenAPI và JSON request/response mẫu khớp implementation. Định nghĩa empty result, score direction/unit, sort/ties, error codes, deadline, per-dependency timeout và cancellation. Không chọn cosine hay error/timeout cố định nếu chưa duyệt; không trả distance dưới nhãn similarity. Map lỗi dependency an toàn, không rò thông tin nội bộ.

## Tiêu chí/gate

Contract tests khớp OpenAPI, candidate metadata, Candidate-K, ordering/ties, empty results, lỗi, timeout/cancel và ACL. Báo cáo endpoint thực tế, artefact OpenAPI, diff, test, SHA. Kết thúc `D08: PASS` hoặc `BLOCKED/FAIL`; chờ `APPROVED: D08` trước D09.

