# Scout: đồng bộ README với tài liệu kiến trúc

## 1. Yêu cầu và phạm vi đang hiểu

Yêu cầu người dùng: “dựa vào nội dung docs\architecture\document.pdf sửa các file README.md bám sát với tài liệu kiến trúc này”.

**Đã xác minh:** IDE đang mở gói prompt AI-01 của Linh, gồm `docs/prompts/ai01/README.md`, README trong thư mục `v2` và `00-README.md`. Hai README mới trong gói hiện là untracked; README tại `docs/prompts/ai01/linh/README.md` đang bị xóa trong working tree. Repo còn nhiều README ở root, app, service, infrastructure, template và docs.

**Chưa xác định:** “các file README.md” là các README trong gói prompt đang mở hay toàn bộ README mô tả kiến trúc trong repo. Không nên khôi phục README đã xóa hoặc sửa toàn bộ repo trước khi chốt phạm vi.

## 2. Bối cảnh dự án liên quan

- **Đã xác minh:** Repo hiện là Node/TypeScript với npm workspaces; `apps/web` chưa có frontend nghiệp vụ theo `AGENTS.md` và `docs/engineering/frontend-skill-discovery.md`.
- **Đã xác minh:** Root README hiện mô tả Auth/Tenant có nghiệp vụ, `identity-service` là skeleton, còn Document/Chat/worker/inference chưa hoàn tất (`README.md:11-28`). Một số README khác đang có thay đổi của người dùng.
- **Đã xác minh:** `docs/architecture/document.pdf` có 41 trang. Trang 4 ghi đây là BRD + SAD hợp nhất V4.0, tài liệu đề xuất tại baseline commit `6663a36...`, chưa phải phiên bản triển khai V4; tài liệu phân loại riêng `[AS-IS]`, `[TO-BE]`, `[MVP]`, `[LATER]`, `[DECISION]` và yêu cầu không coi thiết kế TO-BE là tính năng đã chạy.
- **Đã xác minh:** Nội dung kiến trúc đích ở PDF trang 4-6: Auth sở hữu `tt_auth_db`; Tenant sở hữu `tt_tenant_db`; Document và worker cùng sở hữu `tt_document_db`; Chat sở hữu `tt_chat_db`; Billing và Notification được định vị `[LATER]`. Mỗi service có database logic và runtime principal riêng; không chia sẻ collection hay truy cập DB chéo. PDF gán PDF gốc cho S3/MinIO private, Redis Streams làm queue, và worker là process của Document chứ không có DB riêng.
- **Đã xác minh:** PDF trang 5-6 mô tả Tenant là nơi sở hữu quyền/quota theo tenant/course; Document áp ACL trước vector search; retrieval cần trạng thái `READY`, `PUBLISHED`, version/index đang hoạt động và quyền hiện hành. Trạng thái xử lý và trạng thái xuất bản là hai trục riêng. PDF trang 35 nêu giao dịch chỉ atomic trong DB của service sở hữu; liên service dùng event/outbox, idempotency, saga/compensation và reconciliation.
- **Đã xác minh:** PDF ghi rõ một số endpoint/luồng là TO-BE và các điều kiện go/no-go còn phải được chứng minh (trang 34, 38). Vì vậy README cần giữ nhãn hiện trạng/đề xuất và đối chiếu mã, contract hiện tại; không chuyển sơ đồ kiến trúc thành tuyên bố triển khai.

## 3. Git state và base commit

- Branch hiện tại: `Linh`; HEAD `9b7b9104799e0a6c60e1a9c33c7324cb0a021c26` (`docs: add architecture document`).
- `git branch -vv` ghi `origin/Linh` cached cùng commit local. Kiểm tra remote read-only cho thấy `origin/Linh` hiện ở `fa481e1abad589512f52ad58c44977eac2a8496b`; chưa fetch nên quan hệ ancestry chưa xác minh. Không dùng ref cached làm căn cứ remote mới nhất.
- Working tree có thay đổi tracked và untracked đáng kể: nhiều prompt Linh cũ bị xóa; thư mục prompt `v2` và `docs/prompts/ai01/README.md` mới đang untracked; `infrastructure/gateway/README.md` đã được sửa; ngoài ra còn thay đổi ở assignment, gateway code/policy và các tài liệu khác. Đây là công việc đang có của người dùng và phải được giữ nguyên.
- Có nhiều Git worktree khác đang tồn tại. Scout không đổi branch, fetch, stash hay sửa nội dung người dùng.

## 4. Tệp liên quan

- `docs/architecture/document.pdf` — nguồn kiến trúc được yêu cầu; trang 4-6 nêu boundary và trạng thái, các trang 34-38 nêu contract, saga, rollout và go/no-go.
- `README.md` — README root hiện mô tả service boundaries và trạng thái triển khai; có các tên/nhận định cần đối chiếu với kiến trúc V4 (`README.md:11-28`).
- `docs/prompts/ai01/README.md` — README điều phối gói AI-01; đề cập mốc 26/10–25/11/2026 và loại Billing/Notification khỏi MVP (`:11`).
- `docs/prompts/ai01/linh/Thanh-Tam-Bo-Prompt-Nhieu-AI-R0-R1-v1.1/v2/README.md` — lộ trình 15 prompt Document/Retrieval; ghi mốc nghiệm thu 25/11/2026 (`:1-33`).
- `docs/prompts/ai01/linh/Thanh-Tam-Bo-Prompt-Nhieu-AI-R0-R1-v1.1/v2/00-README.md` — hướng dẫn gói tuần tự hiện có; tiêu đề gọi đây là “DATA Sequential Prompt Package v1.0”, cần xác định có thuộc phạm vi cập nhật hay không.
- `docs/prompts/ai01/linh/README.md` — file đã bị xóa khỏi working tree; chỉ còn nội dung trong HEAD. Không khôi phục nếu chưa được yêu cầu.
- `docs/architecture/service-boundaries.md`, `docs/architecture/document-contract-v1.md` — quyết định/contract hiện có, cần so sánh với PDF để phát hiện thay đổi kiến trúc và không ghi sai hiện trạng.
- `docs/workflow/README.md`, `AGENTS.md` — quy định stage workflow; yêu cầu dừng sau mỗi stage và chờ lựa chọn của người dùng.

## 5. Quy ước hiện có

- **Đã xác minh:** Repo yêu cầu bảo toàn mọi thay đổi tracked/untracked và không tự commit/push/merge (`AGENTS.md`).
- **Đã xác minh:** Với công việc không trivial, workflow là Scout → Brainstorm → Plan → Cook → Test → Review; mỗi yêu cầu chỉ chạy một stage và dừng chờ người dùng chọn stage kế (`AGENTS.md`, `docs/workflow/README.md`). Cook cần plan đã được duyệt.
- **Đã xác minh:** `package.json` có `npm run build`, `npm run typecheck`, `npm test`; đây là các lệnh cho workspace Node. Không chạy baseline vì nhiệm vụ hiện là đọc tài liệu và chưa có yêu cầu kiểm thử.
- **Đã xác minh:** PDF skill được dùng để trích xuất nội dung: `pdfplumber` đọc được 41 trang; Poppler (`pdftotext`/`pdfinfo`) không có trên PATH. Không cần kiểm tra layout vì không chỉnh sửa PDF.

## 6. Lệnh và kết quả baseline

- Đã chạy các lệnh đọc trạng thái Git, inventory README, đọc các README liên quan, `git show` nội dung README cũ, và trích xuất các trang PDF bằng `pdfplumber`.
- Không chạy build, typecheck hoặc test vì đây là Scout cho chỉnh sửa tài liệu; các lệnh đó không xác minh độ chính xác nội dung README.
- Chưa chỉnh sửa source/config. Artifact Scout này là thay đổi duy nhất được phép trong stage.

## 7. Rủi ro, giả định và câu hỏi mở

- **Rủi ro đã xác minh:** Nếu sửa mọi README trong repo, phạm vi có thể gồm các README runtime đang có thay đổi người dùng và cần kiểm tra từng service để phân biệt AS-IS với TO-BE. Nếu chỉ sửa gói prompt, cần xác định chính xác có đưa `00-README.md` vào không.
- **Rủi ro đã xác minh:** Mốc nghiệm thu 25/11/2026 trong README prompt đã qua ngày bắt đầu task 29/11/2026; chỉ đổi ngày khi người dùng muốn cập nhật lịch, không tự suy diễn tiến độ.
- **Giả định đề xuất:** Phạm vi sát với IDE context nhất là README điều phối AI-01 và README của prompt package `v2`; README root/runtime có thể là lựa chọn rộng hơn.
- **Chưa biết:** Người dùng muốn cập nhật README trong prompt package, tất cả README có liên quan đến kiến trúc runtime, hay toàn bộ README trong repo.

## 8. Bước tiếp theo đề xuất

Chuyển sang `$brainstorm` để chốt phạm vi README và cách ghi nhãn AS-IS/TO-BE/LATER theo PDF trước khi lập plan. Theo `AGENTS.md` và `docs/workflow/README.md`, Scout phải dừng ở đây và chờ người dùng chọn stage; chưa sửa các README.
