# Kong Gateway custom OPA authorizer

Kong là edge gateway của hệ thống. OPA quyết định authorization trước khi Kong chuyển request đến business service.

## Prerequisites

Mẫu này dùng custom plugin `opa-authorizer`, nên không phụ thuộc Kong OPA plugin Enterprise. Điền image Kong OSS và port vào `.env` từ `.env.example` trước khi chạy.

## Run locally

```powershell
docker compose --env-file .env up
```

Kong chạy DB-less, build custom plugin từ `kong/plugins/opa-authorizer` và nạp route/plugin từ `kong/kong.yml`. OPA chạy độc lập và nạp policy Rego từ `opa/policies`.

## Current status: AS-IS, TO-BE and GAP

### AS-IS

- Kong is configured DB-less with the custom `opa-authorizer` plugin. The existing tenant, billing and notification routes call OPA; the checked-in Rego policy defaults to deny and contains no allow rule, so these protected routes currently deny.
- The `/api/identity/auth` route points to `identity-service` and has no OPA plugin. In this repository, `identity-service` is a health-only skeleton; this route declaration does not establish that an authentication API is available.
- The gateway configuration does not install or demonstrate a Kong authentication plugin, JWT verifier, or token introspection integration. Do not treat client-supplied `X-User-Id` or `x-authenticated-*` headers as verified identity.
- Kong Admin is published on the host loopback address. OPA is attached to the gateway Docker network and has no published host port. This describes the Compose configuration; it is not a runtime reachability test.
- `fail_open` remains in the plugin schema for configuration compatibility, but the handler always fails closed on OPA dependency/response errors, regardless of its configured value. The setting is deprecated and ignored.

### TO-BE

Thanh Tâm V4 describes Auth as the identity owner and Tenant as the owner of tenant membership. Those are design decisions, not evidence that Gateway authentication or policy-data integration is implemented here.

### GAP

There is no demonstrated trusted identity context from Gateway to OPA, no verified end-to-end authentication flow, and no active OPA allow policy. The identity route target does not match the repository's implemented Auth business service. Resolve these gaps with the relevant owners before relying on protected routes or claiming production readiness.

## Authorization flow (configured behavior)

```text
Client -> Kong -> opa-authorizer (protected routes) -> OPA default-deny decision
```

Route được khai báo không chứng minh backend API đã sẵn sàng. Cấu hình hiện tại chưa chứng minh Gateway E2E hoặc authentication production-ready. Không sử dụng header do client tự gửi làm nguồn quyền hạn.

## Adding a protected service

1. Chỉ thêm route sau khi backend và contract đã được xác minh, có owner phê duyệt.
2. Gắn `opa-authorizer` cho route cần authorization và giữ mặc định deny.
3. Viết test cho policy hiện có trước khi thay đổi policy. Không bật allow chỉ để route có vẻ hoạt động.
4. Xác nhận backend dùng cùng network `saas-gateway` và không tin header nhận dạng do client gửi.
5. Giữ route public (ví dụ login hoặc health check) tách biệt; route khai báo không có nghĩa API đích đã được triển khai.

## Custom plugin

`handler.lua` gọi OPA trong Kong access phase. `schema.lua` xác thực URL OPA, timeout, trạng thái lỗi và danh sách header có thể forward. `fail_open` chỉ được giữ để tương thích cấu hình và không còn mở request khi OPA lỗi. Header chỉ được đưa vào OPA khi được cấu hình trong allowlist; giá trị đó vẫn không phải bằng chứng xác thực nếu được khai báo bởi client.
