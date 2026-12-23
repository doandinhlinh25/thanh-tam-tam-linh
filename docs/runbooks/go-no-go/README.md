# Go/No-Go: ba điều kiện hạ tầng trước khi đưa Chat lên môi trường công khai

Chủ tài liệu: Chat/AI owner (Người 04). Người thực hiện: DevOps/QA hoặc DBA có quyền vào MongoDB, kho backup và staging.
Nguồn yêu cầu: `docs/architecture/document.pdf` §20.2 (DB-01, DB-02, TEN-01, TEN-02, RAG-01, RAG-05, OPS-01), §25 (DevOps/QA) và §26.
Liên quan: [runbook chat-service](../chat-service.md) §2, §5, §8.

Thư mục này chỉ là tài liệu. Không có file nào ở đây thay đổi hạ tầng. Mọi lệnh phải do người có quyền chạy trên đúng môi trường được ghi trong từng bước.

| # | Điều kiện | Tài liệu chi tiết | Trạng thái kiểm tra tại `main` 31ac1a5 |
| --- | --- | --- | --- |
| G1 | MongoDB user riêng cho Chat (`tt_chat_app`), chỉ `readWrite` trên `tt_chat_db`, có test âm chạy thật | [01-mongo-chat-principal.md](01-mongo-chat-principal.md) | Code và test có sẵn. Chưa có bằng chứng trên staging/production. |
| G2 | Diễn tập restore trên staging và đối soát dữ liệu giữa các service | [02-restore-drill.md](02-restore-drill.md) | Chưa chạy lần nào (runbook chat §5 ghi rõ). |
| G3 | E2E với hai tenant thật, chứng minh tenant A không thấy dữ liệu tenant B | [03-e2e-two-tenants.md](03-e2e-two-tenants.md) | Chưa có bằng chứng E2E staging. Xem điều kiện cần xác minh bên dưới. |

## Quy tắc quyết định

- **Go** chỉ khi cả G1, G2, G3 đều PASS, mỗi điều kiện có đủ bằng chứng trong bảng ký duyệt, và không có ca nào ở trạng thái FAIL hoặc chưa chạy.
- **No-Go** nếu bất kỳ ca bắt buộc nào FAIL, chưa chạy, hoặc chạy trên môi trường khác với môi trường được ghi (ví dụ chạy G2 trên máy cá nhân thay vì staging).
- Ca được đánh dấu "N/A có điều kiện" chỉ được chấp nhận khi người duyệt ký tên kèm lý do và ngày hết hạn. Hiện tại không có ca nào được miễn sẵn.
- Ghi kết quả là PASS/FAIL theo đúng tiêu chí trong từng file. Không ghi "PASS một phần".

## Điều kiện cần xác minh trên staging

Ở baseline `31ac1a5`, cấu hình Kong đã khai báo route Chat hỏi đáp, hội thoại
và feedback. Document có endpoint nội bộ `vector-search` và `index-status`.
Cần xác nhận cấu hình đó đã triển khai, index và model sẵn sàng, rồi chạy đủ G3
qua Gateway. Có mã trong repo chưa chứng minh staging hoạt động.

Chưa có bằng chứng G1 và G2 trên môi trường yêu cầu. Kết quả cục bộ và các
phụ thuộc còn thiếu được ghi trong [biên bản](../../reports/2026-12-22/linh-go-no-go-followup.md).
F1 về phản hồi từ chối của model vẫn cần đối chiếu với runbook Chat và kiểm tra
trên model triển khai trước khi kết luận đã xử lý.

## Thư mục bằng chứng

Lưu bằng chứng ở kho nội bộ của nhóm (không commit vào repo nếu có dữ liệu thật hoặc secret). Đề xuất cấu trúc:

```
go-no-go-<YYYY-MM-DD>/
  G1-mongo-principal/   roles.json, negative-tests.txt, pytest.txt, readiness.txt
  G2-restore/           source-counts.json, restore-counts.json, sha256.txt, timings.txt, reconcile.txt
  G3-e2e/               fixture-ids.json (không có mật khẩu/cookie), results.tsv, db-snapshots-before-after.json
```

Trước khi chia sẻ: xóa connection string, mật khẩu, cookie `tokenAdmin`, CSRF token và nội dung câu hỏi/câu trả lời của người dùng thật.

## Bảng ký duyệt

| Điều kiện | Môi trường | Ngày chạy | Người chạy | Kết quả | Link bằng chứng | Người duyệt |
| --- | --- | --- | --- | --- | --- | --- |
| G1 trên staging | | | | | | |
| G1 trên production | | | | | | |
| G2 restore `tt_chat_db` | staging | | | | | |
| G2 restore `tt_document_db` + S3 (OPS-01) | staging | | | | | |
| G3 E2E hai tenant | staging | | | | | |
| **Quyết định cuối** | | | | Go / No-Go | | |
