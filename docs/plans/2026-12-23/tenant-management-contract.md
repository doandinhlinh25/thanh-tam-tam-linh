# Plan: Hợp đồng OpenAPI và test gateway cho route quản trị Tenant (mục 1, phần còn thiếu)

- Task ID: `2026-12-23-tenant-management-contract`
- Status: `APPROVED (by Thanh, 2026-12-23: "làm luôn nhé" cho phần OpenAPI + test gateway, chưa đụng 1.3–1.5; chỉ BE)`
- Inputs: mục 1 của `docs/handoffs/2026-12-22-be-fixes-needed-for-fe.md` (worktree FE); scout `docs/reports/2026-12-23/2026-12-23-be-fixes-for-fe-scout.md` (worktree chính); #107
- Baseline: `origin/main` @ `40e37cc`

## 1. Objective and background
#107 đã mở `/api/v1/admin/tenant/*` qua Kong và mount `/api/v1/admin` ở tenant-service, nhưng không có hợp đồng và không có test gateway (mô tả PR nói có, PR chỉ đổi `kong.yml` và `index.ts`).

## 2. Scope and non-goals
- Trong phạm vi: `contracts/openapi/tenant-management.v1.yaml` cho đúng các operation đi qua Kong; test đối chiếu hợp đồng ↔ Kong ↔ route Express; pin CI cho file hợp đồng mới.
- Ngoài phạm vi: đổi hành vi tenant-service hay Kong; 1.3 (tìm theo email), 1.4 (luồng mời phía FE), 1.5 (`account-admin`); FE.

## 3. Current-state findings
- Verified: Kong `tenant-management-service` 4 route regex (`kong.yml:206-236`); `index.ts:55` mount `/api/v1/admin`.
- Verified: route thật trong `routes/admin/{tenant,membership,course}.route.ts`; chuỗi `verifyOrigin, verifyToken, verifyCsrf` (`routes/admin/index.route.ts`) — Origin/CSRF chỉ cho mutation; quyền ở `checkPermission` và `resolveTenant`.
- Verified bằng tái hiện (express 5.3 + multer 2.5, cùng chuỗi middleware): JSON 200, multipart 200, form-urlencoded 400 `"value" is required` → ghi chú trong handoff FE "JSON cũng 400" không đúng.
- Verified: lỗi dạng `{code:"error", message}` (`helpers/error.helper.ts`); validator Joi (`validates/admin/*.ts`, `middlewares/query.middleware.ts`).
- Verified: email mời chứa `${APP_URL}/accept-invitation#token=<token>` và Auth `provisionAccount(email)` khi tạo lời mời (`services/membership.service.ts`); `tokenHash` `select:false`, create trả projection an toàn.
- Verified: danh sách thành viên chỉ có `userId` (không tên/email); `search` chỉ khớp `userId`.

## 4. Proposed design
Hợp đồng sinh từ các route thật, mô tả envelope `{code:"success", message, <key>}`, body JSON hoặc multipart (không urlencoded; `quota` lồng chỉ gửi JSON), header Origin + CSRF cho mutation, quyền theo từng operation, lỗi 400/401/403/404/409/429/503. Test: mọi operation của hợp đồng (và OPTIONS) khớp đúng một route Kong thuộc `tenant-management-service`; route nội bộ không mở; mutation khai báo Origin/CSRF, GET không; mọi operation có handler Express tương ứng (method + path).

## 5. Files and components affected
| Path | Change |
| --- | --- |
| `contracts/openapi/tenant-management.v1.yaml` | mới |
| `test/gateway-tenant-course-config.test.js` | thêm 1 test |
| `.github/scripts/check-auth-scope.sh`, `.github/workflows/auth-features.yml` | pin hợp đồng mới + hash script |

## 6. Ordered implementation tasks
| ID | Task | Verify with | Expected |
| --- | --- | --- | --- |
| T1 | Hợp đồng | parse YAML; kiểm `$ref`, operationId, path params | OK |
| T2 | Test | `node --test test/gateway-tenant-course-config.test.js` + mutation | pass; fail khi Kong/hợp đồng/handler lệch |
| T3 | Pin CI | scope check; `node --test test/ci-approved-d03-scope.test.js` | OK |

## 7. Dependencies and prerequisites
Không.

## 8. Testing and verification strategy
| AC | Check | Level |
| --- | --- | --- |
| AC1 hợp đồng phủ đúng 24 operation đi qua Kong | test đếm + so Kong | config |
| AC2 mỗi operation có handler Express cùng method/path | test đọc route files | config |
| AC3 route nội bộ (my-tenants, list, detail, stats, account-admin) không mở qua Kong | test | config |
| AC4 mutation khai báo Origin + CSRF, GET không | test | config |
| AC5 không hồi quy test gateway/contract khác | Node tests | regression |

## 9. Risks and mitigations
- Hợp đồng mô tả entity dạng mở (`additionalProperties: true`) vì handler trả document Mongo; chỉ liệt kê trường ổn định.
- Kong regex của #107 rộng hơn route thật (DELETE trên route tenant, `settings` không có tenantId, GET trên `members/add`…): backend trả 404; ghi nhận cho nhóm Gateway, không đổi trong PR này.

## 10. Acceptance criteria
- [ ] AC1–AC5.

## 11. Rollback or recovery
Revert commit; không đổi runtime.

## 12. Completion checklist
- [ ] Tasks done
- [ ] `$test` report
- [ ] `$review` (độc lập)
- [ ] Handoff updated
