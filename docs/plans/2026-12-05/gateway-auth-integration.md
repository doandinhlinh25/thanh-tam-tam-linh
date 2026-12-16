# Plan: tích hợp Kong gateway với Auth registration/login/logout

- Task ID: `2026-12-05-gateway-auth-integration`
- Status: `APPROVED (by duy-tam, 2026-12-05)`
- Yêu cầu: lập kế hoạch tích hợp gateway với API đăng nhập, đăng ký, đăng xuất đã có; chỉ backend, giữ nguyên frontend, chưa code.
- Baseline: `feat/duy-tam-auth-registration-20261205` tại `406cc4a983925550d28ee1967fd0e92cd902b881`, working tree sạch khi bắt đầu Plan.
- Inputs: Scout `2026-12-05-gateway-auth-scout.md`, implementation report `2026-12-05-auth-public-registration-cook.md`, OpenAPI Auth và các cấu hình thực tế.
- Dependency: API đăng ký nằm trong PR #25; kế hoạch không giả định PR này đã merge vào main. Chưa kiểm tra lại trạng thái PR trong lượt lập kế hoạch.
- Chỉ tạo plan/handoff; không sửa source/config, tạo nhánh, commit, push, PR hoặc deploy.

## 1. Objective and background

Cho phép HTTP client đi qua Kong thật để đăng ký, đăng nhập thường/MFA, đọc tài khoản/CSRF và đăng xuất. Auth vẫn là nơi xác minh password/JWT/server-side session, Origin và CSRF. Gateway không cấp JWT khác hoặc tự coi session còn hiệu lực chỉ vì chữ ký token hợp lệ.

Đầu ra là luồng API client → Kong → Auth → MongoDB chạy thật với bằng chứng kiểm thử. Frontend demo giữ nguyên, không tuyên bố hành trình người dùng trên frontend đã được tích hợp.

## 2. Scope and non-goals

Trong phạm vi: Kong route/upstream, port/network, chuyển tiếp cookie/Origin/CSRF, CORS/preflight, timeout/retry, trusted client IP, TLS cho cookie Secure, Docker integration fixture, contract/examples/docs và CI.

Ngoài phạm vi: `apps/web/**`, email verification, OAuth/SSO, nghiệp vụ đăng ký mới, phân quyền/membership/course mới, gateway authentication/OPA tổng thể cho mọi business service, mở tất cả admin/internal endpoints, thay identity-service, deploy production hoặc merge PR.

Kế hoạch đề xuất chỉ công khai sáu endpoint canonical bên dưới. Không đưa alias admin ra edge trong đợt này. Backend alias vẫn tồn tại nội bộ để tương thích; không thay API admin create hoặc provisioning.

## 3. Current-state findings

| Verified | Evidence |
| --- | --- |
| Kong DB-less đã cấu hình, plugin OPA gắn theo từng service nghiệp vụ | `infrastructure/gateway/kong/kong.yml`, `compose.yaml` |
| Chưa có auth upstream; `/api/identity/auth` trỏ identity-service | `kong/kong.yml` |
| identity-service hiện chỉ health; chưa thể dùng route này để login | `services/identity-service/index.ts` |
| Kong route hiện dùng port 8080; node compose dùng SERVICE_PORT cấu hình riêng | `infrastructure/node/compose.yaml`, `.env.example` |
| Gateway tạo network saas-gateway, node compose tham gia network external cùng tên | Hai compose trên |
| Auth app chưa set trust proxy; rate limit và request metadata dùng req.ip | `services/auth-service/app.ts`, `middlewares/security.middleware.ts`, `helpers/request-metadata.helper.ts` |
| Auth kiểm tra Origin, CORS credentials, giới hạn JSON 32kb | `services/auth-service/app.ts`, `middlewares/security.middleware.ts` |
| Login HTTP 200 phát tokenAdmin HttpOnly/SameSite=Strict/Path=/; production thêm Secure. MFA HTTP 202 chưa cấp cookie/CSRF | Hai controller account và account-security trong Auth |
| Logout cookie hợp lệ đòi CSRF và thu hồi session; cookie thiếu/sai được clear theo contract hiện tại | `account-security.controller.ts:logoutGuard`, `account.controller.ts:logoutPost` |
| Register đã có gate mặc định đóng, trả 201 không cookie; account chưa verified/membership | `services/auth-service/services/registration.service.ts`, router và OpenAPI |
| OPA mặc định deny-all và fail-closed khi không gọi được dependency | Policy Rego và custom handler/schema trong gateway |
| Node Dockerfile production dùng NODE_ENV=production | `infrastructure/node/Dockerfile` |
| Sandbox fixture dùng NODE_ENV=test nên không đủ chứng minh cookie Secure production | `infrastructure/sandbox/compose.yaml` |
| Root test không chạy Kong container hiện tại; workflow Auth có scope allowlist | `package.json`, `.github/workflows/auth-features.yml` |
| Không tìm thấy docker trong PATH ở môi trường local khảo sát | `Get-Command docker` |

Unknown: ingress/TLS/proxy topology và CIDR deployment thực tế. Không suy đoán rằng các header forwarded do client gửi đáng tin. Không khẳng định gateway đang chạy hoặc CI đã đạt cho thay đổi chưa có.

## 4. Proposed design

### 4.1. Route contract và phân chia trách nhiệm

```text
HTTP API client --HTTPS--> Kong --HTTP trên network nội bộ--> auth-service:8080
                                                          --> Auth MongoDB replica set
```

| Method | Edge path | Upstream path | Enforcement |
| --- | --- | --- | --- |
| POST | /api/v1/auth/register | Giữ nguyên | Auth gate + Origin + validation/rate limit |
| POST | /api/v1/auth/login | Giữ nguyên | Auth password + Origin + rate limit + session/MFA |
| POST | /api/v1/auth/login/2fa | Giữ nguyên | Auth challenge/factor + Origin + rate limit |
| POST | /api/v1/auth/logout | Giữ nguyên | Auth Origin + session-bound CSRF nếu phiên hợp lệ + revoke |
| GET/HEAD | /api/v1/auth/me | Giữ nguyên | Auth JWT + current server-side session |
| GET/HEAD | /api/v1/auth/csrf | Giữ nguyên | Auth JWT + current session |
| OPTIONS | Chính xác các path trên | Giữ nguyên | CORS preflight do Auth xử lý |

Thêm upstream riêng tới auth-service, `strip_path=false`; exact path matching có anchor, không chỉ prefix `/api/v1/auth`. Tách route POST và route GET/HEAD, cho OPTIONS trên đúng path. Chọn cú pháp tương thích Kong image của repo và validate bằng Kong thật trước khi chốt. Test route có slash dư, suffix, encoded traversal, sai method, `/api/v1/authx`, `/internal/**`, `/admin/**` và health để tránh mở rộng ngoài allowlist. Không đặt `preserve_host=true` nếu không có nhu cầu đã xác minh.

Không gắn OPA hoặc Kong JWT plugin lên sáu endpoint Auth này. `/me` và `/csrf` vẫn bắt buộc JWT/session ở Auth; việc không gắn OPA không biến chúng thành tài nguyên ẩn danh. Logout giữ idempotent behavior hiện tại với cookie thiếu/sai. Giữ nguyên plugin/rule deny-all và fail-closed của Tenant/Billing/Notification. Không sửa lại membership hoặc course ACL.

Giữ route identity cũ nguyên vẹn để tránh làm thay đổi integration của người khác; README ghi rõ route này chưa phải Auth thật và không dùng cho luồng mới. Không proxy service credentials của Auth–Tenant ra client; client không cần AUTH_TENANT_TOKEN để login.

### 4.2. Network và internal port

- Dùng saas-gateway network hiện có; upstream resolve được DNS auth-service.
- Chuẩn hóa profile gateway/node nội bộ 8080 theo route hiện có. Nếu người chạy cung cấp SERVICE_PORT khác 8080, preflight báo lỗi thay vì startup một stack sai route. Không mặc định giả định Kong interpolate `${...}` trong declarative YAML.
- Auth và Mongo không publish port trực tiếp trong profile integration. Admin API Kong chỉ loopback cho local; không để public. OPA/Mongo giữ nội bộ.
- Compose gateway cần cấu hình IPAM và IP nội bộ riêng cho Kong bằng biến được validate. Auth trust đúng IP Kong dạng /32 hoặc /128; không trust cả private subnet/all hops. Trước khi áp dụng vào network đang tồn tại phải kiểm tra subnet/IP không xung đột; không tự xóa/recreate network môi trường thật.
- Biến đề xuất: GATEWAY_NETWORK_SUBNET, KONG_INTERNAL_IP trong gateway example; AUTH_TRUSTED_PROXY_CIDRS trong Auth example. Giá trị local được tạo cho fixture; giá trị production do người vận hành cung cấp ngoài Git.

### 4.3. Client IP và forwarded headers

Thêm config Auth parse danh sách IP/CIDR trusted proxy. Default rỗng = không trust. Dữ liệu cấu hình sai phải fail startup; không chấp nhận `true`, `*`, `0.0.0.0/0`, `::/0` hoặc trust theo số hop chung cho mọi đường đi.

Kong không tin X-Forwarded-For/X-Real-IP/X-Forwarded-Proto do client trực tiếp gửi. Auth chỉ dùng forwarded chain khi socket peer là proxy đã cấu hình. Integration phải chứng minh thay header giả không đổi rate-limit subject/IP audit; hai client IP thật khác nhau không bị gom thành IP Kong. Không dùng header identity/role client tự gửi làm danh tính, và không đặt gatekeeper authentication mới dựa vào header đó.

Deployment có load balancer trước Kong cần danh sách trusted peer cụ thể của LB ở Kong và test thêm đúng topology. Không đặt trust toàn bộ RFC1918 để tiện chạy; nếu chưa biết topology production thì chỉ hoàn thiện profile local/CI, ghi dependency rollout.

### 4.4. Cookie, Origin, CSRF và CORS

- Chuyển nguyên Cookie, Origin, X-CSRF-Token, Content-Type tới Auth; giữ Set-Cookie, Cache-Control:no-store và Retry-After trên response. Không đưa token vào query string hoặc trả JWT trong body.
- Không đổi tên/domain/path/HttpOnly/SameSite của cookie hiện có; Kong không strip/sửa cookie. Login/MFA complete và logout clear phải có cùng thuộc tính cookie.
- Auth tiếp tục sở hữu Origin/CSRF/CORS. Không thêm plugin CORS thứ hai gây duplicate header. OPTIONS tới đúng upstream để app CORS xử lý trước session guard.
- Origin hợp lệ có ACAO tương ứng + credentials; không dùng ACAO wildcard cùng credentials. Origin sai ở POST bị Auth từ chối. OPTIONS sai Origin có thể trả status bình thường nhưng không có ACAO hợp lệ; không diễn giải status 200 preflight thành quyền truy cập.
- Không kiểm tra CSRF trước login/register hoặc trước hoàn tất MFA vì chưa có session; logout phiên hợp lệ vẫn bắt buộc CSRF như hiện tại.
- Production Auth bật cookie Secure, nên fixture bắt buộc có HTTPS termination ở Kong. Dùng certificate local có SAN phù hợp và CA được test client tin; không tắt certificate validation hoặc đặt NODE_TLS_REJECT_UNAUTHORIZED=0.
- Thiết kế deploy tương lai cần frontend và gateway cùng site/scheme phù hợp SameSite=Strict, ưu tiên reverse proxy cùng site. Đợt này không đổi frontend origin hoặc cookie policy để che lỗi topology. Cross-site browser flow chưa được cam kết hỗ trợ.

### 4.5. Status/error, timeout và logging

Pass-through nguyên status/body của Auth: register 201; login 200 hoặc MFA 202; sai credential/session 401; Origin/CSRF/gate 403; duplicate 409; rate limit 429; lỗi Auth 5xx. Không biến dependency lỗi thành 401 hoặc tự redirect HTML tới login.

Đề xuất connect_timeout=3000ms, read/write_timeout=10000ms và retries=0 trên Auth upstream, có kiểm tra schema theo image được pin. Không tự retry POST register/login/MFA/logout: timeout sau commit có thể nghĩa account/session đã được tạo hoặc đã revoke. Client phải kiểm tra trạng thái/login lại phù hợp, không tự coi timeout là thất bại không có side effect.

Khi không có route: giữ Kong 404. Khi upstream không kết nối hoặc timeout: ghi nhận contract edge riêng bằng HTTP 502/503/504 tương ứng tình huống thực tế và body JSON Kong chuẩn. Không bọc lại lỗi gateway thành Auth `code:error` giả hoặc đổi mọi 5xx thành SESSION_INVALID. Test chỉ chấp nhận status thực tế đã ghi trong contract theo pinned image; ghi rõ lớp gateway vs Auth. Không yêu cầu xây error plugin riêng trong đợt này.

Log tối thiểu method, route/service, status, latency và request ID sẵn có/được chuẩn hóa. Không log request body, Cookie/Set-Cookie, password, OTP, challenge token hoặc Authorization. Failure injection không được làm lộ upstream credentials. Giữ No-store của Auth; không bật cache Auth route.

### 4.6. Docker E2E cô lập

Thêm fixture riêng chỉ gồm Kong/custom plugin, OPA, Auth production-mode, Mongo replica set có application credentials riêng, bootstrap và test runner. Dùng production kong.yml làm nguồn route thực thi; override chỉ network/ports/cert/env phục vụ fixture, không viết một bộ Auth routes test riêng thay cho cấu hình thật.

Tái sử dụng Node image/build và Mongo bootstrap/permission helpers hiện có khi phù hợp; không kéo Document/PostgreSQL/Redis/S3 vào chỉ để kiểm thử Auth. Nếu bootstrap helper hiện có tạo user cho domain khác, credential đó vẫn chỉ là fixture tổng hợp nội bộ, không mở rộng business services trong stack.

Runner điều khiển fixture tạo user MFA bằng dữ liệu test/hàm hiện có, không thêm test-only endpoint trong production. Mọi assertion registration/login/logout/me đi qua Kong HTTPS. Kiểm tra Secure-cookie bằng client có cookie jar và CA tin cậy; đây là HTTP integration, không phải frontend browser E2E. Runner có thể dùng DB connection riêng để kiểm chứng audit/session và seed fixture, không dùng nó thay thế API assertions.

Stack dùng project name/volume/network riêng, credentials và test cert sinh ngẫu nhiên tại runtime dưới .test-data bị ignore; không dùng database/secret của dev hoặc production. Health/readiness có timeout giới hạn, cleanup chỉ tài nguyên đúng project được tạo cho test. Khi lỗi giữ log đã lọc secret và báo cáo.

## 5. Files and components affected

| Path | Planned change | Task |
| --- | --- | --- |
| infrastructure/gateway/kong/kong.yml | Exact Auth routes/upstream/timeouts/retries; giữ business OPA | T2 |
| infrastructure/gateway/compose.yaml | Network/IP/TLS mount và cấu hình Kong phù hợp | T3–T4 |
| infrastructure/gateway/.env.example | IPAM/IP và TLS path/port variables, không secret | T3–T4 |
| infrastructure/node/compose.yaml; .env.example | Quy tắc internal 8080 và chuyển trusted proxy config cho Auth | T3 |
| services/auth-service/configs/trusted-proxy.config.ts (mới) | Validate/trả allowlist proxy, fail closed | T3 |
| services/auth-service/app.ts; index.ts | Áp dụng trust proxy và validate khi startup; không đổi nghiệp vụ | T3 |
| services/auth-service/.env.example; README.md | Biến trust proxy và trách nhiệm security | T3, T7 |
| services/auth-service/test/security.integration.test.ts | Direct/untrusted proxy, spoofing và compatibility regression | T3, T6 |
| infrastructure/gateway/test/compose.yaml (mới) | Stack test Kong/Auth/Mongo/OPA cô lập | T4 |
| scripts/gateway-auth.mjs (mới) | Init/check/up/run/down fixture, validate môi trường, evidence sạch | T4–T6 |
| test/gateway-auth-config.test.js (mới) | Route scope, timeout/retry, OPA, port/network invariants | T2–T3 |
| test/gateway-auth.e2e.mjs (mới) | Real HTTP integration, cookie/MFA/revocation/proxy failure | T5–T6 |
| package.json | Script proposed test:gateway-auth gọi runner; không thay script npm test thành Docker bắt buộc | T4 |
| .github/workflows/gateway-auth.yml (mới) | Docker integration, evidence và cleanup trên CI | T7 |
| .github/workflows/auth-features.yml | Bổ sung allowlist chính xác cho diff gateway, không bỏ các check cũ | T7 |
| infrastructure/gateway/README.md | Contract route, commands, topology, rollout/rollback | T1, T7 |
| contracts/openapi/auth-account.v1.yaml | Ghi deployment qua gateway, không sửa schema nghiệp vụ | T1, T7 |
| contracts/examples/gateway-auth.v1.json (mới) | Header/cookie/status/error và curl/HTTP sequence tổng hợp | T1, T7 |
| docs/handoffs/2026-12-05-gateway-auth-integration.md | Quyết định và evidence theo stage | T1–T8 |

Không thay dependencies/lockfile nếu không có nhu cầu đã xác minh. Không đổi models, migration hay database schema Auth trong đợt gateway. TLS cert/key/.env thật chỉ ở runtime bị ignore, không Git.

## 6. Ordered implementation tasks

| ID | Task | Files | Verify with | Expected | Depends on |
| --- | --- | --- | --- | --- | --- |
| T1 | Chốt route/status/trust/TLS contract, kiểm tra PR #25 và branch base | Docs/contract/example/handoff | Đối chiếu router và Git/API state | Không giả định register đã có trên main; contract không tự mở admin/internal | Duyệt kế hoạch |
| T2 | Thêm upstream/exact routes, pass-through, timeout/retries=0 | Kong YAML, config test | node --test test/gateway-auth-config.test.js (file mới); Kong declarative parse trong fixture | Chỉ sáu endpoints đúng method, không thay OPA business | T1 |
| T3 | Nối network/8080, validate trusted proxy/IP, middleware behavior | Compose/env/Auth config/app/index/security tests | npm run typecheck; npm run test:auth-features; config tests | Không trust XFF client; IP audit/rate-limit đúng; direct API cũ vẫn chạy khi default trust rỗng | T1–T2 |
| T4 | Fixture production-mode + TLS + Mongo replica set + runner | Test compose/script/package | docker compose ... config --quiet; Kong config parse; readiness | Stack riêng, Auth/Mongo không public, CA hợp lệ, default gate đóng | T2–T3 |
| T5 | Happy/error Auth lifecycle và MFA qua Kong | E2E runner/example | Script test:gateway-auth (sẽ thêm ở T4) | 201/200/202, cookie/CSRF/me/logout/revocation đúng | T4 |
| T6 | Spoofed headers/two client IPs, route denial, gate/rate limit, timeout/outage, OPA isolation | E2E/config/security tests | test:gateway-auth; npm test | Không bypass hoặc retry mutation, protected OPA giữ fail-closed; các suite cũ đạt | T5 |
| T7 | CI Docker, docs, runtime examples, phạm vi allowlist | Workflows/docs/contract | Parse YAML/JSON; exact scope check; CI khi được phép push | CI thật không bị skip giả, evidence sanitized và cleanup kể cả fail | T6 |
| T8 | Chốt diff và báo cáo kiểm thử/review | Handoff/reports | npm run build; npm run typecheck; npm test; git diff --check; diff apps/web rỗng; Docker CI result | Kết luận backend gateway-ready có giới hạn rõ, chưa deploy hoặc tự merge | T7 |

Không dùng nhiều agent trong kế hoạch. T2 và bản thiết kế fixture có thể chuẩn bị độc lập sau T1, nhưng implement tuần tự tránh cùng sửa compose/test/package. Không tạo coordination record khi không có công việc nhiều agent.

## 7. Dependencies and prerequisites

- Kế hoạch cần được duyệt trước Cook. Dùng `.agents/skills/cook/SKILL.md`, sau đó Test/Review theo workflow repository; không dùng frontend workflow vì không đổi frontend.
- Trước Cook, fetch main và kiểm tra trạng thái PR #25. Nếu đã merge: nhánh mới từ main mới nhất; nếu chưa: nhánh từ `406cc4a` có registration, ghi dependency #25, không tự merge hay viết lại nhánh đã publish.
- Nhánh dự kiến `feat/duy-tam-gateway-auth-integration-20261205`; chỉ tạo khi được yêu cầu triển khai, không tạo trong lượt Plan.
- Docker Engine + Compose là điều kiện bắt buộc để kết luận integration Kong đạt. Hiện không có Docker trong PATH local; có thể kiểm chứng trên môi trường Docker được phép hoặc CI sau khi được phép push. Không cài hệ thống/tạo cloud service hay đẩy code chỉ để vượt điều kiện này mà chưa được yêu cầu.
- Giữ Kong image theo dòng phiên bản repo hiện tại, chọn pin cụ thể cho CI khi kiểm chứng compatibility; không nâng major ngầm. OPA fixture pin version/digest tương thích rego.v1, không dựa latest thay đổi theo thời gian.
- Service credentials, JWT secret, MFA encryption key và test Mongo password được sinh tại runtime. Không yêu cầu người dùng gửi giá trị secret.
- Không có migration schema hoặc membership mới. Trước mở registration vẫn phải đáp ứng email-index readiness của #25.

## 8. Testing and verification strategy

| AC | Check | Level |
| --- | --- | --- |
| AC1 | Kong parse production YAML; đúng DNS/8080, path nguyên vẹn; method/path exact và negative suffix/traversal/internal/admin | Static + Docker integration |
| AC2 | Register qua Kong trả 201/no cookie; email trùng 409, invalid 400; gate đóng 403, mở mới tạo account | Real integration |
| AC3 | Login sai 401, đúng 200; cookie HttpOnly/Secure/Strict/Path và CSRF pass-through; me qua Kong có/không cookie | HTTPS integration |
| AC4 | User MFA có challenge 202 không cookie; factor sai không login, factor đúng cấp session; me thành công | Real integration |
| AC5 | Logout phiên hợp lệ thiếu/sai CSRF 403, đủ CSRF 200 clear cookie, cookie cũ me 401; logout thiếu/sai cookie idempotent | Real integration |
| AC6 | Origin hợp lệ/sai, OPTIONS/CORS credentials không wildcard/duplicate; Set-Cookie/no-store/Retry-After giữ nguyên | HTTP integration |
| AC7 | XFF/X-Real-IP/XFP/user headers giả không đổi trusted identity/IP; hai client network IP thật không dùng chung IP counter; Auth direct nonproxy không trust headers | Security integration |
| AC8 | Auth connect failure, stalled upstream/read timeout, Mongo unavailable → documented 5xx; retries=0, không lộ secret; OPA stop không chặn Auth route nhưng business route fail-closed | Fault injection |
| AC9 | TLS validation thật với CA test, production NODE_ENV; không tắt Secure hoặc certificate check; Auth/Mongo không có host port | Docker integration + config |
| AC10 | npm build/typecheck/test; config test; git diff --check và apps/web rỗng; CI trên exact head khi có quyền push | Regression + CI |

Fault injection dùng riêng fixture có kiểm soát, không làm dừng stack dev/production hoặc request sửa service người khác. Trước injection phải ghi baseline, sau đó restore/cleanup đúng project. Không dùng static mock trả 200 để thay cho luồng Auth/Mongo thật.

Các command đã có: npm run build, npm run typecheck, npm test, npm run test:auth-features và git diff --check. `test:gateway-auth`, file config test và Docker fixture là deliverable mới chưa tồn tại; chỉ chạy sau khi implement. Không ghi kết quả PASS trong kế hoạch.

## 9. Risks and mitigations

- Main thiếu registration nếu #25 chưa merge: ghi dependency/branch base đúng, không tạo gateway PR từ main thiếu code rồi báo sẵn sàng.
- Prefix route mở rộng admin/internal hoặc sai path stripping: exact anchors và negative tests, không proxy blanket toàn Auth app.
- Cookie Secure không dùng được trên HTTP production fixture: HTTPS bắt buộc, giữ policy cookie; không dùng NODE_ENV=test để che vấn đề.
- Chỉ tin CIDR quá rộng sẽ cho client tự spoof IP: exact proxy peer và negative tests; nhiều deployment hop phải được xác nhận riêng.
- IPAM thay network cũ có thể ngắt dịch vụ: fixture network mới, không tự recreate shared network; rollout topology cần vận hành xác nhận.
- Retry sau timeout có thể lặp side effects hoặc tiêu tốn login attempts: retries=0 và tài liệu ambiguous outcome.
- Root workflow hiện chặn scope gateway: mở allowlist đúng file trong cùng thay đổi; không bỏ CI Auth/Actor hoặc cho mọi infrastructure file đi qua.
- Docker unavailable có thể chỉ chạy static tests: kết quả phải PARTIAL/BLOCKED runtime, không gọi gateway hoàn thiện đến khi Docker integration đạt.
- Backend-ready không phải frontend-ready: mọi báo cáo/PR ghi frontend vẫn demo, email verification vẫn ngoài phạm vi.

## 10. Acceptance criteria

- [ ] AC1: Kong route đúng sáu endpoint canonical với method/path/port hợp lệ, không công khai internal/admin ngoài ý muốn.
- [ ] AC2: Registration thật chạy qua gateway, đúng gate/validation/duplicate semantics và không tự tạo session/membership.
- [ ] AC3: Login thường và me dùng JWT/server-side session hiện có, cookie/CSRF không đổi qua gateway.
- [ ] AC4: MFA challenge/completion HTTP 202/200 hoạt động qua gateway, không password-only bypass.
- [ ] AC5: Logout giữ Origin/CSRF/revocation/idempotency và clear-cookie semantics.
- [ ] AC6: CORS/preflight/headers và rate-limit response giữ contract; không log/cache credential.
- [ ] AC7: Client IP/rate-limit/audit không bị giả mạo header, trust proxy mặc định đóng.
- [ ] AC8: Error/timeout/outage semantics rõ, không retry mutation hoặc đổi dependency error thành session invalid; business OPA giữ nguyên fail-closed.
- [ ] AC9: Có Docker HTTPS integration với production cookie policy và database riêng, không chỉ config/static check.
- [ ] AC10: Regression/checks đạt với evidence và exact HEAD; frontend không đổi, không tự push/merge/deploy.

## 11. Rollback or recovery

Rollback riêng route/service Auth mới và cấu hình proxy/TLS đi kèm bằng cấu hình trước đó đã validate; không xóa identity/business routes, không tắt OPA để chữa lỗi login. Giữ database, account/session/audit và JWT secret. Nếu rút gateway khỏi đường đi, reset Auth trusted-proxy allowlist tương ứng; không mở trust-all hoặc public Auth port để xử lý tạm.

Đóng registration gate nếu cần tạm dừng tài khoản mới; không thu hồi toàn bộ session chỉ vì rollback routing. Với network đang dùng, rollback mapping có kế hoạch bảo trì, không docker network rm hoặc down -v môi trường thật. Test cleanup chỉ project/volume fixture được tạo cho lượt chạy.

Không triển khai production hay thay TLS/Origin/secret môi trường thật khi chưa có phê duyệt riêng. CI/review độc lập là evidence gates, không tự bật auto-merge.

## 12. Completion checklist

- [ ] Người dùng duyệt kế hoạch; status đổi APPROVED trước Cook.
- [ ] T1–T8 hoàn thành hoặc phần hoãn được ghi rõ.
- [ ] AC1–AC10 có kết quả thực tế, gồm Docker HTTPS integration.
- [ ] OpenAPI/examples/README/env examples phản ánh đúng routing và security responsibilities.
- [ ] Diff không có apps/web, secret/.env thật hoặc thay nghiệp vụ ngoài phạm vi.
- [ ] Review kết luận được ghi; không tự gọi self-review là independent review.
- [ ] Handoff ghi dependency #25, CI/runtime readiness và giới hạn frontend/email verification.
- [ ] Không push, PR, merge hoặc deploy nếu chưa được yêu cầu ở lượt triển khai.

## Tài liệu đối chiếu

Cú pháp routes/method/path và plugin scope được đối chiếu [Kong Routes](https://developer.konghq.com/gateway/entities/route/). Cấu hình proxy, forwarded headers và environment cần đối chiếu [Kong configuration reference](https://developer.konghq.com/gateway/configuration/) với image thực sự được pin; tài liệu latest không thay thế kiểm thử compatibility theo phiên bản chạy.
