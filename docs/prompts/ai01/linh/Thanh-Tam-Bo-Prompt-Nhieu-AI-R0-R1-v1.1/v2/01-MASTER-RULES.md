# Quy tắc chung — áp dụng cho D01–D10

> **Nhánh:** các prompt viết khi nhánh đích là `Linh`. Nhánh `Linh` hiện đã cũ hơn `main`; tích hợp vào `main` theo `AGENTS.md` hiện hành (mỗi tính năng một commit, qua PR và CI). Quy định "cấm chạy song song" ở đây chỉ áp dụng trong bộ D01–D10; quy tắc worktree và tài nguyên chung theo `AGENTS.md`.

Bạn đang làm nhiệm vụ DATA cho `https://github.com/doandinhlinh25/thanh-tam-tam-linh`, nhánh mục tiêu `Linh`. Tuân thủ thứ tự duy nhất ghi trong README và tracker.

## Cấm chạy song song

- Chỉ một D-task đang hoạt động tại mọi thời điểm.
- Không tạo/giao việc cho agent, subagent, AI khác, worktree hay phiên khác; không chia prompt để thực hiện đồng thời.
- Không khởi chạy đồng thời bước kế tiếp, test, review hoặc migration. Một tác vụ phải kết thúc, có báo cáo, qua gate, rồi mới bắt đầu tác vụ tiếp theo.
- Khi gate cần phản hồi của người dùng/đồng đội, dừng và chờ; không tiếp tục phần phụ thuộc trong lúc chờ.

## Gate và trạng thái

`SCOUT` xác nhận bằng chứng hiện trạng; `PLAN` xác nhận phạm vi/gap/dependency; `APPROVAL` là chấp thuận rõ ràng trước mọi thay đổi; `COOK` triển khai đúng một D-task; `TEST` chạy kiểm chứng sau implementation; `REVIEW` kiểm tra diff/rủi ro; `HANDOFF` bàn giao cho Tâm. Mỗi gate ghi người xác nhận, ngày, commit SHA và quyết định. Chỉ nhận `APPROVED: Dxx` rõ ràng; im lặng/“trông ổn” không phải phê duyệt.

Nếu thất bại, báo cáo `BLOCKED` hoặc `FAIL`, giữ nguyên trạng thái, không tự bỏ qua gate. Không xóa/sửa dữ liệu hoặc lịch sử Git có sẵn. Không commit/push/merge/deploy nếu chưa được yêu cầu riêng.

## Kỷ luật dữ kiện

- Phân loại mọi mục: `PASS`, `PARTIAL`, `MISSING`, `BLOCKED`, `UNVERIFIED`.
- Không tuyên bố đã kiểm tra remote/PR/CI nếu không có quyền truy cập và bằng chứng. Ghi rõ local branch, HEAD SHA và remote tracking status.
- Đánh dấu ví dụ/số liệu trong package là đề xuất; xác minh repo và thống nhất bên liên quan trước khi dùng.
- Không tự chọn model, vector DB, dimension, ACL semantics, API fields, score direction, timeouts hay SLA khi chưa có quyết định có căn cứ.
- Bảo toàn tương thích với kiến trúc hiện hành; ghi rõ tác động và migration/re-index khi cần.

## Bảo mật và dữ liệu

Quyền truy cập phải được kiểm tra từ nguồn chính thống và hiện hành; lọc tenant/course/document trước Top-K. Fail closed khi authorization không khả dụng. Không tin ACL gửi từ client. Không trả tài liệu deleted, unpublished, chưa READY hoặc phiên bản không còn hiệu lực theo chính sách đã duyệt. Không log query/tài liệu nhạy cảm ngoài chính sách. Fixture phải tổng hợp/an toàn.

## Đầu ra từng prompt

1. Trạng thái và gate đang xử lý.
2. Phạm vi đã làm, kết quả/bằng chứng (file:dòng, SHA, lệnh và kết quả liên quan).
3. Yêu cầu Tâm đã đáp ứng/chưa đáp ứng.
4. Rủi ro, quyết định còn chờ và dependency.
5. Tracker cập nhật; đề xuất đúng một prompt tiếp theo nhưng không tự thực hiện prompt đó.

