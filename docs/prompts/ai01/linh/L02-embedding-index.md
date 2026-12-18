# L02 · Hoàn thiện embedding và index

Đọc [quy tắc chung](README.md) trước khi làm. Kiểm tra bằng chứng từ L01.

## Đầu vào

Đọc trên nhánh 2026-12-16-d05/discovery cả handoff 2026-12-16-d05-embedding-index.md và báo cáo 2026-12-16-linh-prompt-06.md. So ba commit 8d3314b, 507a3be, b060997 với main mới. Tận dụng migration 002, VersionedVectorStore và VersionedEmbeddingWorker. Không sửa worktree của D05.

## Công việc

Đối chiếu .env.example và application.properties với quota mới. Xác nhận quyết định dùng pgvector, quyền database, model, tokenizer, dimension, normalization, metric và batch. Kiểm tra khóa duy nhất theo chunk, phiên bản tài liệu, model và index. Phối hợp CI01 về Auth scope, giữ kiểm tra bắt buộc.

## Điều kiện bàn giao

Chạy VersionedVectorStoreIntegrationTest, VersionedEmbeddingWorkerIntegrationTest và OpenAiEmbeddingProviderTest. Chứng minh migration, rollback, retry, ghi đồng thời, sai dimension và thiếu audit. Báo riêng 38 fixture từng skip, HTTP giả lập, provider thật và CI. Chưa gửi dữ liệu ra ngoài khi chưa được phép.
