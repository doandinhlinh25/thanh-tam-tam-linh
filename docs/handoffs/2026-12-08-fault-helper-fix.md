# Cook — Gateway fault-response helper

Người dùng duyệt sửa F12, push vào sáu nhánh duy-tam và review lại; giữ nguyên
frontend, main và phần Lavie. Phạm vi cụ thể từ review là kế hoạch của lượt này.

## Thay đổi

- `test/gateway-auth-response.mjs`: decoder fixture-only; API thường giữ strict
  JSON/empty. Non-JSON chỉ cho phép theo status được caller khai báo, chỉ trong
  tập502/503/504. Không trả body lỗi thô hoặc giả thành JSON thành công.
- `test/gateway-auth.e2e.mjs`: fault upstream connection refusal khai báo502/503;
  fault timeout đăng ký khai báo504. Giữ assert status và mutation count1;
  bổ sung không cấp session/CSRF khi upstream lỗi. Normal requests không opt-in.
- Response tối đa64KiB: chặn cả lúc đọc stream và decoder, tính UTF-8 bytes.
  Lỗi bị ngắt kết nối/response lỗi không bị treo; không log body/cookie/secret.
- `test/gateway-auth-config.test.js`: regression strict JSON, expected raw
  statuses, unexpected statuses, giữ JSON hợp lệ và giới hạn bytes/multibyte.
- `.github/workflows/auth-features.yml`: chỉ thêm đúng helper vào scope allowlist.
  Không tắt pipefail, skip test, đổi dependency hoặc nới normal API contract.

Không sửa production service, frontend, phần Lavie, routing, TLS/Origin/cookie
forwarding, secret hoặc migration. New helper nằm trong test bind mount sẵn có,
không cần thay Dockerfile/Compose. Chỉ đồng bộ các nhánh PR author tamduyngn.

## Verification boundary

Static/helper regression trên #26:9/9 passed. Mỗi nhánh kiểm tra lại static.
Local không có Docker; Gateway CI runner sẽ xác minh upstream refusal, timeout504,
mutation không retry và Mongo outage. Hai lỗi Chat F8/F9 của Lavie giữ nguyên
để tác giả sửa. Publication, CI và review kết thúc sẽ ghi trong report riêng.
