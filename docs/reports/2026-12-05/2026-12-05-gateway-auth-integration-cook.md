# Gateway Auth integration — implementation và evidence local

- Ngày: 2026-12-05.
- Kế hoạch: `docs/plans/2026-12-05/gateway-auth-integration.md`, người dùng đã duyệt.
- Nhánh: `feat/duy-tam-gateway-auth-integration-20261205`.
- Base HEAD: `406cc4a983925550d28ee1967fd0e92cd902b881`; thay đổi mới hiện ở working tree, chưa commit/push.
- Main đã fetch: `365ca45a34c609962f05836fb3ecd0b0118258b4`. PR #25 vẫn mở/chưa merge khi kiểm tra lúc bắt đầu Cook; nhánh gateway chứa dependency registration này.

## Kết luận

Đã triển khai phần code/config/test fixture/CI của gateway Auth, chỉ backend.
85 kiểm thử backend/config và typecheck đã đạt. **Chưa có bằng chứng Kong HTTPS
runtime/E2E đạt**, vì máy không có Docker Engine/CLI, Docker Desktop hoặc WSL cài
sẵn. Không gọi static tests hoặc native Auth integration là Kong runtime evidence.
CI remote và review độc lập cũng chưa thực hiện; chưa push theo yêu cầu người dùng.

## Thay đổi theo task

| Task | Implementation | Trạng thái |
| --- | --- | --- |
| T1 | Contract OpenAPI exposure metadata, JSON sequence và kiểm tra dependency #25 | DONE |
| T2 | Kong exact HTTPS routes cho register/login/login-2fa/logout/me/csrf; strip_path=false, connect/read/write timeout và retries=0 | Code + static PASS; Kong parse pending |
| T3 | Auth trusted exact IP config, Origin/CSRF không đổi; network/IPAM/TLS/proxy env, preflight và security tests | Native backend/config PASS |
| T4 | Fixture Kong/OPA/Auth production/Mongo replica set, cert/secret runtime riêng, bootstrap và runner | Code/syntax/static PASS; Docker execution BLOCKED |
| T5 | HTTPS registration/session/logout/MFA, cookie/CORS/CSRF và negative route cases | Test code present; runtime BLOCKED |
| T6 | Hai client IP, forged headers, rate limits, OPA/connect/read/Mongo fault phases và backend regression | Native proxy/regression PASS; Kong fault phases BLOCKED |
| T7 | Gateway CI workflow, exact scope allowlist, README/env example và examples | Files/parse PASS; CI remote NOT RUN |
| T8 | Local checks/diff/self inspection và báo cáo | PARTIAL; Docker E2E/independent review outstanding |

## Hành vi và boundaries

- Gateway chỉ chuyển các endpoint canonical đã thống nhất qua HTTPS; path/method
  allowlist không mở admin/internal/health hoặc mọi Auth operation.
- Auth giữ password/JWT/current-session/MFA/Origin/CSRF/CORS; không có Kong JWT
  issuance thay thế và không biến me/csrf thành tài nguyên ẩn danh.
- Giữ OPA deny-all/fail-closed cho business services. Không triển khai lại Tenant
  membership hoặc CourseService authorization.
- Cookie, no-store và Retry-After không có plugin rewrite/cache/CORS thứ hai.
  Cookie Secure/HttpOnly/Strict của Auth không bị nới. Frontend vẫn demo.
- Auth trust proxy default false; chỉ exact IP hoặc /32,/128. Broad subnet, boolean
  trust-all và hop count bị từ chối. Native integration đã xác minh direct caller
  không spoof IP, trusted peer lấy đúng untrusted hop và không tin X-User-Id.
- Network profile cố định Kong/OPA IP để tránh tranh IP cấp động; preflight kiểm
  tra canonical subnet, không dùng bridge/network/broadcast, đúng internal 8080 và
  Auth /32 tương ứng. Không thao tác network production trong lượt này.
- Kong connect 3000ms, read/write 10000ms và retries=0. Auth response giữ nguyên;
  edge error 404/426/502/503/504 là lớp riêng, không SESSION_INVALID. Sau timeout
  không mặc định thao tác chưa commit.
- Access log format không body/header/query credential, gồm method/URI/status/
  latency/request ID. Runtime logs cần được xác minh thêm trên Docker như phần
  còn lại của fixture; không có telemetry production được bật trong lượt này.

## Verification thực tế

| Check | Kết quả |
| --- | --- |
| npm test | PASS, exit 0, 85/85; bao gồm build |
| Root source/config tests | 16/16, gồm 5 gateway config cases |
| Shared common/http tests | 4/4 + 1/1 |
| Platform Auth/Tenant integration | 15/15 |
| Auth unit/security/feature integration | 41/41 |
| Actor Delegation/session/membership integration | 8/8 |
| npm run typecheck | PASS, exit 0 |
| node --test test/gateway-auth-config.test.js sau chỉnh preflight/image pin | PASS 5/5 |
| node --check scripts/gateway-auth.mjs và test/gateway-auth.e2e.mjs | PASS |
| Parse production/test Compose, Kong/OpenAPI/workflow YAML và JSON example | PASS (không thay thế Docker/Kong schema validation) |
| git diff --check | PASS |
| diff HEAD -- apps/web package-lock.json services/tenant-service | Rỗng |
| npm run gateway:auth:check | BLOCKED/nonzero: Docker Engine + Compose unavailable |
| npm run test:gateway-auth | BLOCKED/exit 1 trước khi tạo stack hoặc secret |
| Kong config parse, Docker compose config/runtime và HTTPS E2E | NOT VERIFIED |
| Remote CI / independent reviewer | NOT RUN |

Native integration dùng MongoDB 7.0.24 replica set tạm. Log test local ở
`.test-data/gateway-backend-regression.log`; runtime attempt ở
`.test-data/gateway-runtime-attempt.log`, cả hai bị ignore. Không gọi chúng là
kết quả CI. Sau các thay đổi cuối chỉ sửa JS preflight/static checks và docs;
gateway config suite được chạy lại. Không có thay đổi TS nghiệp vụ sau full suite.

## Build-input verification và điều chỉnh

Kiểm tra manifest Docker registry bằng anonymous token chỉ trong process memory:

- library/kong:3.10 và :3.10.0 trả HTTP 404.
- library/kong:3.9.1 trả HTTP 200, có Linux amd64; pin manifest digest
  `sha256:76c14b93e989f7f4418039f7f9789ca32564016211c86ac1a18022f4788e7b9c`.
- openpolicyagent/opa:1.3.0 trả HTTP 200; pin digest
  `sha256:e02dc1957f7a4195f0724762269dfe3309f13344629e0c926316a7cf72233af5`.

Giữ Kong OSS dòng 3, không thêm Enterprise/licensing. Pin image chỉ chứng minh
build input tồn tại, không chứng minh plugin/schema/TLS đã chạy. Fixture bootstrap
Mongo riêng là helper cần thiết để chỉ khởi tạo Auth app user; không đưa các
service Document/PostgreSQL/Redis/S3 vào stack test Auth. Không thêm npm dependency.
index.ts không cần đổi: app import đã validate proxy config trước khi có listener.

## Files và bước tiếp theo

Source/config chính: Kong YAML/compose/env/README; node compose/env; Auth app,
trusted-proxy config/env/README và hai test files. Test/automation: gateway fixture
compose/mongo-init, `scripts/gateway-auth.mjs`, hai gateway test files, package
scripts và hai workflows. Contract/docs: Auth OpenAPI, gateway examples, plan,
handoff và báo cáo này. Không thay .env thật, secret, frontend hoặc Tenant source.

Khi có Docker: chạy `npm run gateway:auth:check`, sau đó
`npm run test:gateway-auth`; xử lý mọi lỗi Kong/Compose/schema/runtime thực tế rồi
lưu report/sanitized evidence gắn exact commit. Không skip thành PASS nếu thiếu
Docker. CI job đã chuẩn bị nhưng chỉ được push/PR khi người dùng yêu cầu.

Trước rollout thật cần review independent và staging, xác nhận TLS/Origin/site,
trusted LB/Kong peer topology, network không xung đột và readiness của #25; không
tự mở registration gate. Rollback riêng routing/proxy settings, giữ account/
session/audit/index; không tắt OPA, trust-all hoặc down -v môi trường thật.

Nguồn đối chiếu kỹ thuật: [Kong routes](https://developer.konghq.com/gateway/entities/route/),
[configuration](https://developer.konghq.com/gateway/configuration/) và
[DB-less config reload](https://developer.konghq.com/gateway/db-less-mode/).
