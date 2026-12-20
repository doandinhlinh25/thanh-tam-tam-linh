# G2: Diễn tập restore trên staging

Mục tiêu: chứng minh backup thật sự khôi phục được, đo thời gian khôi phục, và dữ liệu sau restore vẫn khớp với các service khác.
Ca trong ma trận §20.2: OPS-01 ("Restore một database + S3 snapshot/rebuild: reconciliation và outbox replay đúng"). Dòng §26: "Restore từ backup đã thử trên môi trường staging và reconcile data giữa service".

> [!WARNING]
> Chỉ chạy trên **staging**. Không bao giờ `mongorestore` vào production trong buổi diễn tập. Mọi lệnh restore dưới đây đều ghi sang database có hậu tố `_restore`, không ghi đè database đang chạy.

Người thực hiện: DevOps/DBA có quyền đọc kho backup, tạo database trên staging, và tạo user tạm.

## Phạm vi

| Phần | Bắt buộc cho Go | Ghi chú |
| --- | --- | --- |
| D1 `tt_chat_db` | Có | Phần của Chat. Các bước chi tiết ở dưới. |
| D2 `tt_document_db` + bucket S3 tài liệu | Có (OPS-01) | Chủ Document (Người 3) chạy cùng; tài liệu này ghi các bước đối soát cần có. |
| D3 `tt_tenant_db`, `tt_auth_db` | Nên có | Cần để đối soát tenantId/userId. Có thể dùng bản đang chạy trên staging nếu không restore. |

## 0. Chuẩn bị

- Dùng **bản backup thật** của quy trình backup đang chạy (job định kỳ, snapshot volume hoặc Atlas/Ops Manager), không tạo bản mới bằng tay chỉ cho buổi diễn tập. Mục tiêu là kiểm chứng quy trình backup đang có. Nếu chưa có quy trình backup định kỳ nào, ghi đó là FAIL của G2 và dùng `mongodump` dưới đây làm bản đầu tiên.
- Ghi: tên file/snapshot, thời điểm backup, nơi lưu, người có quyền đọc.
- Staging còn đủ dung lượng cho thêm một bản `tt_chat_db`.
- Công cụ: `mongosh` 2.x, MongoDB Database Tools (`mongodump`, `mongorestore`) cùng major với server.

## 1. Ghi số liệu nguồn (trước restore)

Chạy trên database **nguồn của bản backup** (nếu backup lấy từ staging thì chạy trên staging ngay lúc backup; nếu từ production thì chạy bằng tài khoản chỉ đọc và chỉ lấy số đếm, không lấy nội dung):

```javascript
// mongosh, tài khoản tt_chat_app hoặc tài khoản backup/chỉ đọc
const d = db.getSiblingDB("tt_chat_db");
const out = {};
for (const c of d.getCollectionNames().sort()) {
  out[c] = {
    count: d[c].countDocuments({}),
    indexes: d[c].getIndexes().map(i => i.name).sort(),
    tenants: d[c].distinct("tenantId").length
  };
}
printjson(out);   // lưu thành source-counts.json
```

Các collection kỳ vọng (theo `scripts/mongodb_migrate.py` và `scripts/evaluation_migrate.py`): `chat_operations`, `conversations`, `messages`, `citation_snapshots`, `feedback`, `model_usage`, `inference_usage`, `outbox_events`, `evaluation_sets`, `evaluation_runs`, `evaluation_guards`, `evaluation_budgets`. Collection nào thiếu thì ghi lại, không tự tạo.

## 2. Lấy bản backup

Nếu quy trình backup là `mongodump` (dạng runbook chat §5):

```bash
mongodump --uri "$MONGODB_URI" --db tt_chat_db --archive=tt_chat_db-$(date +%F).gz --gzip
sha256sum tt_chat_db-*.gz > sha256.txt
```

Lưu ý tính nhất quán: `mongodump` theo từng database không dùng được `--oplog`, nên bản dump không phải một điểm thời gian duy nhất nếu đang có ghi. Chạy lúc ít tải, hoặc dùng snapshot của storage/Atlas nếu cần nhất quán tuyệt đối. Ghi rõ đã dùng cách nào.

## 3. Restore vào database riêng trên staging

```bash
date -u +%FT%TZ > timings.txt      # T0: bắt đầu restore
mongorestore --uri "$STAGING_DBA_URI" --archive=tt_chat_db-<date>.gz --gzip \
  --nsFrom 'tt_chat_db.*' --nsTo 'tt_chat_db_restore.*'
date -u +%FT%TZ >> timings.txt     # T1: restore xong
```

`$STAGING_DBA_URI` là tài khoản DBA của staging, chỉ dùng cho bước này. Không dùng `--drop`.

## 4. Kiểm tra kỹ thuật sau restore

1. Chạy lại đoạn script ở §1 trên `tt_chat_db_restore`, lưu `restore-counts.json`.
2. So sánh hai file: số collection, `count`, danh sách index và số tenant phải trùng khớp.
3. Tạo user tạm chỉ cho database restore (không dùng lại `tt_chat_app`):
   ```javascript
   db.getSiblingDB("tt_chat_db_restore").createUser({
     user: "tt_chat_restore_drill", pwd: passwordPrompt(),
     roles: [{ role: "readWrite", db: "tt_chat_db_restore" }]
   })
   ```
4. Chạy migrate trên database restore (phải idempotent, không lỗi):
   `MONGODB_URI=<uri của tt_chat_restore_drill> MONGODB_DATABASE=tt_chat_db_restore uv run python -m scripts.mongodb_migrate`
5. Chạy báo cáo operation còn dở (chỉ đọc, không replay inference):
   `MONGODB_URI=... MONGODB_DATABASE=tt_chat_db_restore uv run python -m scripts.reconcile_operations`
   Ghi số operation ở trạng thái chưa kết thúc. Đây là các request đang chạy lúc backup; đối chiếu với log, không tự sửa.
6. Khởi động **một instance chat-service tạm** trên staging trỏ vào `tt_chat_db_restore`, không nhận traffic thật. Với một user staging đã có hội thoại trong bản backup: `GET /api/v1/conversations` và `GET /api/v1/conversations/{id}` trả đúng danh sách và tin nhắn. `GET /health/ready` trả 200.

```bash
date -u +%FT%TZ >> timings.txt     # T2: Chat đọc được dữ liệu restore
```

RTO đo được = T2 − T0. Ghi kèm dung lượng archive.

## 5. Đối soát giữa các service

Chạy bằng tài khoản **chỉ đọc** của người vận hành có quyền đọc cả các database liên quan trên staging. Không cấp quyền này cho bất kỳ principal runtime nào.

```javascript
const chat = db.getSiblingDB("tt_chat_db_restore");
const tenant = db.getSiblingDB("tt_tenant_db");
const docs = db.getSiblingDB("tt_document_db");    // hoặc tt_document_db_restore nếu restore cùng lúc

// R1: mọi tenantId trong Chat phải tồn tại ở Tenant
const chatTenants = chat.conversations.distinct("tenantId");
const known = new Set(tenant.tenants.find(
  { _id: { $in: chatTenants.filter(t => /^[a-f0-9]{24}$/.test(t)).map(t => ObjectId(t)) } },
  { _id: 1 }).toArray().map(t => t._id.toHexString()));
print("R1 tenant mồ côi:", chatTenants.filter(t => !known.has(t)).length);

// R2: mọi courseId trong Chat phải thuộc đúng tenant ở Tenant
const pairs = chat.conversations.aggregate([
  { $match: { courseId: { $type: "string" } } },
  { $group: { _id: { t: "$tenantId", c: "$courseId" } } }]).toArray();
const badCourse = pairs.filter(p => !tenant.courses.findOne(
  { _id: ObjectId(p._id.c), tenantId: ObjectId(p._id.t) }, { _id: 1 }));
print("R2 course sai tenant hoặc không còn:", badCourse.length);

// R3: message/citation/feedback/usage không trỏ sang conversation của tenant khác
const crossMsg = chat.messages.aggregate([
  { $lookup: { from: "conversations", localField: "conversationId", foreignField: "_id", as: "c" } },
  { $match: { $or: [{ c: { $size: 0 } }, { $expr: { $ne: ["$tenantId", { $first: "$c.tenantId" }] } }] } },
  { $count: "n" }]).toArray();
print("R3 message mồ côi hoặc lệch tenant:", crossMsg.length ? crossMsg[0].n : 0);
```

Các chỗ cần kiểm lại khi chạy: kiểu của `_id`/`tenantId` trong `tenants` và `courses` (ObjectId hay string) và tên trường tham chiếu tenant trong `courses`. Sửa truy vấn cho khớp schema thật, ghi lại truy vấn đã dùng vào bằng chứng.

Thêm cho D2 (do chủ Document chạy):
- R4: mỗi document READY/QUEUED trong `tt_document_db` có object tương ứng trong bucket S3 restore, và checksum khớp.
- R5: outbox chưa gửi (`pending`) sau restore được relay gửi lại, consumer không tạo job trùng (theo event ID).
- R6: `documentId` trong `tt_chat_db_restore.citation_snapshots` tồn tại trong `tt_document_db`, hoặc đã bị xóa có bản ghi xóa. Citation trỏ tới tài liệu không còn tồn tại không được mở ra nội dung.

## 6. Dọn dẹp

```javascript
db.getSiblingDB("tt_chat_db_restore").dropUser("tt_chat_restore_drill");
db.getSiblingDB("tt_chat_db_restore").dropDatabase();   // chỉ sau khi đã lưu đủ bằng chứng
```

Tắt instance chat-service tạm. Xóa archive khỏi máy cá nhân nếu có tải về. Bản backup gốc giữ nguyên.

## 7. Tiêu chí PASS

| ID | Kiểm tra | PASS khi |
| --- | --- | --- |
| G2-1 | Backup lấy từ quy trình định kỳ thật | Có tên/thời điểm/nơi lưu; sha256 khớp giữa nơi lưu và lúc restore |
| G2-2 | Restore chạy hết | `mongorestore` exit 0, không có lỗi duplicate key |
| G2-3 | Dữ liệu đầy đủ | Số collection, `count`, tên index, số tenant khớp 100% với §1 |
| G2-4 | Ứng dụng dùng được | Migrate idempotent không lỗi; Chat tạm `/health/ready` 200; đọc lại được hội thoại của user thử |
| G2-5 | Đối soát | R1, R2, R3 đều bằng 0 (hoặc từng trường hợp khác 0 được giải thích và người duyệt chấp nhận) |
| G2-6 | Document + S3 (OPS-01) | R4, R5, R6 đạt theo chủ Document |
| G2-7 | RTO | Có số đo T2 − T0 và nhóm chấp nhận con số đó |
| G2-8 | Dọn dẹp | User tạm và database `_restore` đã xóa |

Sau khi PASS, bỏ cảnh báo "chưa diễn tập" ở runbook chat §5 và cập nhật dòng "Restore from backup tested on staging" ở runbook chat §8 kèm ngày và link bằng chứng.
