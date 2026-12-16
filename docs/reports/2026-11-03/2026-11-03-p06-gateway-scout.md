# P06 Gateway — SCOUT — 2026-11-03

## 1. Request and scope

Yêu cầu: “thực hiện yêu cầu trong file `docs/prompts/ai01/linh/Thanh-Tam-Bo-Prompt-Nhieu-AI-R0-R1-v1.1/thanh-tam-bo-prompt-multi-ai-v1.1/R0-on-dinh-hien-trang/P06-gateway-prompt-v1.0.md`”. Prompt không chỉ định stage khác nên thực hiện `SCOUT`: điều tra read-only gateway Kong/OPA, ghi findings và dừng. Vùng code nếu có stage sau: chỉ `infrastructure/gateway/**`; không mở route hoặc policy allow mới.

## 2. Tổng quan liên quan

- **Verified:** Gateway gồm Kong DB-less, custom Lua plugin `opa-authorizer`, OPA Rego policy; cấu hình và tài liệu nằm trong `infrastructure/gateway/`.
- **Verified:** Tài liệu V4 được cung cấp trong `docs/prompts/.../reference/Thanh-Tam-Tai-Lieu-Tong-Hop-BRD-Kien-Truc-V4.md`. Tài liệu nêu rõ đây là thiết kế đề xuất, không phải bằng chứng triển khai; Auth là nguồn danh tính, Tenant sở hữu membership, và không được coi header client gửi là bằng chứng quyền.
- **Verified:** Repo hiện mô tả Auth đã có nghiệp vụ ở `services/auth-service`, còn `identity-service` là skeleton (root `README.md`; `services/identity-service` chỉ có health route). Billing và Notification workspace có package build/start nhưng chưa thấy bằng chứng trong gateway subtree rằng API business đã sẵn sàng.

## 3. Git state / baseline

- Branch/worktree: `Linh`, checkout gốc `C:\Users\User\MyProjects\thanh-tam-tam-linh`.
- HEAD/base: `6619a1d444a39ca8099f2b99e54a6ea37339192a` (`Merge branch 'Linh-p03-document' into integrate/p03-document-r2-20261103`). Đây không phải baseline thiết kế `6663a36...` trong prompt.
- `origin` được cấu hình là GitHub URL; không truy cập remote trong scout.
- Working tree ban đầu đã có thay đổi người dùng: modified `docs/documents/assignments/02-platform-saas-Duy-Tam.md`; nhiều untracked paths như `.worktrees/`, prompt bundle, `docs/architecture/document.pdf`, báo cáo/handoff cũ, `output/`. Không đụng tới các mục này.
- Git ban đầu chặn vì dubious ownership; các lệnh đọc sau dùng `git -c safe.directory=...` riêng cho lệnh, không sửa cấu hình git.

## 4. File/module liên quan

| File | Hành vi cũ (AS-IS) | Thay đổi được đề xuất cho stage sau | Test | Tình trạng |
| --- | --- | --- | --- | --- |
| `infrastructure/gateway/kong/kong.yml` | Route identity public `/api/identity/auth` đến `identity-service`; tenant, billing, notification routes gắn `opa-authorizer`. | Không đổi route ở R0; chỉ ghi rõ mismatch backend/API trong README. | Compose config pass; endpoint E2E NOT RUN. | Chưa sửa; route mismatch cần owner theo dõi. |
| `infrastructure/gateway/kong/plugins/opa-authorizer/handler.lua` | Gửi request context và danh sách header allowlist cấu hình đến OPA; lỗi encode/network/non-2xx/decode gọi `opa_failure`; chỉ `result == true` hoặc `result.allow == true` mới cho qua. | Regression test fail-closed cho timeout, 5xx, decode lỗi; xác nhận không dùng client identity header làm proof. | Chưa có test harness plugin; NOT RUN. | Chưa sửa. |
| `infrastructure/gateway/kong/plugins/opa-authorizer/schema.lua` | `fail_open` mặc định false nhưng có thể bật; timeout/status/header options được cấu hình. URL cho phép cả HTTP và HTTPS. | Plan cần quyết định và duyệt loại bỏ khả năng bật `fail_open` hay chặn cấu hình bật. | Chưa có schema test; NOT RUN. | Chưa sửa; security decision mở. |
| `infrastructure/gateway/opa/policies/authz.rego` | `default decision` là `{allow:false,status:403,...}`; chưa có nhánh allow. | Giữ nguyên deny; không thêm allow policy. | `opa test` NOT RUN (OPA CLI không có). | Chưa sửa. |
| `infrastructure/gateway/opa/policies/authz_test.rego` | Một test xác nhận mặc định deny. | Bổ sung chỉ test cho hành vi hiện có nếu plan duyệt và công cụ hỗ trợ. | NOT RUN. | Chưa sửa. |
| `infrastructure/gateway/compose.yaml` | Admin listener trong container bind `0.0.0.0:8001`, host port bind `127.0.0.1`; OPA không publish host port. | Giữ cấu hình; xác minh runtime binding khi có Docker daemon phù hợp. | `docker compose ... config --quiet`: exit 0, cảnh báo quyền Docker config. Runtime NOT RUN. | Chưa sửa. |
| `infrastructure/gateway/README.md` | Mô tả deny-all và identity context đáng tin, nhưng flow ví dụ khẳng định có Kong authentication; route setup đang thiếu lớp auth đó. | Nêu rõ route declaration không khẳng định API backend đã sẵn sàng và ghi mismatch identity route. | Review tài liệu, không cần runtime test. | Chưa sửa. |
| `docs/architecture/kong-opa-authorization.md` | Quy tắc kiến trúc: default deny, Admin API không public, identity public tách riêng. | Không thuộc vùng sửa P06; để nguyên. | N/A. | Không đụng tới. |

Không tìm thấy `AGENTS.md` lồng trong `infrastructure/`. Đã đọc root `AGENTS.md`, `docs/workflow/README.md`, coding conventions, skill index và V4 document.

## 5. Findings — 3–6 điểm

1. **Fail-closed có thể bị vô hiệu qua cấu hình — Verified.** `schema.lua` cho phép `fail_open=true`; `handler.lua` sẽ return và tiếp tục request khi OPA lỗi nếu cờ này bật. Giá trị mặc định hiện là false, nhưng không có kiểm tra bảo đảm cấu hình route không override. Rủi ro trực tiếp với AC1.
2. **OPA policy và test chỉ chứng minh default deny — Verified.** `authz.rego` có một default decision deny; `authz_test.rego` chỉ kiểm decision mặc định. Chưa có test plugin cho OPA timeout, HTTP 5xx, body sai định dạng hoặc xác nhận request không bypass; plugin fail-closed ở các đường lỗi đã đọc được, ngoại trừ tùy chọn fail-open nêu trên.
3. **Identity route lệch với service hiện hữu — Verified.** Kong chuyển `/api/identity/auth` tới `identity-service`, nhưng service này chỉ đăng ký health route; nghiệp vụ Auth ở `auth-service`. Không nên tự chuyển route trong R0 nếu đó là thay đổi API/định tuyến vượt quyền; cần đánh dấu mismatch trong gateway docs và chờ quyết định owner.
4. **Không có lớp xác thực gateway được cấu hình cho protected routes — Verified.** Kong config chỉ gắn `opa-authorizer`; handler lấy Kong consumer (nếu có) và các header trong `forward_headers`, nhưng không thấy authentication plugin/dependency ở gateway. `forward_headers` mặc định rỗng; schema vẫn cho phép tùy ý khai báo tên header. Policy hiện deny nên request không được allow dựa trên header giả trong cấu hình hiện tại.
5. **Admin API binding hiện an toàn phía host, cần xác nhận cấu hình — Verified.** Compose bind host port admin vào `127.0.0.1`; listener `0.0.0.0` ở container là cần thiết cho publish mapping. Đây là trạng thái cấu hình, chưa phải kiểm tra runtime/network thực tế.
6. **Tài liệu có thể làm người đọc hiểu gateway E2E đã sẵn sàng — Verified.** README nói “Kong authentication” và quy trình thêm protected service, nhưng hiện chưa có auth plugin, policy allow, và các backend routes không đồng nghĩa endpoints nghiệp vụ sẵn sàng. Cập nhật diễn giải trong phạm vi gateway sẽ giảm nhầm lẫn mà không tạo khả năng mới.

## 6. Lệnh và baseline

- `docker compose --env-file infrastructure/gateway/.env.example -f infrastructure/gateway/compose.yaml config --quiet` — exit 0. Docker CLI phát cảnh báo không đọc được `C:\Users\User\.docker\config.json` vì quyền truy cập; lệnh vẫn xác thực cấu hình. Không in config/secret.
- `opa` executable không có trong PATH (PowerShell `Get-Command opa,docker` chỉ trả về Docker). Vì vậy `opa test infrastructure/gateway/opa/policies -v` **NOT RUN**.
- Không chạy tests plugin/runtime; stage SCOUT chỉ định hướng baseline và không có Kong/OPA runtime được xác minh.
- Root package scripts là build/typecheck/test cho Node workspaces; không có script gateway-specific.

## 7. Ràng buộc, rủi ro, giả định, câu hỏi

- Chỉ được sửa `infrastructure/gateway/**` ở stage implementation sau khi có plan được duyệt; docs report/handoff riêng của `p06-gateway` được phép.
- Tài liệu V4 có sẵn. Không áp dụng TO-BE như bằng chứng API đang chạy.
- Open decision cho owner Security/DevOps: có loại bỏ hoàn toàn tùy chọn `fail_open` khỏi plugin schema/implementation không, hay chỉ đảm bảo không cấu hình bật ở các route hiện hữu? Đây là security behavior change cần ghi rõ trong plan và được duyệt trước COOK.
- Open decision: route identity đang trỏ skeleton; giữ nguyên route và ghi mismatch trong README theo prompt, hay cần điều phối owner Auth/Identity cho thay đổi khác phạm vi?
- Test cần có OPA CLI và plugin test harness phù hợp; runtime check của admin binding đòi môi trường Docker có thể chạy container/network.

## 8. Khuyến nghị tiếp theo

Chuyển sang `$plan` (không cần brainstorm lúc này): đề xuất kế hoạch nhỏ chỉ cho finding đã đủ phạm vi, gồm siết fail-closed, policy/plugin regression tests, và làm rõ README route/backend mismatch. Plan cần phân loại rõ thay đổi security semantics và giữ nguyên route/policy deny; status bắt đầu `DRAFT`, chờ owner ghi `APPROVED` trước COOK.

## Kết quả scope

- Code/config gateway thay đổi: **không**.
- File chỉ thay đổi trong scout: báo cáo này và handoff riêng.
- Kết luận: gateway đang deny-by-default ở policy, plugin mặc định fail-closed, Admin host mapping localhost; có đường cấu hình fail-open và mismatch route/tài liệu cần xử lý có phê duyệt.
