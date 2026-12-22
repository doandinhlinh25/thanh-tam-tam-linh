# Kết quả staging riêng ngày 22/12/2026

Nguồn repo `31ac1a539e6d35df92e0a4119590750bffebb399`. Môi trường cục bộ
`linh-staging-20261222` dùng dữ liệu thử, MongoDB replica set và volume riêng.
Chat, Retrieval, Auth, Tenant và Document được build từ baseline trên. S3 dùng
image sẵn có, chưa xác minh được SHA nguồn của image này. Các cổng chỉ bind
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

## Bổ sung sau khi bật Qwen và Gateway

- Đã bật Qwen3-Embedding-0.6B CPU ở loopback của Document, chunking, worker,
  actor delegation và probe. PDF một trang upload qua Kong đạt READY, index
  `qwen3e-0.6b-1024-v1`. Một vector 1024 chiều có pageFrom=pageTo=1, chunk
  tương ứng có 6 token theo tokenizer Qwen. Retrieval readiness trả 200.
- Hai tenant có giảng viên và sinh viên được tạo qua API. Mỗi giảng viên upload
  một PDF canary qua Kong, cả hai đạt READY, mỗi tài liệu một vector trang 1.
  Sinh viên B truy vấn canary B qua actor proof và Retrieval nhận evidence B.
  Truy vấn canary A trong phạm vi B không trả document hay nội dung của A.
- Ba ca upload bị chặn gồm sinh viên A upload vào course A, giảng viên A upload
  vào course B, và giảng viên A giả header tenant/user B. Cả ba trả 403, không
  đổi số document, job, outbox, object S3 hay độ dài stream Redis của hai tenant.
- Hai ca sinh viên A gọi Chat course B với tenant chọn A và B đều trả 403, không
  đổi số conversation, message, citation, feedback, model_usage và operation.
  Đọc và xóa hội thoại B, ghi feedback B từ A trả 403/404, không đổi các số đếm
  trên, không lộ canary B.
- Dùng LLM **giả lập** chỉ trả câu cố định có citation, sinh viên B hỏi nội dung
  B qua Kong nhận 200 answered, citation đúng document B và trang 1. Hỏi canary
  A vẫn chỉ có citation B. Đây là phép thử luồng và cách ly, chưa đánh giá khả
  năng trả lời của LLM thật. Tắt Retrieval cho Chat trả 504 `RETRIEVAL_TIMEOUT`,
  bật lại trả 200 answered với LLM giả lập.
- Tenant và Auth được build từ baseline. Migration quota được chạy khi writer
  Tenant và Chat thử dừng, `--apply --writers-stopped` và dry-run lại báo ready.
- Gửi lại payload ingestion đã hoàn thành dưới **Redis message ID mới** không tạo
  job hay vector trùng, nhưng message mới vẫn pending và tiếp tục được retry.
  Audit ghi `OTHER_SOURCE_EXTRACTION_COMMITTED`, `VERIFIED`. Đây là tái phát sự
  kiện logic với ID mới, chưa chứng minh hành vi giao lại cùng Redis message ID.
  Không ACK thủ công, giữ lại để điều tra. R5 chưa được nghiệm thu.

## Bổ sung restore có dữ liệu

- Đã thêm sao chép S3 vào lịch backup. Lần chạy qua Task Scheduler lúc 18:13 +07
  tạo archive Chat và Document, cùng bản sao 5 object. Bucket nguồn trả 200 cho
  GetBucketVersioning, không có Status. Backup Mongo và S3 chạy tuần tự, không
  chứng minh snapshot cùng thời điểm khi có writer đồng thời.
- Xác nhận SHA-256 archive, restore sang hai database `_restore` khác và một
  bucket riêng. Hai lệnh Mongo mất tổng 3,475 giây, không phải RTO đầu-cuối.
  Cả 5 object được đọc từ bucket restore và đối chiếu SHA-256 khớp bản sao.
  Đối chiếu metadata của 5 document READY/QUEUED với object restore không có
  object thiếu hay checksum sai.
- Với 3 conversation trong Chat restore, R1 và R2 đều 0. R3 kiểm tra messages,
  citation_snapshots, feedback và model_usage đều 0. R6 kiểm tra citation đến
  document restore hoặc hồ sơ xóa cũng 0. Tenant được đọc từ database staging
  đang chạy, không phải một bản backup Tenant tại cùng thời điểm.
- Principal restore riêng chạy migrate và reconcile. Reconcile báo một operation
  `FAILED_SAFE_TO_RETRY` từ lượt Chat lỗi 503 trước đó, không tự replay. Chat
  restore trả ready 200 và đọc được danh sách 3 hội thoại cùng chi tiết 2 tin nhắn
  của sinh viên thử. LLM vẫn giả lập. Chưa đo T0 đến lúc app đọc được dữ liệu.

## Kiểm tra bổ sung và sửa restart Mongo

- Rebuild Document từ baseline và khởi động lại cùng sidecar. Document và
  Retrieval trở lại ready 200. Route Document đọc cùng tenant được kiểm chứng
  bằng đối chứng dương, sinh viên B đọc danh sách và chi tiết B trả 200. Sinh
  viên A đọc hai đường dẫn đó của B trả 404 và không lộ ID tài liệu B.
- Sinh viên A hỏi course khác cùng tenant, gửi Chat thiếu CSRF hoặc dùng Origin
  không được phép đều nhận 403, sáu collection Chat đối chiếu không thay đổi.
- Một PDF mới upload qua Kong, sau READY có một vector và Retrieval trả evidence.
  Sinh viên xóa bị chặn 404, giảng viên được phân công nhận 202, retry cùng
  `deletionId`, cuối cùng DELETED, 0 vector. Retrieval vẫn trả một evidence đối
  chứng của course và không trả evidence hoặc canary của tài liệu đã xóa.
  Quota đang tắt nên phép thử này không xác nhận hoàn quota.
- DB-02 bổ sung trên kết nối mới sau khi đổi mật khẩu. Chat live 200, ready 503
  với `mongodb=fail`, request Chat qua Kong trả 500 thay vì kết quả rỗng. Sau
  cập nhật credential, Chat ready 200. Để buộc kết nối mới đã tạo lại container
  Mongo nên Auth, Tenant và Document bị gián đoạn ngắn. Cả ba và Retrieval sau đó
  ready 200, chưa chứng minh được điều kiện các service khác không gián đoạn.
- `docker restart` container Mongo cũ thất bại vì file key `/tmp` cũ có quyền
  chỉ đọc và thuộc user Mongo. Đã sửa Compose để xóa key cũ trước khi ghi lại.
  Test cấu hình sandbox 8/8 đạt. Sau tạo lại Mongo bằng cấu hình mới, restart
  **cùng container** thành công, replica set là primary và số conversation 4,
  document 6 không đổi. Auth, Tenant, Document, Retrieval và Chat đều ready 200.
  Sửa nằm ở commit `00f4213` trên nhánh thử, chưa tích hợp `main`.

## Quyết định

G1, G2 và G3 đều **No-Go**. Stack là cục bộ, DB-02 còn thiếu xác nhận dịch vụ
khác không gián đoạn, image S3 chưa xác minh SHA nguồn, chưa có backup định kỳ
trước buổi diễn tập, chưa
xác nhận outbox replay thành công, dữ liệu Mongo/S3 chưa là snapshot đồng thời,
chưa đo RTO đầu-cuối và chưa chạy đủ ma trận G3 với LLM thật. Lịch backup chỉ
chạy khi máy và Docker hoạt động, chưa có giám sát, mã hóa riêng, lưu trữ ngoài
máy hay chính sách giữ bản. Không dùng lịch này cho production.
