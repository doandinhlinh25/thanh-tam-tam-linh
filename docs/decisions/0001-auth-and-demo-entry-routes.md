# 0001 — Entry cho tài khoản thật và demo

- Date: 2026-12-05.
- Status: **ACCEPTED**, giới hạn ở hai entry routes.
- Approved by: user trong Brainstorm task `2026-12-05-fe-transport-auth-session-login`.

## Context

`/login` hiện là form persona demo. Tính năng đang được khảo sát bổ sung đăng nhập account thật, trong khi workspace còn dùng dữ liệu demo. Cần xác định entry rõ ràng để các phần Auth và học tập sau này không dùng persona làm danh tính server.

Nguồn: [Scout](../reports/2026-12-05/2026-12-05-fe-transport-auth-session-login-scout.md), [Brainstorm](../reports/2026-12-05/2026-12-05-fe-transport-auth-session-login-brainstorm.md).

## Decision

User chọn:

> Login thật tại /login; chuyển entry demo sang /demo/login (đề xuất)

Giữ `/login` làm entry tài khoản thật và dùng `/demo/login` làm entry demo. Đây là quyết định được duyệt cho việc lập kế hoạch; chưa có source thay đổi để áp dụng routes.

## Consequences

- Plan cần phân biệt điều hướng/guard cho phiên thật và demo, cập nhật link và regression tests tương ứng.
- Các feature thật tiếp theo dùng entry Auth thật; demo tiếp tục có entry được gọi tên rõ ràng.
- Quyết định này không duyệt endpoint mới, gateway activation, tenant role mapping hoặc chuyển workspace sang dữ liệu thật.
- Trang `/account`, alias signup, kiến trúc transport/session, phạm vi MFA/logout và mốc live vẫn là proposal ở Brainstorm, chờ duyệt riêng cùng hướng triển khai.
