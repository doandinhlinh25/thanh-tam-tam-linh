# Handoff: 2026-12-05-auth-public-registration

## Task

- Yêu cầu: “lập kế hoạch chi tiết bổ sung API đăng ký để hoàn thiện luồng đăng nhập, đăng ký, chỉ làm backend, giữ nguyên frontend, chưa code nhé”.
- Baseline: `audit/duy-tam-gateway-auth-20261205` tại `b51c955bcb6d94c030f799adb60d84ca706a318a`.
- Plan: `docs/plans/2026-12-05/auth-public-registration.md` (APPROVED by duy-tam, 2026-12-05).

## Approved decisions

- Phạm vi đã được người dùng xác định: lập kế hoạch backend, không sửa frontend và chưa triển khai.
- Ngày 2026-12-05 người dùng duyệt kế hoạch và yêu cầu triển khai trên nhánh có duy-tam, chỉ backend, chưa push. Các lựa chọn active chưa xác minh email, 409 duplicate và gate đã được duyệt cùng kế hoạch.

## Stage log

### Plan — 2026-12-05

- Status: DONE (kế hoạch DRAFT, chưa Cook).
- Dựa trên Scout gateway/auth cùng model/router/password helper/session/MFA/provisioning/error middleware và contract thực tế.
- Đề xuất POST /api/v1/auth/register và alias router; tạo user active emailVerifiedAt null; không tạo session/membership; tái sử dụng login/logout hiện có.
- Kế hoạch 8 task, 10 acceptance criteria, ma trận kiểm thử, index readiness, rollout gate và rollback.
- Chỉ viết plan/handoff; không sửa source/config, không tạo nhánh mới hoặc push/PR.
- Quyết định cần duyệt: đăng ký active ngay không xác minh email; 409 duplicate; password tối thiểu 12 ký tự/72 byte; không tự cấp vai trò teacher/student; gateway là công việc riêng.
- Recommended next: người dùng duyệt/chỉnh kế hoạch; chỉ sau đó mới Cook.

### Cook — 2026-12-05

- Status: DONE implementation and local verification; independent review/remote CI chưa thực hiện.
- Nhánh mới `feat/duy-tam-auth-registration-20261205` trong worktree `D:/SoftwareEngeering/duy-tam-gateway-auth-audit`, nền HEAD `b51c955bcb6d94c030f799adb60d84ca706a318a`. Thay đổi chưa commit, không push/PR/merge/deploy.
- T1–T7: đã thêm contract/examples, gate/config, strict DTO, public response, registration service/repository transaction, controller/router, migration preflight, README/env example/CI scope và tests.
- T8 local: npm test PASS 78/78 (bao gồm build); root typecheck PASS; OpenAPI/JSON/internal refs/workflow YAML PASS; git diff --check PASS. Kiểm tra lại typecheck Auth sau thay đổi format cuối: PASS.
- Không thay frontend, Tenant source, gateway hoặc lockfile so với baseline. Các tài liệu Scout/Plan chưa commit từ lượt trước được giữ nguyên ngoài cập nhật phê duyệt và handoff.
- Thay đổi nhỏ so với danh sách file Plan: thêm integration cases vào `services/auth-service/test/security.integration.test.ts` để kiểm tra gate và fault injection trên app trong cùng process, không tạo production test hook. Sửa email mẫu từ .test sang .com để tương thích Joi email validator hiện có.
- Đã sửa fixture ban đầu thiếu courseId bằng tenant/course Mongo thật; lần chạy đầy đủ sau đó tất cả đạt. Typecheck trước build trên checkout mới thiếu shared dist; sau npm test build và chạy lại typecheck đã đạt.
- Không cài package mới hoặc nâng version. npm ci từ lockfile đã thành công; lần sandbox đầu gặp lỗi npm và được chạy lại ngoài sandbox.
- Báo cáo: `docs/reports/2026-12-05/2026-12-05-auth-public-registration-cook.md`.
- Remaining: independent review nếu yêu cầu, CI remote sau khi người dùng cho phép push. Mở gate/deploy cần xác nhận vận hành riêng; email verification và gateway/frontend integration vẫn ngoài phạm vi.
