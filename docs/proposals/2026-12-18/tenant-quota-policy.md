# Đề xuất: Chính sách quota và giới hạn theo tenant/gói

- Trạng thái: `PROPOSED`, chờ duyệt
- Người soạn: Người 04 (Chat/AI), 2026-12-18
- Người duyệt: Người 02 (Tenant owner) cho phần ngữ nghĩa và contract; chủ dự án/Product cho các con số của từng gói; Người 03 (Document) cho phần dung lượng
- Căn cứ: `docs/architecture/document.pdf` §11 (BR-CHAT-10), §13 Nghiệp vụ H, §14, §25; handbook §4.4; handoff `docs/handoffs/2026-12-04-person04-brd-closure-final-handoff.md` (mục External blockers)

## 1. Hiện trạng (main `fbde8df`)

| Hạng mục | Đã có | Còn thiếu |
|---|---|---|
| Gói | `tenant.plan` ∈ `free`, `pro`, `enterprise` (mặc định `free`) | Gói không gắn với quota nào. Đổi gói không làm quota thay đổi. |
| Quota trong tenant | `maxUsers` 50, `maxStorageMB` 500, `maxCourses` 10, `maxDailyChats` 100 (cùng mặc định cho mọi gói) | Chưa có bảng mặc định theo gói |
| `maxUsers`, `maxCourses` | Đã thi hành trong `membership.service.ts` và `course.service.ts` (409) | Chưa có reason code ổn định |
| `maxStorageMB` | Chỉ lưu trong tenant | **Chưa service nào thi hành.** Document chỉ chặn 10 MB/file (`MAX_UPLOAD_BYTES`) |
| `maxDailyChats` | `POST /internal/quota/chat/consume`: đếm atomic theo ngày UTC, `requestId` để chống trừ hai lần | Hết quota trả 409, trùng `requestId` sai nội dung cũng trả 409, nên Chat không phân biệt được hai lỗi này. `quota_requests` không có TTL. Chat chưa gọi route này trong luồng thật. |
| Giới hạn trong Chat | `CHAT_TENANT_DAILY_REQUEST_LIMIT` (env, 0 = tắt), câu hỏi ≤ 4000 ký tự, `LLM_MAX_OUTPUT_TOKENS` 2048, candidateK 20 / finalK 8 | Không theo gói. Có nguy cơ hai nơi cùng đếm quota. |
| Ngân sách chi phí | `model_usage` đã có trường `costEstimate`, `pricingVersion` | Chưa có bảng giá (xem đề xuất D08 và bảng giá) và chưa có ngân sách theo tenant |

## 2. Đề xuất số liệu theo gói

Đây là giá trị mặc định khi tạo tenant hoặc khi đổi gói. Platform admin vẫn được ghi đè cho từng tenant (route hiện có), và mọi thay đổi phải có audit.

| Giới hạn | Free | Pro | Enterprise | Ghi chú |
|---|---:|---:|---:|---|
| `maxUsers` (active + pending) | 50 | 500 | 5.000 | Free giữ 50 như mặc định hiện tại để không làm hỏng tenant đang có. Handbook gợi ý 20. |
| `maxCourses` | 10 | 100 | 1.000 | |
| `maxStorageMB` | 500 | 10.240 (10 GB) | 102.400 (100 GB) | Handbook gợi ý Free 200 MB, Pro 5 GB |
| `maxDailyChats` (cả tenant) | 100 | 2.000 | 20.000 | Khớp handbook cho Free/Pro |
| `maxDailyChatsPerUser` (**mới**) | 20 | 50 | 100 | Tránh một người dùng hết quota của cả tenant |
| `monthlyAiBudgetUsd` (**mới**, phase 2) | 20 | 300 | theo hợp đồng | Trần an toàn: hết ngân sách thì dừng cứng và báo owner (§13) |
| `maxOutputTokens` mỗi câu | 1.024 | 2.048 | 2.048 | BR-CHAT-10 |
| Độ dài câu hỏi | 4.000 ký tự | 4.000 | 4.000 | Đã có trong Chat |
| Kích thước 1 file PDF | 10 MB | 25 MB | 50 MB | Hiện là env chung `MAX_UPLOAD_BYTES` |

Ước lượng để đối chiếu, với model đang dùng `gemini-2.5-flash` ở tầng trả phí (khoảng 0,0024 USD mỗi câu, xem đề xuất bảng giá): Free dùng hết 100 câu/ngày trong 30 ngày tốn khoảng 7 USD, Pro dùng hết 2.000 câu/ngày tốn khoảng 144 USD. Các trần 20 USD và 300 USD vì thế còn dư khoảng gấp 2 lần, đủ cho thinking tokens hoặc câu trả lời dài. Nếu đổi sang model đắt hơn (ví dụ `gpt-4o` khoảng 0,016 USD mỗi câu) thì phải tính lại.

## 3. Đề xuất ngữ nghĩa (phần Người 02 cần chốt)

1. **Nguồn chân lý duy nhất:** Tenant là nơi duy nhất thi hành quota chat. `CHAT_TENANT_DAILY_REQUEST_LIMIT` của Chat để 0 (tắt) trên staging/prod, chỉ dùng khi chạy dev không có Tenant.
2. **Giá trị 0 và "không giới hạn":** `0` nghĩa là tắt tính năng (ví dụ `maxDailyChats = 0` thì tenant không được chat). Không có giá trị "unlimited". Enterprise dùng số lớn. Thiếu trường thì lấy mặc định của gói.
3. **Mốc ngày:** đổi từ ngày UTC sang ngày theo `Asia/Ho_Chi_Minh`, reset lúc 00:00 giờ Việt Nam. Nếu giữ UTC thì quota sẽ reset lúc 07:00 sáng giờ Việt Nam, giáo viên khó hiểu.
4. **Mã lỗi ổn định** (body: `code`, `reasonCode`, `limit`, `used`, `resetAt`):

   | Tình huống | HTTP | `reasonCode` |
   |---|---:|---|
   | Hết lượt chat/ngày của tenant | 429 | `QUOTA_TENANT_DAILY_CHAT_EXCEEDED` |
   | Hết lượt chat/ngày của user | 429 | `QUOTA_USER_DAILY_CHAT_EXCEEDED` |
   | Hết ngân sách AI tháng | 429 | `QUOTA_MONTHLY_BUDGET_EXCEEDED` |
   | Trùng `requestId` nhưng khác user/course | 409 | `IDEMPOTENCY_CONFLICT` |
   | Hết quota user/course/dung lượng | 409 | `QUOTA_USERS_EXCEEDED`, `QUOTA_COURSES_EXCEEDED`, `QUOTA_STORAGE_EXCEEDED` |

   Chat chuyển nguyên `reasonCode` cho client và không gọi retrieval/LLM (§13). Nếu Tenant trả mã lạ thì vẫn chặn (fail closed) như hiện nay.
5. **Giữ `requestId`:** TTL 7 ngày cho `quota_requests` (TTL index trên `createdAt`). Retry trong 7 ngày sẽ không bị trừ hai lần.
6. **Khi nào trừ, khi nào hoàn (MVP):** trừ một lượt khi Tenant chấp nhận `consume` và **không hoàn**, kể cả khi sau đó là `insufficient_evidence` hay lỗi kỹ thuật. Cách này đơn giản và đúng với contract hiện có (chỉ có consume). UI hiển thị "lượt hỏi còn lại".
7. **Phase 2 (reserve/commit/release, §13):** khi đã có bảng giá, chuyển sang `reserve(requestId, estCost)` rồi `commit(actualTokens, actualCost)` hoặc `release(reason)`. Hoàn lượt khi lỗi kỹ thuật xảy ra **trước** lúc gọi LLM, hoặc khi refusal không gọi LLM. Không hoàn khi đã gọi provider, vì chi phí đã phát sinh.
8. **Dung lượng:** Document gọi Tenant để kiểm/ghi nhận dung lượng trước khi nhận file (`/internal/quota/storage/reserve`), và hoàn lại khi upload thất bại hoặc khi xoá vật lý. Người 02 và Người 03 cần thống nhất contract. Tới lúc đó `maxStorageMB` vẫn chỉ là con số hiển thị.
9. **Giảm quota hoặc hạ gói:** giữ quy tắc hiện có, không cho đặt quota nhỏ hơn mức đang dùng. Khi hạ gói, giữ quota cũ đến khi platform admin xử lý thủ công.

## 4. Câu hỏi mở

| # | Câu hỏi | Ai trả lời | Đề xuất mặc định |
|---|---|---|---|
| Q1 | Chốt số liệu bảng §2? | Chủ dự án/Product | Dùng bảng trên |
| Q2 | Có chốt trần ngân sách 20 / 300 USD mỗi tháng với `gemini-2.5-flash` không? | Chủ dự án | Có |
| Q3 | Mốc ngày UTC hay giờ Việt Nam? | Người 02 | Giờ Việt Nam |
| Q4 | Đổi 409 thành 429 cho hết quota có làm hỏng client nào không? | Người 02 + Frontend | Đổi, kèm `reasonCode` |
| Q5 | Thêm `maxDailyChatsPerUser` và `maxDocuments` (handbook có cột "Tài liệu")? | Người 02 | Thêm per-user, chưa thêm `maxDocuments` |
| Q6 | Contract dung lượng giữa Document và Tenant | Người 02 + Người 03 | Như mục 3.8 |

## 5. Việc cần làm sau khi duyệt

- Người 02: bảng mặc định theo gói, `reasonCode`, 429, TTL `quota_requests`, mốc giờ Việt Nam, per-user limit; cập nhật `contracts/openapi/tenant-chat-quota.v1.yaml` lên `1.0.0`.
- Người 04: bật gọi `consume` trong luồng chat, ánh xạ `reasonCode`, test idempotency (AC-F-01: "retry không trừ quota gấp đôi").
- Người 03: thi hành `maxStorageMB` theo contract ở Q6.
