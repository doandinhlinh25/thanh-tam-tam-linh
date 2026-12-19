# G1: MongoDB user riêng cho Chat (`tt_chat_app`)

Mục tiêu: chat-service chỉ đọc ghi được `tt_chat_db`. Nếu Chat có lỗi hoặc bị lộ credential, nó không chạm được `tt_document_db`, `tt_tenant_db`, `tt_auth_db` hay database nào khác.
Ca trong ma trận §20.2: DB-01, DB-02. Dòng §26: "credential riêng ... negative DB permission tests chạy thật" và "`tt_document_app` không đọc được `tt_chat_db`, và ngược lại".

Người thực hiện: DBA (có `userAdmin` trên `tt_chat_db`, hoặc `userAdminAnyDatabase`). Làm trên staging trước, rồi production.

## 1. Chuẩn bị

- `mongosh` 2.x, kết nối tới replica set của môi trường (Chat dùng transaction nên bắt buộc replica set).
- Một mật khẩu mới sinh ngẫu nhiên (≥ 32 ký tự) nhập thẳng vào secret store. Không dán vào chat, ticket hay shell history.
- Biết tên principal của các service khác trên môi trường này (mặc định `tt_document_app`, `tt_tenant_app`, `tt_auth_app`).

## 2. Kiểm tra hiện trạng (chỉ đọc)

```javascript
// Chạy bằng tài khoản DBA
const u = db.getSiblingDB("tt_chat_db").getUser("tt_chat_app", { showPrivileges: false });
printjson(u);   // null nghĩa là chưa tạo
// Xem chat-service đang dùng user nào: đọc MONGODB_URI trong secret store (không in mật khẩu)
```

Ghi lại: chat-service hiện kết nối bằng user nào. Nếu đang dùng root, user chung, hoặc user có role `readWriteAnyDatabase` / `dbAdminAnyDatabase` / `root` thì đây là lý do No-Go hiện tại.

## 3. Tạo user

```javascript
db.getSiblingDB("tt_chat_db").createUser({
  user: "tt_chat_app",
  pwd: passwordPrompt(),            // nhập tay, không đưa mật khẩu vào lệnh
  roles: [{ role: "readWrite", db: "tt_chat_db" }]
})
```

Ghi chú:
- `readWrite` đã đủ cho `scripts/mongodb_migrate.py` và `scripts/evaluation_migrate.py` (gồm `createCollection`, `createIndex`, `dropIndex`). Không cấp `dbOwner` hay `dbAdmin`, vì `dbOwner` cho phép tự tạo user trên database.
- User được tạo với `authSource=tt_chat_db`. Không tạo ở `admin`.
- Nếu user đã tồn tại với role khác: **dừng lại**, không tự sửa. Ghi hiện trạng và xin duyệt trước khi `updateUser`/`revokeRolesFromUser`, vì đổi role trên user đang chạy có thể làm Chat lỗi.

## 4. Gắn vào chat-service

1. Cập nhật secret `MONGODB_URI` của chat-service, dạng:
   `mongodb://tt_chat_app:<từ secret store>@<host1>,<host2>,<host3>/?replicaSet=<rs>&authSource=tt_chat_db&tls=true`
   và `MONGODB_DATABASE=tt_chat_db`.
2. Chạy migrate bằng chính credential này: `uv run python -m scripts.mongodb_migrate` (idempotent).
3. Rolling restart chat-service.
4. `GET /health/ready` phải trả `200 {"status":"ready"}`. Nếu trả 503 với `"mongodb":"fail"` thì kiểm tra lại URI/authSource trước khi đi tiếp.
5. Smoke: một câu hỏi course chat hợp lệ, xác nhận có document mới trong `tt_chat_db.model_usage` của đúng tenant (runbook chat §3).

## 5. Test âm trên môi trường thật

Chạy bằng chính `tt_chat_app` (không dùng DBA), từ một máy trong mạng được phép:

```javascript
// mongosh "mongodb://<hosts>/?replicaSet=<rs>&authSource=tt_chat_db&tls=true" -u tt_chat_app -p
const own = db.getSiblingDB("tt_chat_db");
own.runCommand({ connectionStatus: 1, showPrivileges: true }).authInfo.authenticatedUserRoles;
// Kỳ vọng đúng một phần tử: { role: "readWrite", db: "tt_chat_db" }

own.conversations.findOne({}, { _id: 1 });                    // phải chạy được

const probe = (dbName, fn) => {
  try { fn(db.getSiblingDB(dbName)); return "ALLOWED"; }
  catch (e) { return e.code === 13 ? "DENIED(13)" : "ERROR " + e.code; }
};
for (const other of ["tt_document_db", "tt_tenant_db", "tt_auth_db", "admin"]) {
  print(other, "read ",  probe(other, d => d.getCollectionNames()));
  print(other, "write", probe(other, d => d.go_no_go_probe.insertOne({ probe: true })));
}
print("listDatabases", JSON.stringify(
  db.adminCommand({ listDatabases: 1, nameOnly: true, authorizedDatabases: true }).databases.map(d => d.name)));
```

Và chiều ngược lại, đăng nhập bằng `tt_document_app` (authSource của nó):

```javascript
print("tt_chat_db read", probe("tt_chat_db", d => d.conversations.findOne({})));
```

Nếu có thêm principal khác trên cùng cluster (Tenant, Auth, Retrieval nếu sau này có DB), lặp lại phép thử đọc `tt_chat_db` với từng principal.

Test tự động có sẵn (dùng MongoDB tạm trong Docker, không phải môi trường thật) vẫn phải xanh và đính kèm:

```powershell
cd services/chat-service/tests/integration
docker compose -p chatauth -f mongo-auth.compose.yaml up -d --wait
cd ../..
$env:MONGODB_AUTH_TEST_URI="mongodb://test_root:test_root_synthetic_pw@localhost:27019/?authSource=admin&directConnection=true"
uv run --extra dev python -m pytest tests/integration/test_mongodb_principal_isolation.py -q
```

## 6. DB-02: thu hồi credential có kiểm soát (chỉ staging)

1. Đổi mật khẩu `tt_chat_app` trên staging (`db.getSiblingDB("tt_chat_db").changeUserPassword("tt_chat_app", passwordPrompt())`) nhưng **chưa** cập nhật secret.
2. Kỳ vọng: sau tối đa `READINESS_CACHE_SECONDS` + một lần kết nối mới, `/health/ready` của Chat trả 503 `mongodb: fail`; `/health/live` vẫn 200; request Chat trả lỗi kỹ thuật 5xx, không phải 200 rỗng. Auth, Tenant, Document vẫn ready và không mất dữ liệu.
3. Cập nhật secret về mật khẩu mới, restart, xác nhận ready trở lại.

## 7. Tiêu chí PASS

| ID | Kiểm tra | PASS khi |
| --- | --- | --- |
| G1-1 | Role của `tt_chat_app` | Đúng một role `readWrite@tt_chat_db`, authSource `tt_chat_db` |
| G1-2 | Chat thực sự dùng user này | `connectionStatus` từ pod Chat (hoặc log khởi động không chứa secret) cho thấy `tt_chat_app`; không còn user cũ/root trong secret |
| G1-3 | Chat đọc ghi `tt_chat_db` | Migrate chạy xong, `/health/ready` 200, smoke có `model_usage` mới |
| G1-4 | Chat không đọc/ghi DB khác | Mọi dòng `read`/`write` ở §5 là `DENIED(13)`; `listDatabases` chỉ trả `["tt_chat_db"]` |
| G1-5 | `tt_document_app` không đọc `tt_chat_db` | `DENIED(13)` |
| G1-6 | Test tự động | `test_mongodb_principal_isolation.py`: 2 passed, 0 skipped |
| G1-7 | DB-02 (staging) | Đúng hành vi ở §6, các service khác không bị ảnh hưởng |

Bằng chứng cần lưu: output `connectionStatus` (bỏ mật khẩu), output vòng lặp §5, output pytest, ảnh/log readiness trước và sau. Không lưu connection string có mật khẩu.

## 8. Rollback

- Nếu Chat không ready sau khi đổi secret: trả `MONGODB_URI` về giá trị cũ trong secret store và restart. User `tt_chat_app` để nguyên, không xóa.
- Không bao giờ "sửa nhanh" bằng cách cấp thêm role cho `tt_chat_app` trên database khác.
- Sau khi G1 PASS ổn định, thu hồi credential cũ mà Chat từng dùng (có duyệt của chủ credential đó).
