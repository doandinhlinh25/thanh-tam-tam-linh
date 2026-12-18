# Linh · Document và Retrieval

Bắt đầu với [L01](L01-contract.md). Gửi cho trợ lý câu sau và thay đường dẫn khi chuyển việc.

> Thực hiện docs/prompts/ai01/linh/L01-contract.md theo quy tắc chung trong README cùng thư mục. Tiếp tục qua các giai đoạn đã được phép, ghi bằng chứng và chỉ dừng phần thiếu quyết định hoặc phụ thuộc bắt buộc.

## MVP

| Prompt | Cần kết quả | Mã cũ |
|---|---|---|
| [L01 · Chốt hợp đồng Document và Retrieval](L01-contract.md) | Bắt đầu | 02, D01–02 |
| [L02 · Hoàn thiện embedding và index](L02-embedding-index.md) | L01 | 03, 06, D05–06 |
| [L03 · Đưa tài liệu đến READY](L03-ingestion.md) | L02 | 03–05, 07, D03–05 |
| [L04 · Xóa tài liệu và thu hồi quyền](L04-delete-acl.md) | L03 | 08, D07 |
| [L05 · Tìm kiếm vector trong Document](L05-vector-search.md) | L01, L02, L03, L04 | 09, D08 |
| [L06 · Kết nối Retrieval với Document](L06-retrieval.md) | L05 | 09, D08 |
| [L07 · Kiểm thử toàn luồng và phân quyền](L07-e2e.md) | L06 | 01, 14, D09 |
| [L08 · Đánh giá dense retrieval A](L08-evaluation.md) | L06 | 10, D09 |
| [L09 · Bàn giao MVP](L09-handoff.md) | L07, L08 | 15, D10 |

L07 và L08 đều cần L06. L09 cần cả hai báo cáo. Dùng handoff của từng việc để xác định tiến độ.

## Sau MVP

Chỉ chạy khi phạm vi nghiên cứu được duyệt. Không dùng kết quả của một mô hình để thay cho kết quả của mô hình khác.

| Prompt | Cần kết quả | Mã cũ |
|---|---|---|
| [H11 · Đánh giá reranker B ngoại tuyến](H11-baseline-b.md) | L08, L09 | 11 |
| [H12 · Chốt biến thể C và đánh giá](H12-training.md) | H11 | 12 |
| [H13 · Phục vụ mô hình đã chọn](H13-inference.md) | H12 | 13 |

## Quy tắc chung

1. Đọc [AGENTS.md](../../../../AGENTS.md), [workflow](../../../workflow/README.md), [phân công Linh](../../../documents/assignments/03-document-retrieval-Linh.md) và [ADR 0001](../../../architecture/adr/0001-standalone-retrieval-service.md). Xác minh SHA local, main và đầu ra của các bước phụ thuộc. Nếu đã đủ bằng chứng, ghi nhận và bỏ qua việc viết lại.
2. Chỉ sửa trong phạm vi được giao. Document sở hữu dữ liệu, ACL và index. Tenant xác minh quyền, Retrieval điều phối tìm kiếm, Chat dùng evidence. Khi thiếu đầu vào, ghi phần bị chặn, người phụ trách và bằng chứng cần nhận. Không tự chấp thuận thay chủ sở hữu.
3. Tài liệu hóa mọi lớp và hàm public, dùng Javadoc cho Java. Đưa giá trị nghiệp vụ vào cấu hình hoặc hằng có tên. Không khai báo biến trong vòng lặp. Hàm validation trong service trả boolean.
4. Chạy kiểm tra đúng stack khi được phép. Không gửi tài liệu thật ra ngoài, ghi secret hay thay đổi dữ liệu thật. Giữ nguyên phần việc của người khác. Thực hiện thao tác Git theo quyền đã cấp.
5. Handoff ghi SHA, thay đổi, lệnh, kết quả PASS/FAIL/SKIP, bằng chứng, giới hạn và bước tiếp. Chọn DONE, PARTIAL hoặc BLOCKED theo kết quả thực tế. Chỉ chuyển phần phụ thuộc khi đầu vào đã đạt.

## Mốc đối chiếu 18/12/2026

Trên main tại b9139ef, D03 và D04 đã merge qua #51 và #54. Không giao lại extraction hay chunking. Hồi quy còn ở L03 và L07. D05 tại b060997 là ứng viên local cần đánh giá ở L02. Xem [bảng đối chiếu](../../../reports/2026-12-18/2026-12-18-linh-cleanup-scout.md).

Bộ R0/R1 dùng cho nhiều người đã rời danh sách công việc Linh. Các trích dẫn lịch sử trong báo cáo cũ dùng [bản Git 1975fa0](https://github.com/doandinhlinh25/thanh-tam-tam-linh/tree/1975fa0837376365d0e71b0824cbdaafed600fbe/docs/prompts/ai01/linh). [BRD V4](Thanh-Tam-Bo-Prompt-Nhieu-AI-R0-R1-v1.1/thanh-tam-bo-prompt-multi-ai-v1.1/reference/Thanh-Tam-Tai-Lieu-Tong-Hop-BRD-Kien-Truc-V4.md) mô tả kiến trúc đích.
