# P09 Skeletons — SCOUT — 2026-11-03

## 1. Yêu cầu và phạm vi

Yêu cầu: “thực hiện yêu cầu trong file `docs/prompts/ai01/linh/Thanh-Tam-Bo-Prompt-Nhieu-AI-R0-R1-v1.1/thanh-tam-bo-prompt-multi-ai-v1.1/R0-on-dinh-hien-trang/P09-skeletons-prompt-v1.0.md`”. Prompt không chỉ định stage khác nên thực hiện `SCOUT`: chỉ đọc, điều tra và dừng. Phạm vi code cho stage sau (nếu có) chỉ gồm `services/identity-service/**`, `services/billing-service/**`, `services/notification-service/**`; không mở endpoint nghiệp vụ.

## 2. Hiện trạng liên quan

- **Verified:** Ba service là Node/TypeScript workspaces với scripts `build` và `typecheck`, không có script test riêng trong `services/*/package.json` (các package manifests tương ứng).
- **Verified:** Mỗi `index.ts` tạo app bằng `@saas/http`, đăng ký health route, error handler rồi gọi `startService`. Mỗi `routes/health.route.ts` đăng ký một `GET /health`; controller trả `success(getHealthStatus(...))`; health service luôn trả `{service, status: "ok"}`. Không thấy kiểm tra dependency trong health service.
- **Verified:** Compose riêng của từng service chỉ khai báo build, `PORT`, host port và network; không khai báo Docker `healthcheck` (`services/{identity,billing,notification}-service/compose.yaml`).
- **Verified:** Root `test/services.test.js` có một smoke test khởi tạo HTTP app cho các service (bao gồm ba service trong scope), gọi `/health`, và kiểm HTTP 200 cùng success envelope. Test dựa trên `dist` đã build. Scout không chạy test.
- **Verified:** `identity-service` hiện không có route đăng nhập, model, repository hay kết nối DB; ngoài `index.ts` thì source route/service/config được tìm thấy chỉ phục vụ health. Ngược lại `auth-service` có account model và luồng đăng nhập trong `services/auth-service/models/account-admin.model.ts`, `services/auth-service/services/auth.service.ts` và routes/controllers tương ứng.
- **Verified:** Tài liệu V4 được cung cấp. Nó ghi Auth là nguồn danh tính, identity là skeleton legacy và không duy trì hai user store (V4 §0.4, §1, §4.6). Billing và Notification được giữ nhưng chỉ kích hoạt khi có nghiệp vụ và database riêng (V4 §0.3, §1).

## 3. Git state / baseline

- Branch/worktree: `Linh`, checkout gốc `C:\Users\User\MyProjects\thanh-tam-tam-linh`.
- HEAD/base: `6619a1d444a39ca8099f2b99e54a6ea37339192a` — `Merge branch 'Linh-p03-document' into integrate/p03-document-r2-20261103`. Đây khác baseline thiết kế `6663a36...` ghi trong prompt.
- Branch tracking `origin/Linh`; remote `origin` cấu hình tới GitHub. Không kiểm tra kết nối remote trong scout.
- Working tree ban đầu có file modified `docs/documents/assignments/02-platform-saas-Duy-Tam.md` và nhiều file/path untracked, gồm `.worktrees/`, prompt bundle, `docs/reports/2026-11-03/`, `output/` và các handoff/report cũ. Không chạm các nội dung đã tồn tại.
- Git ban đầu từ chối do dubious ownership. Các lệnh Git chỉ đọc sau đó dùng `git -c safe.directory=...` ngay trên từng invocation; không đổi cấu hình Git.
- `git diff -- services/identity-service services/billing-service services/notification-service test/services.test.js` không cho thấy diff lúc khảo sát.

## 4. File/module đã khảo sát

| Path | Hành vi AS-IS |
| --- | --- |
| `services/identity-service/index.ts`, `routes/health.route.ts`, `controllers/health.controller.ts`, `services/health.service.ts`, `configs/health.config.ts`, `dto/response/health.response.ts` | Chỉ khởi tạo app và trả health payload cố định tại `/health`. |
| `services/billing-service/` health files và `index.ts` | Cùng health skeleton; không có API billing trong các route được khảo sát. |
| `services/notification-service/` health files và `index.ts` | Cùng health skeleton; không có API notification trong các route được khảo sát. |
| `services/{identity,billing,notification}-service/package.json` | Build/typecheck TypeScript, start dist; không có test script riêng. |
| `services/{identity,billing,notification}-service/compose.yaml` | Chạy package qua Node Dockerfile; không cấu hình healthcheck Docker. |
| `test/services.test.js` | Smoke test chung cho `/health`, gồm cả ba skeleton và các service khác; file ngoài whitelist P09. |
| `services/auth-service/models/account-admin.model.ts`, `services/auth-service/services/auth.service.ts`, Auth routes | Bằng chứng có account persistence và logic xác thực trong Auth. Không sửa các file này. |
| V4 §0.4, §0.3, §1, §4.6 | Nguồn thiết kế được cấp: Auth là danh tính thực tế; identity legacy; Billing/Notification chưa kích hoạt nghiệp vụ. |

Không đọc nội dung `.env`; không cần truy cập secret/runtime data cho scout này.

## 5. Findings — rủi ro có thể xem xét mà không tạo nghiệp vụ

1. **Readiness/liveness chưa được phân tách — Verified.** Ba service chỉ có `/health` luôn trả `ok`, không probe DB/dependency và không khai báo `/health/live` hoặc `/health/ready` trong source được khảo sát. V4 §18.1 đề xuất readiness kiểm dependency quan trọng và liveness độc lập. Tuy nhiên cả ba skeleton hiện không khai báo dependency chạy cần probe; thêm endpoint readiness/liveness sẽ mở hành vi mới, nên không có sửa đổi tự động trong P09 R0 nếu chưa có yêu cầu/duyệt cụ thể.
2. **Không có healthcheck ở compose — Verified.** Các compose riêng không dùng health endpoint để xác định container health. Đây là thiếu cấu hình vận hành hiện tại nhưng không phải lỗi response của `/health`; cần xác định có thuộc owner P09 và có môi trường compose tương ứng trước khi lên plan.
3. **Auth/Identity lệch giữa hiện trạng, tài liệu cũ và gateway — Verified.** V4 và mã nguồn cho thấy Auth sở hữu account/auth flow, còn identity chỉ health; tuy vậy `infrastructure/gateway/kong/kong.yml`, `infrastructure/gateway/README.md` và một số `docs/architecture/*` vẫn mô tả/định tuyến identity như service xác thực. Gateway và tài liệu kiến trúc nằm ngoài whitelist P09; chuyển route hoặc cập nhật chúng phải giao owner tương ứng, không sửa ở stage này.
4. **Regression coverage hiện có ở test dùng chung — Verified.** `test/services.test.js` đã exercise HTTP response thực cho `/health`, nhưng nằm ngoài whitelist P09 theo prompt. Nếu phát hiện bug cần regression test mới, cần owner điều phối chấp thuận cách đặt test trong service scope hoặc cấp quyền mở rộng; không sửa root `test/**` theo suy đoán.
5. **Sự giống nhau giữa ba skeleton không tự nó là bug — Verified.** Route, controller và service đều nhất quán; không phát hiện lỗi response/wiring cụ thể trong source. V4 cũng xác định Billing/Notification là service hoãn nghiệp vụ. Kết luận hiện tại là **NO-OP về mã nguồn**; không thêm API, user store, DB hay delivery/payment.

## 6. Lệnh và baseline

- Git state: `git -c safe.directory=... status --short --branch`, `branch -vv`, `log -10 --oneline`, `worktree list`; hoàn tất đọc được với cấu hình safe.directory theo lệnh.
- `git diff -- services/identity-service services/billing-service services/notification-service test/services.test.js` — không có diff trong các đường dẫn được kiểm tra.
- Không chạy build/typecheck/test: stage SCOUT chỉ điều tra; root smoke test cần build output `dist` và việc chạy checks không cần thiết để xác nhận source/wiring. Kết quả test: `NOT RUN`.
- Lệnh dự kiến stage TEST nếu sau này có thay đổi: `npm run build`, `npm run typecheck`, `npm test` ở root; chưa xác minh kết quả trong scout.

## 7. Constraints, rủi ro, giả định và câu hỏi

- Chỉ sửa code trong ba service đã liệt kê; `test/**`, `infrastructure/gateway/**`, `docs/architecture/**`, manifests root và service khác ngoài whitelist.
- Tài liệu V4 là thiết kế mục tiêu, không tự động cho phép xây endpoint hay readiness dependency mới.
- Không có bug health cụ thể được xác nhận từ source; endpoint đang được smoke test chung kiểm tra.
- Rủi ro tích hợp cần giao điều phối viên: Gateway có thể route traffic identity tới skeleton; P09 không được phép tự sửa route.
- Nếu owner yêu cầu đổi semantics health hoặc cấu hình healthcheck, cần xác định rõ endpoint/consumer hiện hữu và file whitelist trước khi viết plan.

## 8. Khuyến nghị tiếp theo

**Không cần BRAINSTORM hoặc PLAN cho code hiện tại: đề xuất đóng P09 với NO-OP.** Nếu chủ dự án muốn làm readiness/liveness hoặc healthcheck compose, cần yêu cầu/ủy quyền rõ cho hành vi và file liên quan rồi tạo một PLAN riêng có AC và test cụ thể. Không xóa/deprecate identity trong nhiệm vụ này.

## 9. Bảng yêu cầu kết quả

| File | Hành vi cũ | Thay đổi | Test | Tình trạng |
| --- | --- | --- | --- | --- |
| `services/identity-service/**` | `GET /health` trả trạng thái cố định; không có business/auth routes | Không | Chưa chạy; test chung `test/services.test.js` kiểm response | NO-OP; identity legacy theo V4 |
| `services/billing-service/**` | Health skeleton, không có business routes | Không | Chưa chạy; test chung kiểm response | NO-OP |
| `services/notification-service/**` | Health skeleton, không có business routes | Không | Chưa chạy; test chung kiểm response | NO-OP |
| `test/services.test.js` | Smoke test `/health` chung | Không | Không chạy | Ngoài whitelist, bảo toàn |
| Gateway / docs kiến trúc | Một số nội dung vẫn gắn identity với xác thực | Không | Không chạy | Ngoài whitelist; giao owner khác |

**Đã tồn tại:** `/health` cùng smoke test chung. **Sửa cái đã tồn tại:** không có. **Phát hiện nhưng để lại:** chưa có readiness/liveness/compose healthcheck; gateway vẫn mô tả/route identity. **Nguy cơ tích hợp:** client/gateway có thể trông đợi nghiệp vụ Auth ở identity. **Phụ thuộc nhóm khác:** gateway/architecture owner cần xử lý mismatch sau khi được điều phối. **Rollback:** không áp dụng cho code vì không đổi code; artifact scout có thể được bỏ riêng nếu chủ repo yêu cầu. **File code không thay đổi:** cả ba service, Auth, gateway và test. Artifact: báo cáo này và `docs/handoffs/2026-11-03-p09-skeletons.md`.
