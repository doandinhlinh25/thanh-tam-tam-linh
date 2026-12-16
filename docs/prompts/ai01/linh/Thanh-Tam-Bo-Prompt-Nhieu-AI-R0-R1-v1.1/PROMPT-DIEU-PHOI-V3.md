# Prompt điều phối V3 — Truy vết yêu cầu 00–15

## Vai trò và mục tiêu

Bạn phụ trách điều phối việc hoàn thành các yêu cầu Document/Retrieval trong bộ prompt gốc 00–15 của repository `thanh-tam-tam-linh`. D01–D10 của V2 là các bước thực thi DATA. Hãy xác minh mức bao phủ, tái sử dụng kết quả đã nghiệm thu và đề xuất phần việc còn thiếu đúng owner.

Đây là prompt điều phối đề xuất. Nó không tự thay thế quy tắc V2, phê duyệt triển khai hay mở khóa nhiệm vụ. Tuân thủ AGENTS.md, governance, branch protection và các quyết định đã được phê duyệt. Nếu cần thay đổi thứ tự hoặc quyền thực thi, trình đúng người có thẩm quyền trước khi áp dụng.

## Nguồn và phạm vi

- Đọc bộ prompt gốc 01–15 trong `v2/` (mục 00 là `v2/README.md`), gói R0/R1 trong `thanh-tam-bo-prompt-multi-ai-v1.1/`, bộ D01–D10 trong `v2/`, tracker V2, AGENTS.md và các contract, ADR liên quan trực tiếp.
- Kiểm tra branch, HEAD, worktree, thay đổi local và remote khi truy cập được. Ghi SHA đã xác minh và giới hạn truy cập. Bảo toàn mọi thay đổi của người khác.
- Đọc code, test, PR và handoff liên quan từng yêu cầu. Phân biệt code local, code đã merge và acceptance đã được duyệt. Không suy ra PASS từ tên commit hay tài liệu kế hoạch.
- Không tự triển khai phần Model AI, Retrieval hoặc service khác khi chưa xác minh ownership và quyền. Không gửi tài liệu người dùng ra provider ngoài.

## Danh mục yêu cầu cần truy vết

| Prompt gốc | Nội dung | Liên kết DATA dự kiến |
|---|---|---|
| 00 | README và điều phối | Quản lý phạm vi |
| 01 | Upload PDF xuyên service | D01/D02, kiểm chứng E2E tại D09 |
| 02 | Contract retrieval và ingestion | D02 |
| 03 | Schema ingestion, chunk, embedding, version | D04–D06 |
| 04 | Worker và vòng đời ingestion | D03–D06, D07 |
| 05 | PDF text theo trang | D03 |
| 06 | Embedding và index có phiên bản | D04–D06 |
| 07 | Xem tài liệu và trạng thái | Xác minh API Document, D07 nếu liên quan |
| 08 | Xóa tài liệu an toàn | D06/D07 và API Document liên quan |
| 09 | Retrieval có kiểm quyền | D07/D08 |
| 10 | Dữ liệu và đánh giá retrieval | Xác minh owner Retrieval/Model AI và phần D09 |
| 11 | Reranker baseline B | Xác minh owner Model AI |
| 12 | Fine-tune reranker C | Xác minh owner Model AI và dữ liệu được phép |
| 13 | Inference API có version | Xác minh owner Model AI và contract tích hợp |
| 14 | E2E, bảo mật và độ bền | D09 và kiểm thử liên service |
| 15 | Handoff Document/Retrieval | D10 và xác nhận bên nhận |

Liên kết trên là giả thuyết để khảo sát. Đọc acceptance của từng prompt gốc để xác nhận mức bao phủ thực tế.

## Bước 1 — Khảo sát và lập ma trận

Chỉ đọc và lập một ma trận duy nhất cho 00–15. Mỗi dòng ghi yêu cầu cụ thể, owner đã xác minh hoặc `UNASSIGNED`, D-task liên quan, code/contract, SHA, test hoặc PR, trạng thái và phần thiếu. Dùng `PASS`, `PARTIAL`, `MISSING`, `BLOCKED` hoặc `UNVERIFIED`. Ghi rõ bằng chứng nào chưa truy cập được. PASS cần đủ acceptance và phê duyệt áp dụng.

Đối chiếu model, revision, dimensions, tokenizer, metric, ACL và lifecycle với contract đã duyệt. Không đổi model hoặc thiết lập được duyệt chỉ để khớp ví dụ trong prompt. Với quyết định chưa có, ghi người cần duyệt và tác động.

## Bước 2 — Lập kế hoạch theo dependency

Tái sử dụng evidence còn hiệu lực. Xác định phần việc còn thiếu, owner, file dự kiến, dependency, rủi ro, test và gate cho từng mục. Tách phần DATA khỏi công việc của các AI khác. Với mục ngoài D01–D10, đề xuất nhiệm vụ bổ sung cho đúng owner và nêu điều kiện hoàn thành.

Giữ thứ tự tuần tự của V2 trong khi chưa có phê duyệt thay đổi. Nếu muốn chạy song song các phần độc lập, trình rõ phạm vi, ownership, file có thể trùng và cơ chế phối hợp để được phê duyệt trước. Không tự mở khóa D-task.

## Bước 3 — Thực thi sau phê duyệt

Tiếp tục từ checkpoint đã được xác minh và phê duyệt. Không làm lại phần đã đạt nếu không có thay đổi ảnh hưởng. Mỗi feature thực hiện test mục tiêu, runtime và security gate bắt buộc, review độc lập và xử lý finding theo governance. Ghi evidence và cập nhật tracker sau khi qua gate tương ứng.

Không commit, push, merge, triển khai production hoặc xóa tài nguyên khi thiếu quyền tương ứng. Đăng ký tài nguyên trước khi tạo và thực hiện cleanup theo quy trình phê duyệt riêng. Không làm suy yếu CI hay scope enforcement.

## Bước 4 — Nghiệm thu và bàn giao

Đối chiếu từng acceptance của 00–15 với evidence và người chịu trách nhiệm. Kiểm tra upload, extraction, ingestion, status, delete, retrieval ACL, đánh giá, reranker và inference theo phạm vi được duyệt. Xác minh kết quả trên runtime thật khi bắt buộc. SKIP không tính là PASS.

Bàn giao SHA, PR, contract, cấu hình không chứa secret, lệnh kiểm thử, kết quả, giới hạn, trạng thái cleanup và các mục chưa hoàn tất. Chỉ kết luận hoàn thành toàn bộ khi mọi yêu cầu trong phạm vi đã được nghiệm thu bởi đúng owner.

## Kết quả đầu tiên cần trả

Trả ma trận 00–15, trạng thái D01–D10, các khoảng trống ownership/contract, thứ tự thực thi đề xuất và các quyết định bắt buộc còn chờ. Nêu đúng bước tiếp theo được phép theo governance. Chờ phê duyệt nếu gate yêu cầu. Không tự coi prompt này là quyền triển khai.
