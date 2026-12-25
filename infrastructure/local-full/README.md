# Chạy toàn bộ hệ thống trên máy phát triển

Gồm web, gateway (Kong + OPA), Auth, Tenant, Document, Chat, Notification, MongoDB, Redis, kho tệp S3
và (tùy chọn) phần AI: Retrieval và mô hình embedding. **Chỉ dùng để phát triển và thử**, không dùng
cho production: các service Node chạy với `NODE_ENV=test` và chứng chỉ TLS tự ký.

## Cần có

- Docker Engine hoặc Docker Desktop có Compose v2, Node.js 24 trở lên, OpenSSL.
- Khoảng 4 GB RAM trống. Có phần AI thì thêm khoảng 3 GB.
- Ổ đĩa: vài GB. Có phần AI thì thêm khoảng 10 GB (image `vllm` khoảng 8 GB và mô hình hơn 1 GB).

Đã chạy thử trên Linux x86_64 (không có phần AI). Chưa thử trên Windows, macOS và phần `--ai`.

## Lần đầu

Chạy từ thư mục gốc của repo:

```sh
node infrastructure/local-full/local-full.mjs init          # thêm --ai nếu cần phần AI
node infrastructure/local-full/local-full.mjs build         # build lần lượt từng service, khá lâu
node infrastructure/local-full/local-full.mjs download-model  # chỉ khi dùng --ai
node infrastructure/local-full/local-full.mjs up
```

Mở <http://localhost:8080>. Đăng nhập bằng `SUPER_ADMIN_EMAIL` và `SUPER_ADMIN_PASSWORD` trong
`.test-data/local-full/.env`, vào **Quản trị nền tảng** để tạo tổ chức đầu tiên. Sau mỗi lần tạo tổ
chức mới, khởi tạo sổ dung lượng cho nó (lúc không ai đang tải tệp lên):

```sh
node infrastructure/local-full/local-full.mjs init-storage
```

Thêm người dùng: cho họ tự đăng ký ở `/signup`, mở trang **Tài khoản** và bấm **Chép mã tài khoản**
gửi cho quản trị; quản trị vào **Thành viên** → **Thêm bằng mã tài khoản**.

## Hằng ngày

| Việc | Lệnh (sau `node infrastructure/local-full/local-full.mjs`) |
|---|---|
| Bật | `up` |
| Xem trạng thái | `status` |
| Xem log | `logs chat-service` |
| Tắt, giữ dữ liệu | `down` |
| Cập nhật sau khi `git pull` | `build` rồi `up` (`up` nạp lại cả cấu hình gateway) |
| Build lại một service | `build web` rồi `up` |

## Cấu hình riêng của từng người

`init` sinh mật khẩu, token, khóa và chứng chỉ vào `.test-data/local-full/`. Thư mục này Git bỏ qua:
**không commit, không gửi cho người khác**. Sửa tệp `.env` ở đó rồi chạy lại `up`:

- **Hỏi đáp AI:** thay `CHAT_LLM_BASE_URL`, `CHAT_LLM_MODEL`, `CHAT_LLM_API_KEY` bằng API tương thích
  OpenAI của bạn (xem gợi ý trong `services/chat-service/.env.example`). Khi còn giá trị giữ chỗ
  `not-configured`, web vẫn chạy nhưng không trả lời được câu hỏi. Đừng để trống các giá trị này:
  chat sẽ không khởi động được. Muốn trả lời dựa trên tài liệu môn học thì cần thêm phần AI (`--ai`).
- **Email** (lời mời, quên mật khẩu): `SMTP_URL`, `MAIL_FROM`. Để trống thì không gửi được email.

Không có phần AI thì tài liệu tải lên vẫn lưu và xem được, nhưng giữ trạng thái **Chờ xử lý**.

Một số việc đang tắt ở backend, kể cả khi có `--ai`: thay hoặc khôi phục phiên bản tài liệu, xử lý lại
tài liệu (`DOCUMENT_WORKER_V2_READY`), và xử lý tài liệu cá nhân (`PERSONAL_DOCUMENT_WORKER_READY`).

Đã `init` không có AI mà muốn bật sau: đặt `DOCUMENT_INDEXING=true` trong `.env`, rồi
`build retrieval-service`, `download-model`, `up`.

## Khi gặp lỗi

- **Cổng 8080 đã dùng:** đặt cổng khác ngay lúc `init --web-port=8090`.
- **Trùng dải mạng Docker** (`Pool overlaps`): `init --subnet=10.246.20`.
- Đổi hai giá trị này sau khi đã `init`: sửa `.env`. Đổi dải mạng thì sửa đủ `GATEWAY_SUBNET`,
  `GATEWAY_IP_RANGE`, `KONG_IP`, `OPA_IP`; đổi cổng thì sửa cả `GATEWAY_UPLOAD_CONFIG`. Vì vậy tốt
  hơn là chọn ngay từ đầu.
- **Làm lại từ đầu** (xóa toàn bộ dữ liệu, không lấy lại được): `down`, rồi
  `docker volume rm eduassist-local_mongo-data eduassist-local_redis-data eduassist-local_s3-data`
  và xóa thư mục `.test-data/local-full/`.
