# Kong Gateway custom OPA authorizer

Kong là edge gateway. Auth tự kiểm tra password/JWT/session/Origin/CSRF cho các
route Auth mới. OPA vẫn bảo vệ các business service như cấu hình hiện tại.
Tenant/course reads đã có route Kong HTTPS và real Auth/Tenant fixture trong PR 2B; xem bảng route bên dưới và evidence handoff. FE adapter, browser/SameSite và deployment vẫn là các gate riêng.

## Prerequisites

Mẫu này dùng custom plugin `opa-authorizer`, nên không phụ thuộc Kong OPA plugin Enterprise. Điền image Kong OSS và port vào `.env` từ `.env.example` trước khi chạy.

## Run locally

```powershell
docker compose --env-file .env up
```

Kong chạy DB-less, build custom plugin từ `kong/plugins/opa-authorizer` và nạp route/plugin từ `kong/kong.yml`. OPA chạy độc lập và nạp policy Rego từ `opa/policies`.

## Authorization flow

```text
Client -> Kong authentication -> opa-authorizer -> OPA policy decision -> business service
```

Luồng Auth mới dùng `auth-service`; `identity-service` hiện chỉ có health, nên route
identity cũ không phải login API. `tenant-service` sở hữu membership user-tenant.
OPA không truy cập trực tiếp database Auth/Tenant. Không thay ACL hoặc membership
trong đợt gateway này.

Policy mặc định hiện là deny-all. Khi tích hợp authentication, chỉ dùng identity context do Kong hoặc identity provider đã xác thực. Không sử dụng header do client tự gửi làm nguồn quyền hạn.

## Adding a protected service

1. Thêm Kong Service và Route vào `kong/kong.yml`.
2. Gắn plugin `opa-authorizer` theo mẫu `tenant-service`.
3. Mở rộng `opa/policies/authz.rego` và thêm test policy.
4. Đảm bảo service chạy cùng network `saas-gateway` với Kong.
5. Không gắn OPA vào route public như login, refresh token hoặc health check; các route này phải được khai báo tách biệt.

## Custom plugin

`handler.lua` gọi OPA trong Kong access phase. `schema.lua` xác thực URL OPA, timeout, fail-open/fail-closed và danh sách header identity được phép gửi tới OPA. Plugin mặc định fail-closed và không chuyển toàn bộ request header, đặc biệt là credential, tới OPA.

## Tenant/course read routes v1

Kong exposes only these authenticated reads through `tenant-service:8080`; session and current membership/course ACL remain in Auth/Tenant, not Kong or client headers. The service uses one credentialed CORS owner and sends no session cookie:

| Methods | Path | Scope |
| --- | --- | --- |
| GET/HEAD/OPTIONS | `/api/v1/tenants` | Current actor's active tenant memberships |
| GET/HEAD/OPTIONS | `/api/v1/tenants/{tenantId}` | Current membership in that tenant |
| GET/HEAD/OPTIONS | `/api/v1/tenants/{tenantId}/courses` | Current Tenant course read policy |
| GET/HEAD/OPTIONS | `/api/v1/tenants/{tenantId}/courses/{courseId}` | Current Tenant course read policy |

The configured Kong entry uses HTTPS-only exact segment shapes, preserves path/query, has finite 3s/10s upstream timeouts and retries disabled. ID validation, session, no-store, response envelopes and ACL remain service responsibilities. Writes, extra suffixes, admin/internal/health and legacy `/api/tenants` do not inherit these routes. Legacy business routes retain OPA deny/fail-closed. Gateway no-route/upstream failures use Kong status/body, not the Tenant envelope. See [Tenant service contract](../../services/tenant-service/README.md), [OpenAPI](../../contracts/openapi/tenant-course.v1.yaml) and [boundary decision](../../docs/decisions/0002-public-tenant-course-read-boundary.md).

Configured gateway and isolated HTTPS test evidence do not mean deployed or browser-verified; FE activation remains separately gated.

## Auth routing contract

Kong chuyển nguyên path tới `auth-service:8080`, chỉ qua HTTPS:

| Method | Path | Auth enforcement |
| --- | --- | --- |
| POST | `/api/v1/auth/register` | Gate, Origin, validation/rate limit |
| POST | `/api/v1/auth/login` | Origin, password, session/MFA |
| POST | `/api/v1/auth/login/2fa` | Challenge/factor; 202 chưa cấp session |
| POST | `/api/v1/auth/logout` | Origin, session-bound CSRF, revoke/clear cookie |
| POST | `/api/v1/auth/password/forgot` | Origin, rate limit theo IP và email; luôn trả cùng thông điệp (thời gian xử lý không cố định) |
| POST | `/api/v1/auth/password/reset` | Origin, rate limit, token một lần; thu hồi phiên, xóa cookie |
| GET/HEAD | `/api/v1/auth/me` | JWT và current server-side session |
| GET/HEAD | `/api/v1/auth/csrf` | JWT và current server-side session |

`password/forgot` và `password/reset` giới hạn tốc độ theo IP client: đặt
`AUTH_TRUSTED_PROXY_CIDRS` đúng IP Kong, nếu không mọi người dùng chung một bộ đếm của IP Kong
(10 lần quên mật khẩu/15 phút cho cả hệ thống).

OPTIONS được route trên đúng các path trên, do Auth CORS xử lý. Không mở blanket
Auth prefix, `/admin/**`, `/internal/**` hoặc health. Alias admin vẫn tồn tại nội bộ.
Không gắn OPA/Kong JWT plugin lên Auth; me/csrf vẫn được Auth bảo vệ. Business OPA
deny-all và fail-closed giữ nguyên. HTTP gọi route Auth nhận Kong 426 yêu cầu HTTPS.

Giữ Cookie/Origin/X-CSRF-Token, Set-Cookie/no-store/Retry-After. Không đổi
domain/path/HttpOnly/SameSite; production cookie Secure đòi HTTPS. Frontend triển
khai sau cần site/scheme phù hợp SameSite=Strict; không nới Origin/CSRF để tích hợp.
Không thêm CORS plugin thứ hai hoặc cache Auth routes.

Auth giữ status/body 201/200/202/400/401/403/409/429/5xx. Gateway no-route trả JSON
404; connect failure 502/503, read timeout 504; không đổi thành SESSION_INVALID.
Upstream Auth connect 3000ms, read/write 10000ms, retries=0. Sau timeout thao tác
có thể đã commit; không tự replay register/login/MFA/logout. Access log chỉ chứa
method, URI không query, status, latency và request ID, không body/header credential.
Không gửi password/token trong query string.

## Deployment preflight

Env example pin Kong OSS 3.9.1 và OPA 1.3.0 bằng digest. Tag cũ `kong:3.10` trả
404 khi kiểm tra registry ngày 2026-12-05; không tự chuyển sang bản EE. Fixture
nhắm Linux amd64. Không commit `.env`, TLS key hoặc secret thật.

- `KONG_TLS_DIR`: đường dẫn tuyệt đối ngoài Git chứa cert.pem/key.pem đọc được
  bởi Kong. Không dùng test cert/CA cho production.
- `GATEWAY_NETWORK_SUBNET`: subnet canonical không xung đột mạng đang có.
- `KONG_INTERNAL_IP`, `OPA_INTERNAL_IP`: hai IP khác nhau trong subnet, không
  dùng network/broadcast hoặc địa chỉ bridge gateway. Cố định cả hai để tránh
  tranh IP cấp động lúc startup.
- Node profile dùng SERVICE_PORT=8080. Node env đặt
  `AUTH_TRUSTED_PROXY_CIDRS=<KONG_INTERNAL_IP>/32`; Auth example cũng có biến này.
- Auth chỉ tin exact peer IP hoặc /32, /128; default rỗng không trust proxy.
  Không trust private subnet, all IP hoặc số hop. Kong không tin X-Forwarded-*
  từ client trực tiếp. Nếu có LB trước Kong, phải xác nhận trust topology riêng.
- Auth/Mongo không public port; Admin API/HTTPS bind loopback cho local. Ingress
  production và việc đổi network đang dùng cần review/rollout riêng.

Chạy từ repository root sau khi điền env local tương ứng:

```powershell
npm run gateway:auth:check -- --deployment --env-file infrastructure/gateway/.env --env-file infrastructure/node/.env
docker compose --env-file infrastructure/gateway/.env -f infrastructure/gateway/compose.yaml config --quiet
docker compose --env-file infrastructure/gateway/.env -f infrastructure/gateway/compose.yaml up -d --build
docker compose --env-file infrastructure/node/.env -f infrastructure/node/compose.yaml up -d --build
```

Preflight không in secret; process env ưu tiên hơn env file. Không xóa/recreate
shared network để vượt lỗi IPAM. Auth vẫn cần Mongo replica set, JWT/MFA/service
config và ALLOWED_ORIGINS đúng môi trường. Đăng ký mặc định đóng; mở gate chỉ sau
email-index readiness và duyệt rollout. Browser không cần giữ service credentials.

## Docker integration và CI

```powershell
node --test test/gateway-auth-config.test.js test/gateway-tenant-course-config.test.js test/operations-config.test.js test/tenant-course-contract.test.js
npm run gateway:auth:check
npm run test:gateway-auth
```

E2E cần Docker Engine/Compose và OpenSSL có SAN support. Windows có thể đặt
OPENSSL_BIN trỏ Git/OpenSSL. Không có Docker thì command exit nonzero/BLOCKED,
không skip thành PASS. Runtime evidence ở Cook report được tạo từ Docker fixture cô lập.

Fixture dùng project/network/volume riêng `duy-tam-gateway-<random>`, production
Auth/Tenant runtime, Mongo replica set với database credential riêng cho từng
service và runtime cert/secrets trong `.test-data` bị ignore. Auth/Tenant dùng
cùng Node image build tuần tự; Kong build sau image Node. Chỉ production Kong
routes được mount, không route test thay thế hoặc production test hook. HTTPS
client tin CA test, không tắt certificate validation/Secure. MFA seed trong DB
fixture; hai client IP thật kiểm chứng rate limit/forged headers. Tenant/Auth/
OPA/Kong failure và recovery được cô lập; real Auth/Tenant HTTPS tests gồm
boundary, role, query, revocation và fault matrix. Đây là HTTP integration,
không phải frontend browser E2E.

Runner cleanup đúng project nó tạo. Report/steps/sanitized logs ở thư mục runtime;
CI không upload .env hoặc private key. `gateway-auth.yml` chạy Auth + Tenant Docker E2E và cleanup;
`auth-features.yml` giữ hồi quy backend. Chưa chạy CI remote khi chưa được phép push.

Rollback riêng route/proxy settings đã validate, giữ account/session/audit/index,
không tắt OPA hoặc trust-all. Có thể đóng registration gate; không dùng down -v
hoặc xóa network môi trường thật. Không triển khai production hoặc auto-merge.

Contract: `contracts/openapi/auth-account.v1.yaml`; mẫu HTTP:
`contracts/examples/gateway-auth.v1.json`. Đối chiếu
[Kong Routes](https://developer.konghq.com/gateway/entities/route/),
[configuration](https://developer.konghq.com/gateway/configuration/) và
[DB-less reload](https://developer.konghq.com/gateway/db-less-mode/).
# Dashboard, feedback and document operations routes

The declarative config includes exact HTTPS public read paths and POST reprocess,
with retries disabled. Internal summary/authorization/worker endpoints remain
private. Services enforce live session, Tenant ACL and mutation CSRF; existing
OPA-protected business routes retain their guards. Optional Chat/Document network
attachment: `infrastructure/operations/compose.yaml`. See
[backend operations rollout and verification limits](../../docs/architecture/backend-operations-v1.md).
These added routes have static checks; their Docker/Kong E2E is not yet verified.


## Course document deletion (L04 Platform)

The Document operations upstream now includes separate HTTPS routes for
`DELETE /api/v1/courses/{courseId}/documents/{documentId}` and
`GET /api/v1/courses/{courseId}/documents/{documentId}/deletion`, plus OPTIONS.
Paths use the same schema-valid `~/…$` regex form as existing Kong routes; DELETE never matches the status suffix.
The existing no-retry and unstripped-path upstream settings apply. Services keep
responsibility for current session/Tenant ACL/Origin/CSRF checks.

This is gateway wiring, not a Document deletion implementation. On baseline main
the handlers/cleanup are still pending with the Document owner. See the
[agreed decisions and owner handoff](../../docs/handoffs/2026-12-21-course-delete-platform.md).
Static routing and native Tenant tests do not prove live Kong/S3/vector cleanup.


## Public Chat routing

Kong forwards the existing Chat contract (`contracts/openapi/chat.yaml`) to
`chat-service:8000` over the private Gateway network. Public routes accept HTTPS
only and retain `/api/v1`, the original query and body:

| Method | Path | Purpose |
| --- | --- | --- |
| POST | /api/v1/courses/{courseId}/chat | Ask a course question |
| GET | /api/v1/conversations | List owned conversations |
| GET | /api/v1/conversations/{conversationId} | Read owned conversation history |
| DELETE | /api/v1/conversations/{conversationId} | Delete an owned conversation |
| POST | /api/v1/messages/{messageId}/feedback | Submit user feedback |
| POST | /api/v1/feedback | Existing legacy feedback contract |

OPTIONS is forwarded on each shape; Chat's existing CORSMiddleware owns the
preflight response and configured origin allowlist. Methods and request/response
schemas remain those in OpenAPI; there is no new streaming endpoint. Identifier
validation stays in Chat (including invalid course IDs and oversized IDs).

Forward the browser `tokenAdmin` cookie, selected `X-Tenant-ID`, `Origin`,
`X-CSRF-Token` for mutations, and UUIDv4 `Idempotency-Key` for course questions.
Kong preserves these headers and `X-Request-ID`; it neither supplies a trusted
user ID nor substitutes a service credential for the user's session. Chat still
verifies the live session, selected tenant/membership, `chat:ask`, conversation
ownership and feedback rules using its existing Tenant/Auth dependencies. GET
history retains its existing read authorization. Gateway adds no permissive OPA
policy and no alternate user authentication path.

Provision Chat's existing `TENANT_SERVICE_URL`, `AUTH_SERVICE_URL`,
`CHAT_SERVICE_TOKEN`, `CORS_ORIGINS` and other runtime configuration outside Git.
The operations compose already connects Chat to the Gateway network. No new
production secret or database migration is required by this route change.

The upstream connect/write/read timeouts are 3s/10s/90s. Retries are disabled for
all these operations to avoid duplicate questions/feedback. Chat responses and
status codes (including 401/403/409/422/429/503 and Retry-After) pass through.
A Kong transport failure may instead be a non-JSON 502/503/504; clients must not
assume every Gateway error has the Chat JSON envelope or retry mutations blindly.
Personal-document Chat is currently unavailable and is not routed. Internal LLM,
Retrieval, metrics, health, docs and OpenAPI are not exposed by these new routes.
Existing conversation-library and admin feedback routes remain unchanged.

### Verification boundary

`node --test test/gateway-chat-config.test.js` checks the operation/method matrix,
private-path exclusions, fixture isolation and the bounded upstream probe.
`npm run test:gateway-auth` requires Docker Engine/Compose and runs the existing
production Kong configuration with the new `chat-routing` TLS phase in CI.
That phase verifies body/query/header/status forwarding, OPTIONS, HTTPS-only
routing, denied methods/private paths and no retries using synthetic fixture
requests and a private upstream probe. The probe has no published port, uses a
random per-run control key, exists only in the test profile and is stopped after
the phase. It is not the production Chat application and does not test real
session/membership revocation, Mongo persistence, Retrieval or LLM completion.
Existing Chat authorization integration tests cover controller policy separately;
full Chat + dependencies E2E remains a separate deployment acceptance check.
A missing Docker runtime is BLOCKED, never a passing or silently skipped E2E.
