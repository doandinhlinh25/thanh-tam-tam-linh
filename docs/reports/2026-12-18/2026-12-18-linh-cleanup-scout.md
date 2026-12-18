# Scout 18/12/2026 — Dọn dự án và công việc còn lại của Linh

## 1. Phạm vi

> kiểm tra toàn bộ dự án trên local và main đề xuất giải pháp dọn dẹp và đặc biệt kiểm tra lại bộ promts linh những promt chức năng nào xong rồi thì bỏ còn chưa xong thì tạo bộ promts mới nhằm hoàn thành công việc của linh cần làm (có thể xóa bộ promts cũ)

Kiểm kê toàn cây Git, đối chiếu tĩnh các luồng liên quan Linh. Không đọc nội dung secret, không kiểm thử runtime hay kết luận từng dòng code đã đúng. Các kết quả test dưới đây là lịch sử. Phần 8 là bộ prompt dùng được ngay trong báo cáo, chưa thay đổi thư mục nguồn.

## 2. Kiến trúc đã kiểm tra

Theo git ls-files, package.json, apps/web/package.json và services/, local có web Vite, các workspace Node, Document Java/Maven, Chat và Retrieval Python. AGENTS.md và docs/engineering/frontend-skill-discovery.md mô tả web trống đã lỗi thời. docs/documents/assignments/03-document-retrieval-Linh.md còn ghi chưa có Document. Giữ tiêu chí nghiệm thu, cập nhật mô tả theo từng SHA. Đọc docs/architecture/adr/0001-standalone-retrieval-service.md cùng contract hiện tại. Document sở hữu dữ liệu, index và ACL. Retrieval xếp hạng, Chat sử dụng evidence, Tenant xác thực quyền.

## 3. Git đã xác minh

git ls-remote và fetch main ngày 18/12 xác nhận origin/main 6d4dc02 (#44 storage quota). main local e86fec3 chậm 53 commit. HEAD 1975fa0 trùng origin/2026-12-16/publish-local-state. git merge-base trả 4b09c23. git rev-list --left-right --count HEAD...origin/main trả 15 và 44. git diff --shortstat giữa hai đầu cho 313 file khác nhau. Không áp nguyên cây local lên main. Đối chiếu riêng thay đổi tài liệu và gateway với các workflow ci-required, frontend, chat-service, retrieval-service và quota mới trên main.

Trước báo cáo, git status -sb không có sửa đổi tracked/staged. Có .worktrees/, apps/web/test-results/ và services/chat-service/env ngoài Git. git worktree list có 23 mục, 22 đường dẫn tồn tại, 10 nơi có ít nhất một mục status kể cả thư mục gốc. Mục integrate/p07-shared-20261031 báo prunable. git branch --no-merged origin/main có 16 nhánh. Ancestry không chứng minh dữ liệu ngoài Git an toàn để xóa.

## 4. Đối chiếu prompt và bằng chứng

git ls-files docs/prompts/ai01/linh có 49 file local, git ls-tree -r origin/main có 35 tại đây. Local dùng thư mục v2 lồng sâu, main đặt 01–15 trực tiếp ở gốc. Không phải 84 yêu cầu khác nhau. Bảng dùng main làm chuẩn trừ khi nêu nhánh. Mã L là prompt ở mục 8.

| Nguồn cũ | Kết luận và xử lý | Bằng chứng |
|---|---|---|
| R0 P01–P10, R1 M01–M04 | Đưa khỏi hàng việc hiện tại. P03/M02 đã có Document, P06/P08/M03 cần hồi quy qua L07. Các việc Auth, Tenant, Chat, web, shared, skeleton, điều phối và review không tự gán lại cho Linh. Không xác nhận cả gói PASS. | services/, infrastructure/sandbox, docs/handoffs/2026-11-14-linh-r1-conversion.md ghi U1–U7 chưa chạy đủ |
| README, V3, tracker, D01–D02, 02 | Gộp việc kiểm tra đầu vào và chốt hợp đồng vào L01. Không suy diễn phê duyệt từ tracker. | v2/02-PROGRESS-TRACKER.md và contracts/openapi/{retrieval.v1,document.v1,retrieval-evidence}.yaml |
| 01, 04, 05, D03 | Bỏ yêu cầu viết lại upload, worker extraction và PDFBox. Giữ hồi quy ở L03/L07. D03 đã merge #51, dữ liệu trước chuyển đổi chưa xác minh. | e86fec3, docs/handoffs/2026-12-16-d03-v6-final.md, GatewayUploadExtractionIT.java, PdfBoxTextExtractorTest.java |
| 03, 06, D04–D06 | Bỏ viết lại chunking #54. Embedding và index có ở nhánh riêng, cần tích hợp L02 và xác minh L03. | a4006a6, ChunkingService.java, TokenizerGoldenTest.java và mục 5 |
| 07, 08, D07 | Đã có processing/reprocess cho course và xóa personal. Chưa thấy xóa course tương ứng trong controller. Kiểm tra READY, thu hồi và xóa ở L03–L04. | DocumentOperationsController.java:65–80, PersonalDocumentController.java:80–86 |
| 09, D08 | Thiếu provider thật ở Document. Giữ L05–L06. | services/retrieval-service/README.md:12–23, app/main.py:68–75, app/clients/document_client.py:33 |
| 10, 14, D09 | Có synthetic-se-v0.1, qrels, metrics và test golden. Chưa đủ chứng cứ chạy toàn luồng có quyền trên bản tích hợp. Giữ L07–L08. | services/retrieval-service/evaluation/ và tests/evaluation/ |
| 11–13 | Tách sau MVP. B có module offline trên main. C trong phân công là fine-tune, README Retrieval lại gọi C là hybrid. Chốt định nghĩa trước khi huấn luyện. | ADR 0001, origin/main docs/architecture/adr/0002-reranker-variant-b.md còn PROPOSED |
| 15, D10 | Giữ L09 cho đến khi có bằng chứng nghiệm thu. | Điều kiện nghiệm thu phân công 03 |

## 5. Phần đã làm cần bảo toàn

git log origin/main..2026-12-16-d05/discovery có 8d3314b, 507a3be, b060997. Nhánh sạch, riêng 3 commit, thiếu 48. Hai phía cùng thay services/document-service/.env.example và src/main/resources/application.properties trong service này. Đây là điểm cần so sánh, chưa kết luận có xung đột.

Trên nhánh D05, docs/handoffs/2026-12-16-d05-embedding-index.md và docs/reports/2026-12-16/2026-12-16-linh-prompt-06.md ghi pgvector/Mongo thật, HTTP giả lập, Maven 100 đạt và 38 bỏ qua. Chưa chứng minh provider thật, CI hay Leader chấp thuận. Báo cáo cũ ghi Auth scope chặn. main vẫn có .github/workflows/auth-features.yml:56–62, cần xác minh lại trên diff mới. Không tự bỏ kiểm tra. Giữ quy chuẩn docs/development/coding-conventions.md cho Node và yêu cầu Javadoc của dự án.

## 6. Lệnh kiểm tra cho bước được phép test

Root có npm run build, npm run typecheck, npm test. apps/web có npm run typecheck, npm run build, npm test -- --run và npm run test:e2e. Document dùng .\\mvnw.cmd test từ thư mục service. Chọn test Python theo workflow retrieval-service.yml trên main. Scout chỉ đọc Git, tài liệu và mã, không chạy các bộ test này.

## 7. Thứ tự dọn đề xuất và rủi ro

1. KEEP nhánh publish, D05, CI01, G06, dữ liệu .test-data, .env và services/chat-service/env. Xác minh file env được service nào dùng trước khi thêm quy tắc ignore chính xác. Không đưa nội dung vào báo cáo. Không di chuyển .worktrees.
2. OWNERSHIP_UNVERIFIED cho worktree cũ. Ưu tiên đối chiếu mục prunable với chủ sở hữu và các nhánh đã merge như Linh-p03-document, ai/p05-frontend-r3. Kiểm tra từng nơi bằng status gồm ignored/untracked, stash, upstream, commit chưa push, người đang dùng, dữ liệu và khả năng phục hồi. Không prune hàng loạt.
3. Xem xét apps/web/test-results/ sau khi chủ sở hữu xác nhận không cần trace lỗi. Các thư mục dist, target, tsbuildinfo và node_modules trong git status --ignored chỉ nên dọn khi cần dung lượng và tái tạo được. Giữ .idea đang tracked cho đến khi nhóm thống nhất cấu hình dùng chung.
4. Dùng docs/prompts/ai01/linh/README.md làm đầu vào duy nhất trên nền main mới. Tách các mục dưới thành file, giữ bảng tra cứu mã cũ và SHA. git grep -l 'docs/prompts/ai01/linh' ngoài docs/prompts trả 25 file HEAD và 11 file main. Sửa liên kết đang dùng, trỏ dẫn chứng lịch sử tới bản Git tương ứng, rà cả link tương đối, manifest và bản tổng hợp. Xác minh bản BRD reference có bản chuẩn trước khi loại. Chỉ bỏ file cũ sau đối chiếu danh sách cụ thể và kiểm tra link. Không coi việc bỏ khỏi danh sách thực thi là bằng chứng hoàn thành.

## 8. Bộ prompt Linh đề xuất

Sao chép quy tắc chung cùng một mục. Làm tuần tự theo phụ thuộc. L01 là bước đầu tiên.

> Đọc AGENTS.md, quy trình và handoff gần nhất. Ghi SHA local, main đã xác minh, thay đổi đang có và đầu ra của bước trước. Chỉ xử lý phạm vi được duyệt. Nếu đã đạt, dẫn chứng rồi bỏ qua. Nếu thiếu phụ thuộc, nêu chủ sở hữu và bằng chứng cần nhận. Theo quy ước dự án, tài liệu hóa mọi hàm/lớp public, dùng Javadoc cho Java, không hard-code, không khai báo trong vòng lặp, validation service trả boolean. Khi được phép kiểm thử, ghi lệnh, môi trường, PASS/FAIL/SKIP và đường dẫn bằng chứng. Không dùng dữ liệu thật hay gửi tài liệu ra ngoài khi chưa được phép. Kết thúc bằng DONE, PARTIAL hoặc BLOCKED cùng lý do và đầu vào cho bước sau.

### L01 — Chốt giao tiếp giữa Document và Retrieval

> Đối chiếu ADR 0001, OpenAPI Document, Retrieval, actor delegation và document_client.py trên main. Lập bảng bên gọi, bên phục vụ, cách xác thực service và actor, giới hạn K, điểm, thứ tự khi bằng điểm, trang, phiên bản index, timeout và lỗi. Phân biệt API của Chat với đề xuất POST /internal/v1/documents/vector-search. Cùng Retrieval và Tenant xác nhận schema, ví dụ thành công, từ chối và mất phụ thuộc. Ghi quyết định còn mở trước khi triển khai.

### L02 — Hoàn thiện D05 và D06 từ code hiện có

> Sau L01, đối chiếu ba commit D05 ở mục 5 với main mới, bảo toàn worktree gốc. Rà migration 002, quyền pgvector, cấu hình quota, model, tokenizer, dimension và quy tắc kích hoạt worker. Phối hợp CI01 xác minh Auth scope. Chứng minh migration lặp an toàn, rollback, retry, ghi đồng thời, sai model và mất audit bằng các test VersionedVectorStoreIntegrationTest, VersionedEmbeddingWorkerIntegrationTest và OpenAiEmbeddingProviderTest. Tách kết quả HTTP giả lập khỏi provider thật. Ghi riêng 38 ca từng bị bỏ qua và trạng thái CI.

### L03 — Nối ingestion với trạng thái tài liệu

> Sau L02, lần theo PDF từ upload qua Redis, trang, chunk, embedding đến generation đang hoạt động. Bổ sung đúng đoạn còn thiếu. Chỉ công bố READY khi index đầy đủ và đúng version. Kiểm tra processing/reprocess với quyền hợp lệ và bị thu hồi, PDF scan, lỗi provider, worker khởi động lại và job trùng. Chứng minh không xuất hiện chunk trùng hoặc READY giả. Giữ dữ liệu lịch sử thiếu provenance ở trạng thái bị chặn.

### L04 — Xóa và thu hồi quyền

> Sau L03, phân biệt contract course và personal. Chốt quyền xóa course với chủ contract trước khi bổ sung API. Ngăn truy xuất ngay khi xóa, thu hồi hoặc đổi phiên bản. Kiểm tra xóa hai lần, xóa giữa lúc embedding, job cũ chạy lại, lưu trữ lỗi và hạch toán quota. Chứng minh không hồi sinh tài liệu, không trả vector cũ và không trừ quota hai lần.

### L05 — Tìm kiếm vector trong Document

> Sau L01–L04, triển khai phần provider theo hợp đồng đã duyệt. Xác thực service và actor, lọc tenant, course, ACL, READY cùng generation đang dùng trước khi chọn top K. Trả nguồn và số trang truy vết được. Kiểm tra ứng viên trái quyền đứng đầu, sai dimension, đổi version, điểm bằng nhau, K vượt giới hạn, mất Tenant và timeout. Không trả kết quả thành công rỗng khi phụ thuộc lỗi.

### L06 — Phối hợp kết nối Retrieval

> Sau L05, cùng người phụ trách Retrieval nối provider đã duyệt vào startup và readiness. Giữ kiểm tra Tenant trước và sau truy vấn. Kiểm chứng qua Chat → Retrieval → Document bằng fixture có quyền, không có kết quả, bị thu hồi giữa truy vấn và provider mất kết nối. Đối chiếu citation với PDF gốc. Không mở API nội bộ ra gateway. Nếu chưa được sửa Retrieval, bàn giao fixture và ghi rõ xác nhận còn thiếu.

### L07 — Hồi quy toàn luồng

> Sau L06, chạy lại các ca upload U1–U7 phù hợp với stack hiện tại và các fixture D03 từng bị bỏ qua khi đủ môi trường. Chạy upload → READY → search → citation → delete → search lại. Thử chéo tenant/course, retry, restart và lỗi Redis, Mongo, pgvector. Ghi ma trận kỳ vọng, thực tế, SHA và bằng chứng đã ẩn dữ liệu nhạy cảm. Tách ca phụ thuộc môi trường khỏi ca đạt.

### L08 — Đánh giá truy xuất A

> Sau L06, kiểm kê synthetic-se-v0.1, qrels, authorization_cases và metrics hiện có. Bổ sung khoảng trống về truy vấn tiếng Việt, nguồn/trang và ca không có đáp án bằng dữ liệu được phép dùng. Chốt tập đánh giá với Thanh Tâm. Ghi phiên bản corpus, index, model, K, Recall@K, MRR và số lần lộ dữ liệu trái quyền. Chạy lại cùng cấu hình để so kết quả. Bất kỳ rò rỉ nào đều chặn nghiệm thu.

### L09 — Bàn giao MVP

> Tổng hợp L01–L08 theo SHA, contract, cấu hình mẫu, cách khởi động, migration, phục hồi, kết quả CI và kiểm thử. Gắn mỗi tiêu chí trong phân công 03 với bằng chứng hoặc người xử lý và phần còn thiếu. Tách nghiệm thu MVP khỏi yêu cầu học thuật A/B/C. Không ghi hoàn tất khi chưa có xác nhận bắt buộc.

### Sau MVP — Chỉ dùng khi phạm vi được duyệt

> **H11** — Đọc ADR 0002 trên main, tái sử dụng module B offline. So A/B trên cùng tập L08 và cùng candidate pool, ghi chất lượng, độ trễ và cấu hình. Không tự bật B trong runtime.

> **H12** — Xác nhận C là hybrid hay fine-tune với người phụ trách trước khi làm. Nếu là fine-tune, tách train/dev/test chống rò rỉ, ghi quyền dữ liệu, seed, config, checkpoint và so A/B/C trên cùng tập giữ lại. Không kết luận cải thiện khi metrics chưa chứng minh.

> **H13** — Sau khi chọn mô hình và được duyệt kiến trúc, xác định có cần API inference riêng hay không. Nếu cần, chốt contract nội bộ, phiên bản, giới hạn batch, xác thực, timeout, fallback và rollback. Chứng minh tương thích checkpoint và hành vi khi model lỗi trước khi đề xuất bật.
