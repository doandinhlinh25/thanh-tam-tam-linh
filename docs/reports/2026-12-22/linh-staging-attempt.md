# Kết quả staging riêng ngày 22/12/2026

Nguồn repo `31ac1a539e6d35df92e0a4119590750bffebb399`. Môi trường cục bộ
`linh-staging-20261222` dùng dữ liệu thử, MongoDB replica set và volume riêng.
Chat và Retrieval được build từ baseline trên. Auth, Tenant, Document và S3 dùng
image sẵn có, chưa xác minh được SHA nguồn của các image này. Các cổng chỉ bind
loopback. Các file credential nằm ngoài repo trong thư mục có ACL riêng.

## G1 · MongoDB và Chat

- Principal `tt_chat_app` có đúng một role `readWrite` trên `tt_chat_db`.
  `listDatabases` với `authorizedDatabases=true` chỉ liệt kê `tt_chat_db`.
- Đọc và ghi sang `tt_document_db`, `document_sandbox`, `tenant_sandbox`,
  `auth_sandbox` và `admin` đều bị từ chối mã 13. Tài khoản Document thử trong
  `document_sandbox` cũng bị từ chối đọc `tt_chat_db` với mã 13.
- Migration Chat chạy hai lần bằng principal trên, không lỗi. Chat ở cổng
  25003 trả `/health/live` và `/health/ready` 200. Cấu hình LLM là placeholder
  phục vụ thử Mongo, không có LLM thật và chưa có câu hỏi Chat thành công.
- DB-02 chưa đạt. Sau đổi mật khẩu và khởi động lại Chat với mật khẩu cũ, cổng
  live không lên trong 35 giây. Sau một lần đổi khác, ngắt rồi nối mạng Mongo
  khi Chat vẫn chạy, live và ready đều trả 200 sau 12 giây. Chưa chứng minh
  rằng mọi kết nối Mongo cũ đã được thay bằng kết nối mới trong phép thử này.
  Sau mỗi lần, cập nhật credential mới và xác nhận Chat ready 200 trở lại.

## G2 · Backup và restore

- Tạo Windows Scheduled Task `LinhStagingMongoBackup20261222`, chạy hàng ngày
  lúc 02:00 theo giờ máy. Lần đầu thực thi qua Task Scheduler lúc 17:46:51 +07,
  exit 0. Dữ liệu và script ở thư mục riêng `.cache/linh-staging-20261222`
  thuộc user Windows. Đây là backup đầu tiên của stack thử, không phải bằng
  chứng về quy trình backup trước đó hay lưu trữ ngoài máy.
- Archive `tt_chat_db` 1226 byte, SHA-256
  `1b958c979674d9132d88374c6e6be1b78d2a96764e1c2a23e0ec54d48a46594d`.
  Archive `document_sandbox` 789 byte, SHA-256
  `6f3fb6dc1a663828c5b270735446fe4162b76bddbb704e6576792eb38a4e0bf5`.
- Xác minh hash và restore sang `tt_chat_db_restore` và
  `document_sandbox_restore`, không dùng `--drop`. Thời gian hai lệnh restore
  tổng cộng 1,598 giây, không phải RTO toàn ứng dụng. Tại lúc đối chiếu, cả
  hai cặp database đều khớp số collection, count, tên index và số tenant.
  Chat có 9 collection và Document có 5 collection.
- Tạo principal riêng cho Chat restore, chạy migrate và reconcile trả `[]`.
  Chat restore ở cổng 25005 trả ready 200 với LLM placeholder. Dữ liệu thử
  chưa có hội thoại để xác nhận đọc, chưa restore S3, kiểm outbox hay R1–R6.
  Database và principal restore đang giữ lại để tiếp tục phép thử.

## G3 · Gateway

Kong dùng cấu hình repo và OPA riêng, HTTPS loopback cổng 25443, chứng thư tự
ký được pin khi thử. Bảy đường dẫn nội bộ của E-R1 trả 404. Một request E-R2
không token đến Retrieval cổng 25004 trả 401. Request hợp lệ có service token
nhưng thiếu actor proof trả 403, chưa xác minh log upstream. Retrieval readiness trả 503 vì
chưa có cấu hình token giữa dịch vụ và index hoạt động. Chưa chạy ma trận hai
tenant, upload READY hoặc Chat có citation.

## Quyết định

G1, G2 và G3 đều **No-Go**. Đây là stack thử cục bộ mới, chưa có môi trường
staging và backup định kỳ trước đó được xác nhận. DB-02, S3/outbox, fixture hai
tenant, model, LLM và các phép thử qua Gateway vẫn còn thiếu. Lịch backup hiện
chỉ chạy khi máy và Docker đang hoạt động, chưa có giám sát, mã hóa riêng, lưu
trữ ngoài máy hay chính sách giữ bản. Không dùng lịch này cho production.
