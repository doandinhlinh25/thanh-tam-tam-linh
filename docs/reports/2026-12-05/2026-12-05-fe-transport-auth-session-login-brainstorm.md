# Brainstorm: transport FE, Auth adapter, session và đăng nhập

- Task ID: `2026-12-05-fe-transport-auth-session-login`.
- Stage: BA + Analyze của `frontend-feature-workflow`; chưa bắt đầu Plan/Cook.
- Status: **DIRECTION PROPOSED**. Quyết định route D1 đã được user duyệt trong lượt này; phần thiết kế và phạm vi đề xuất còn chờ duyệt.
- Baseline: `main@365ca45a34c609962f05836fb3ecd0b0118258b4`; HEAD không đổi so với [Scout](2026-12-05-fe-transport-auth-session-login-scout.md). Git đầu lượt chỉ có untracked user artifacts và tài liệu Scout, không có tracked/staged source diff.

## 1. Problem statement

Yêu cầu gốc:

> $scout transport FE, adapter Auth, session và form đăng nhập cho tài khoản đã cấp.

Yêu cầu stage hiện tại:

> $brainstorm

Frontend hiện cho vào workspace bằng persona và session demo. Auth backend đã có cookie JWT, server session, login/MFA và logout, nhưng dùng envelope khác shared transport; FE chưa có adapter hoặc bootstrap thật. Việc chuyển account thật thành `DemoUser` sẽ tự gán tenant role/courseIds chưa được backend xác nhận. Vì vậy cần một luồng tài khoản thật có ranh giới riêng, trước khi nối Tenant/course. Bằng chứng: [Scout mục 5](2026-12-05-fe-transport-auth-session-login-scout.md), [App](../../../apps/web/src/app/App.tsx), [Auth contract](../../../contracts/openapi/auth-account.v1.yaml).

Actors: người có account đã cấp, gồm user thường hoặc platform admin; người xem demo; FE phụ trách browser; Auth/Platform phụ trách contract và gateway. Quyền tenant vẫn thuộc Tenant/service backend, không suy ra từ persona hoặc platformRole. [Phân công FE](../../documents/assignments/01-frontend-Thanh.md), [membership ownership](../../architecture/tenant-membership-ownership.md).

**D1 — Confirmed, user chọn trong lượt này:** “Login thật tại /login; chuyển entry demo sang /demo/login (đề xuất)”. Đã ghi vào [handoff](../../handoffs/2026-12-05-fe-transport-auth-session-login.md) và [decision record](../../decisions/0001-auth-and-demo-entry-routes.md). Không hỏi lại lựa chọn route.

## 2. Goals and non-goals

**Proposed goals:**

- Đăng nhập bằng account active đã cấp, hoàn tất MFA nếu backend yêu cầu, khôi phục phiên sau reload và đăng xuất với kết quả server rõ ràng.
- Sau xác thực, hiển thị thông tin account từ `/me` tại `/account`; không cần Tenant để chứng minh nền tảng Auth hoạt động.
- Tái sử dụng bản sửa transport đã review, giữ một cơ chế gửi HTTP qua public gateway và decoder rõ ràng cho từng contract.
- Giữ demo dùng được qua entry riêng; có trạng thái loading/error/disabled có thể hiểu và kiểm thử bằng bàn phím, màn hẹp và trình đọc màn hình.
- Chuẩn bị FE với fixture theo contract trong khi chờ Platform; báo riêng mức hoàn thành FE và mức chứng minh browser live.

**Proposed non-goals:** tự đăng ký thật; activation/reset/forgot password; chỉnh profile; enrollment/quản lý MFA/recovery codes; danh sách hoặc thu hồi nhiều phiên; Tenant/course switcher; workspace/data học tập thật; thay đổi backend/Kong/CORS/DB; refresh-token flow; redesign toàn bộ demo hoặc thêm dependency.

**Assumptions:** account bàn giao đã active và có mật khẩu; nếu bật MFA, người dùng có authenticator hoặc recovery code hợp lệ. Account còn `initial` cần owner hoàn tất activation hoặc phê duyệt scope khác, không bypass bằng FE. Có thể cấu hình môi trường kiểm thử qua public gateway; URL và account thực tế chưa được xác minh.

## 3. Functional and non-functional requirements

### Confirmed — yêu cầu hoặc ràng buộc có nguồn

| ID | Yêu cầu / ràng buộc | Nguồn |
| --- | --- | --- |
| C1 | Khảo sát và quyết định hướng cho transport FE, Auth adapter, session và form tài khoản đã cấp; chưa được yêu cầu Cook | Yêu cầu gốc, `$brainstorm`, skill stage |
| C2 | Login thật ở `/login`, demo entry ở `/demo/login` | Lựa chọn D1 của user |
| C3 | Browser gọi API công khai qua Kong; không gọi API nội bộ hoặc đưa service secret vào browser | [Phân công FE](../../documents/assignments/01-frontend-Thanh.md), root AGENTS |
| C4 | Session token không lưu localStorage; backend quyết định quyền | [Phân công FE](../../documents/assignments/01-frontend-Thanh.md) |
| C5 | Login 200 cấp cookie + CSRF; 202 là challenge MFA, chưa xác thực xong; factor completion chỉ nhận challenge và một factor | [Auth contract](../../../contracts/openapi/auth-account.v1.yaml), [controllers](../../../services/auth-service/controllers/admin/account.controller.ts) |
| C6 | `/me` trả account/platformRole, không tenant role/courseIds; session cookie phải khớp active server record | [Profile schema](../../../contracts/openapi/auth-account.v1.yaml), [session service](../../../services/auth-service/services/session.service.ts) |
| C7 | Logout cookie còn hợp lệ cần Origin và CSRF; cookie thiếu/sai/hết hạn được clear idempotent; lỗi DB không được giả thành session invalid | [Logout contract](../../../contracts/openapi/auth-account.v1.yaml), [logout guard](../../../services/auth-service/controllers/admin/account-security.controller.ts) |
| C8 | Bảo toàn tracked/untracked user work; chỉ ghi artifact stage, không tự commit/push/merge/PR | Root AGENTS, [brainstorm skill](../../../.agents/skills/brainstorm/SKILL.md) |

Các nguồn phân công/discovery còn có mô tả stack cũ; chỉ dùng các ràng buộc sản phẩm được nêu rõ, không dùng chúng để ghi đè code/contract hiện tại. Scout đã ghi các sai lệch.

### Proposed — hành vi cần duyệt

| ID | Đề xuất |
| --- | --- |
| P1 | Slice Auth gồm login/password, checkbox “Duy trì đăng nhập”, MFA bằng OTP hoặc recovery code, bootstrap, account summary và logout. Không làm màn quản lý MFA |
| P2 | `/` dẫn về `/login`; phiên đã được bootstrap thành công ở `/login` chuyển `/account`. Không tự chọn student/teacher/tenant admin từ `platformRole` |
| P3 | Demo signup chuyển `/demo/signup`; `/signup` cũ redirect `/demo/signup`, trang đích ghi rõ demo. Login thật không có nút tự đăng ký hoặc reset-password chưa được tích hợp |
| P4 | Giữ URL workspace demo `/student/*`, `/teacher/*`, `/admin/*` trong slice này; guard chỉ nhận DemoUser và redirect người chưa có demo session về `/demo/login`. Tài khoản thật không tự mở các trang này |
| P5 | Demo và Auth thật có state/cache boundary riêng. Demo route không bootstrap/gọi Auth thật; quick-entry không gọi Auth hoặc cấp quyền thật. Chuyển sang demo không ngầm logout server; quay lại Auth phải bootstrap lại |
| P6 | Lớp HTTP dùng chung giữ origin/path guard, credentials include, AbortSignal, network/abort semantics; decoder shared và Auth tách riêng. Không tự đoán envelope từ payload, không auto-logout/retry ở transport |
| P7 | Auth adapter validate status + DTO theo operation, bảo toàn `reasonCode` khi có và context HTTP. `/csrf` chưa contract chỉ được mô phỏng theo handler có nhãn source-derived; chưa bật live bằng cách né dependency |
| P8 | Account/CSRF/challenge ở bộ nhớ; cookie do browser quản lý. Password/OTP/recovery chỉ tồn tại trong form hiện tại, không URL/storage/logs/analytics; xóa khi rời flow hoặc thành công |
| P9 | Bootstrap hoàn tất cả account và CSRF trước trạng thái sẵn sàng cho mutation; có retry đọc do người dùng chủ động. Chỉ Auth failure 401 hợp lệ tại session-read boundary mới dẫn về anonymous; 401 login/MFA, 403, malformed body và 5xx có xử lý riêng |
| P10 | Một mutation đang chờ tại một thời điểm. Hủy read cũ và chặn stale response theo vòng đời phiên; mất phản hồi POST phải reconcile bằng đọc an toàn, không gửi lại mutation tự động |
| P11 | Kiểm lại phiên khi quay lại tab hoặc khôi phục trang từ lịch sử browser; che account cũ trong lúc kiểm lại. Không làm polling hay đồng bộ realtime nhiều tab trong slice này |
| P12 | Chuẩn bị FE + contract fixtures trước; live Auth mặc định chưa bật cho đến khi cấu hình opt-in và đủ bàn giao gateway/contract. Không có chế độ mock âm thầm giả login thành công cho account thật |
| P13 | Tái dùng layout hiện có, không thêm form/auth/state library. Account summary chỉ đọc fullName/email/trạng thái MFA, có logout; không thêm role chooser, course fixture hoặc tải avatar từ URL ngoài |

### Proposed — chất lượng và vận hành

- Form có label, autocomplete phù hợp, lỗi gắn field khi do client validation và alert tổng cho lỗi server; pending có nhãn, không chỉ màu. Focus đến lỗi hoặc heading bước MFA/account; không tự đưa focus mỗi nhịp countdown.
- Email trim/lowercase, tối đa 254; password giữ nguyên, 1–128 ký tự. Không áp quy tắc tạo mật khẩu cho login. OTP giữ dạng chuỗi 6 chữ số; recovery code đúng format backend, không gửi đồng thời hai factor. [Validation source](../../../services/auth-service/validates/admin/account.validate.ts), [MFA DTO](../../../services/auth-service/dto/request/auth-features.request.ts).
- Giữ email khi lỗi; password chỉ ở field hiện tại để người dùng sửa/gửi lại, không giữ qua bước MFA hoặc rời trang. OTP/recovery đã gửi được clear sau kết quả; không lưu factor để tự retry.
- Không dựng fieldErrors hoặc reasonCode từ nội dung message. Auth không có shared fieldErrors; lỗi credential dùng thông báo tổng, không tiết lộ account tồn tại. Proxy HTML/raw body không đưa lên UI.
- Không thêm mạng/API ngoài các operation Auth cần cho slice; shared transport giữ tương thích chữ ký `requestApi<T>`. Không prefetch account trên demo route; không loop bootstrap/401/retry.
- UI kiểm ở mobile 390px và desktop 1440px, zoom 200%, chuỗi email/lỗi dài và keyboard. Tương tác không đòi hover; OTP hỗ trợ paste và autocomplete one-time-code.

## 4. Options and trade-offs

D1 đã chốt route, nên các option dưới đây so sánh kiến trúc và phạm vi; không mở lại lựa chọn entry.

| Option | Complexity / maintenance | Contracts / security | Performance / cost / risk |
| --- | --- | --- | --- |
| **A. HTTP chung, Auth adapter và session thật riêng; account summary trước** | Refactor nhỏ lớp gửi HTTP, giữ shared wrapper; có thêm Auth provider/reducer và live route subtree. Một nơi quản lý credentials/origin/abort, decoder test riêng | Khớp hai envelope hiện có; tách AuthAccount khỏi DemoUser; Tenant chưa sẵn sàng không cản account summary | Không thêm dependency/phí dịch vụ. Bootstrap có `/me` rồi `/csrf`; rủi ro chính là race/session transitions và migration entry demo, có thể kiểm bằng fixtures |
| **B. Auth client fetch độc lập, session riêng** | Ít đụng shared transport ban đầu, nhưng lặp URL guard, credentials, cancellation, JSON fallback và header handling; hai client phải được sửa song song | Có thể thực hiện đúng contract; phải kiểm lại toàn bộ bảo vệ HTTP và lỗi trong client mới | Cùng số request và không thêm phí; code lặp làm tăng chi phí bảo trì và nguy cơ hai client lệch hành vi |
| **C. Làm luôn Auth + Tenant và chuyển workspace sang dữ liệu thật** | Scope lớn: membership/role mapping, tenant selection, API courses, chuyển demo data và nhiều quyền | Cần public Tenant DTO/route và browser authorization evidence chưa có. Không thể dùng platformRole để lấp phần thiếu | Tăng request, UI/test và phối hợp backend; chậm bàn giao nền tảng Auth. Phù hợp khi cần trọn hành trình học tập và đã có contract/runtime tương ứng |

Option A là cách thông thường phù hợp cấu trúc `app/features/shared` hiện tại. Không cần thêm thư viện để có state machine hoặc runtime checks cho vài DTO Auth. B có lợi nếu shared transport buộc giữ nguyên hoàn toàn; hiện chưa có ràng buộc đó. C có lợi khi mục tiêu nghiệm thu là workspace thật ngay và dependencies Tenant đã được bàn giao. [Source FE](../../../apps/web/src/app/Providers.tsx), [transport](../../../apps/web/src/shared/api/apiClient.ts), [Scout dependencies](2026-12-05-fe-transport-auth-session-login-scout.md).

## 5. Recommendation

**Đề xuất A**, với phạm vi P1–P13 và các trạng thái/acceptance phía dưới. Chưa phải implementation plan.

### Ranh giới trách nhiệm

| Boundary đề xuất | Trách nhiệm |
| --- | --- |
| HTTP transport | Public gateway URL, credentials, signal, network/abort; giữ Response/status/headers để decoder biết 200/202 và Retry-After |
| Shared decoder / `requestApi<T>` | Chỉ shared envelope; port đúng fix non-2xx/abort đã review từ worktree cũ, đối chiếu trên main hiện tại |
| Auth adapter | Login, complete factor, getMe, getCsrf, logout; đọc JSON một lần, runtime validation từng result, Auth errors và metadata cần cho UI |
| Auth session | Điều phối bootstrap/login/MFA/logout/reconciliation, identity generation, account/CSRF và invalidation; không suy ra tenant role |
| Forms / account UI | Input, feedback, accessibility; không xử lý cookie, fetch trực tiếp hoặc domain authorization |
| Demo subtree | DemoUser, fixtures, demo login/signup/workspaces; state riêng, không là một nhánh authenticated của phiên thật |

Đây là phân chia trách nhiệm, không yêu cầu framework/plugin registry hoặc generic multi-service client mới. Plan sẽ chọn file/module nhỏ nhất và các specialist cần áp dụng.

### Route map đề xuất

| Route | Kết quả |
| --- | --- |
| `/login` | **Confirmed D1:** entry tài khoản thật; Proposed: bootstrap trước khi cho login, có link “Xem bản demo” |
| `/account` | Proposed: account summary chỉ sau session sẵn sàng; thiếu session dẫn `/login`, lỗi kiểm phiên có retry |
| `/demo/login` | **Confirmed D1:** entry demo; quick-entry và submit fixture chỉ hoạt động ở đây |
| `/demo/signup` | Proposed: tạo phiên demo tạm, không tạo account backend |
| `/signup` | Proposed: alias redirect `/demo/signup`; không xuất hiện như đăng ký thật trên `/login` |
| `/student/*`, `/teacher/*`, `/admin/*` | Proposed: workspace demo hiện hữu, guard DemoUser; không dùng AuthAccount để authorize |

### Luồng và UI states đề xuất

| State / trigger | Hành vi và đường ra |
| --- | --- |
| Live chưa bật | `/login` báo “Đăng nhập tài khoản hiện chưa khả dụng. Vui lòng thử lại sau.”, không gửi request; link demo dùng được. Không đưa tên biến môi trường hoặc lỗi cấu hình vào flow người dùng |
| Bootstrap / revalidate | Hiển thị “Đang kiểm tra phiên…”, chưa render account cũ hoặc form cho login trùng. Gọi `/me`, sau đó `/csrf`; commit snapshot chỉ khi vòng đời hiện tại còn hợp lệ |
| `/me` hoặc `/csrf` trả Auth failure 401 hợp lệ | Clear account/CSRF/cache thật và trở về login. Không yêu cầu mọi 401 phải có reasonCode vì handler hiện có lỗi không cung cấp nó |
| Bootstrap network/5xx/malformed/403 | Trạng thái kiểm phiên chưa thành công, có “Thử lại”; không tuyên bố mất phiên, không hiện account cũ như đã xác minh |
| Anonymous / editing | Email, password, remember; “Duy trì đăng nhập” chỉ map rememberPassword, không lưu mật khẩu |
| Login pending | Pending rõ ràng, chặn submit trùng. 200 phải qua `/me` để lấy account; 202 chuyển bước MFA, không mở `/account` |
| MFA pending / editing | Hướng dẫn nhập OTP hoặc đổi sang recovery code; challenge ở bộ nhớ, expiry tương đối từ expiresIn. Không giữ password. Có quay lại login, không có enrollment/bypass |
| MFA invalid | Hiển thị lỗi chung “Không thể xác minh mã. Hãy thử lại hoặc đăng nhập lại.”; không đoán sai mã/hết hạn/vượt 5 lần từ cùng reasonCode. Không dựng số lần thử còn lại |
| MFA hết hạn theo đồng hồ client | Clear challenge, disable factor submit, cho quay lại login. Server là nguồn quyết định hiệu lực; timer chỉ hỗ trợ UX |
| Login/MFA network hoặc kết quả POST không rõ | Không tự gửi lại password/factor. Đọc `/me` và CSRF để reconcile; nếu phiên hợp lệ đúng account vừa yêu cầu thì vào account; nếu không có phiên thì quay lại login, cần thao tác mới. Nếu account khác hoặc đọc vẫn lỗi thì báo phiên đã thay đổi/chưa xác minh được |
| Authenticated | Account summary từ `/me`, không quyền/course giả. Rời và quay lại Auth subtree hoặc quay lại tab phải revalidate |
| Logout pending | Ẩn/khóa nội dung account và mutation khác; hủy read cũ, giữ tối thiểu context trong bộ nhớ để hoàn tất logout |
| Logout success | Clear state/CSRF/cache/challenge, vào `/login`; read cũ không được khôi phục account |
| Logout lỗi/kết quả không rõ | Không báo thành công. Reconcile bằng session reads: 401 hợp lệ → anonymous; session còn hợp lệ → “Chưa đăng xuất được”, cho retry logout chủ động sau khi kiểm phiên; lỗi đọc tiếp → giữ màn chưa xác minh, không lộ account cũ |
| 429 | Lỗi tổng; countdown khi có Retry-After dạng hợp lệ theo contract. Header thiếu/không đọc được thì không tự đặt thời gian chờ giả; cho retry chủ động. Không tự phát lại mutation |

Mất phản hồi hoặc client abort không rollback được cookie/session trên server. Đề xuất chỉ dùng abort để hủy read lỗi thời; mutation cần được điều phối một lần và reconcile khi kết quả không rõ. Account sau login luôn lấy từ `/me`, không từ email nhập hoặc persona; kết quả không khớp account vừa yêu cầu không được coi là đăng nhập thành công account đó.

### Integration handoffs và mốc nghiệm thu

| Owner | Bàn giao cần có | Điều kiện sử dụng |
| --- | --- | --- |
| Auth | Versioned `/csrf`: method/path, response, session requirement, errors; xác nhận các DTO login/MFA/me/logout không đổi | Fixture source-derived được ghi nhãn trong preparation; live bootstrap chờ contract được xác nhận |
| Platform/Auth | Public gateway Auth; origin dev thống nhất; cookie/CORS/preflight/CSRF; upstream path đúng; Retry-After nếu cross-origin; MFA env và Mongo replica set | Browser smoke trên môi trường tích hợp, không thay bằng URL trực tiếp Auth để né Kong |
| Auth/QA | Account active thường, account MFA và factor/recovery test qua kênh ngoài Git | Kiểm live password/MFA/reload/logout; không ghi secret vào artifact |
| FE | Port bounded transport diff, adapter/session/form và tests trên baseline mới | **Mốc FE preparation:** typecheck/build/Vitest và browser fixtures pass, dependency live báo BLOCKED nếu chưa có |
| FE + Platform/QA | Browser thật qua gateway, cookie restore/revocation và Origin/CSRF enforcement | **Mốc live:** chỉ công nhận sau bằng chứng thật; mặc định runtime chưa bật trước mốc này |

Hai mốc tách bằng chứng, không biến fixture pass thành chứng nhận Auth thật. Không cần dừng việc chuẩn bị FE chỉ vì chưa có gateway; cũng không đánh dấu toàn bộ mục tiêu live hoàn tất khi thiếu smoke.

## 6. Edge cases

| Tình huống | Yêu cầu đề xuất |
| --- | --- |
| Sai email/password, account inactive/initial | Message tổng, không thử role/credential demo hay bypass trạng thái account; giữ email cho sửa |
| HTTP 202 malformed hoặc HTTP non-2xx với body giống success | Invalid-response/HTTP error theo operation; không tạo phiên/challenge hợp lệ giả |
| `/me` thành công nhưng `/csrf` lỗi hoặc cookie đổi giữa các request | Chưa ready; không gửi protected mutation. Revalidation và error state, không commit account + CSRF dở dang như snapshot đã xác minh |
| Phiên đã có khi vào `/login` | Bootstrap rồi chuyển `/account`; không ngầm gọi login để đổi principal. Đổi account đi qua logout rõ ràng |
| Cookie cũ vẫn tồn tại khi nhận MFA 202 do race | 202 không cấp quyền cho account mới. Không dùng cookie/account cũ để hoàn tất login mới; reconcile identity nếu phát hiện thay đổi |
| Enter nhiều lần / click submit nhanh | Chỉ một mutation cùng loại đang chờ; UI disabled và guard ở action boundary |
| OTP bắt đầu bằng 0, paste recovery, factor gửi đồng thời | Xử lý chuỗi, validate trước request, chỉ gửi một factor. Không tự trim/đổi password hoặc đoán factor |
| MFA challenge lost sau reload/quay lại demo | Không persist để resume; bootstrap cookie, nếu chưa có session thì login lại. Challenge server chưa dùng tự hết hạn |
| Request cũ trả về sau logout/unmount/đổi account | Không cập nhật state hoặc cache của vòng đời mới; abort read và kiểm generation |
| Tab khác đổi session | Khi tab hiện lại, revalidate trước khi cho xem account/thao tác. Không cam kết đồng bộ ngay trên các tab luôn hiển thị; server vẫn kiểm cookie/CSRF trên mỗi request |
| Logout 403 / service 500 / mạng mất | Không fake success hoặc retry mutation vô hạn; safe read/reconcile, explicit retry. Không xóa cookie HttpOnly bằng JS |
| Browser Back / pageshow | Tái xác minh; không phục hồi account từ storage, không hiển thị dữ liệu từ query cache principal trước |
| Demo và live xen kẽ | Demo không nhận AuthAccount, không gọi Auth, không tự logout real cookie; trở lại live lấy account từ server |
| Account metadata dài hoặc chứa markup | Render text, wrap email/name; không innerHTML hoặc tải avatar từ external URL trong slice |
| Chưa có tenant/course | Account summary không giả empty course list hay tự gán role; chưa có list lớn/pagination trong scope |

## 7. Acceptance criteria

**Tất cả AC dưới đây là Proposed**, để user duyệt cùng hướng A; Plan sẽ ánh xạ sang file/lệnh/check cụ thể. Không có AC nào được báo PASS trong Brainstorm.

| ID | Hành vi quan sát được | Check dự kiến |
| --- | --- | --- |
| AC1 | `/login` là real entry, `/demo/login` là demo; quick-entry không có trong real login. Demo signup/legacy alias và workspace guards đúng route map sau duyệt | Route/component tests + browser fixtures |
| AC2 | Shared transport giữ business code/message/fieldErrors trên non-2xx, kind aborted ở fetch/body, safe fallback cho malformed/proxy; giữ origin/path guard, signal và credentials include | Unit, tái sử dụng status/cancellation matrix của fix đã review |
| AC3 | Shared decoder tiếp tục reject Auth envelope. Auth adapter validate riêng 200/202/failure, status và fields bắt buộc; malformed/unexpected success status không tạo authenticated state | Unit với exact DTO fixtures và status matrix |
| AC4 | Email/password/remember gửi đúng schema; invalid input không gọi API; submit nhanh nhiều lần chỉ có một POST; không áp password signup policy lên login | Form + adapter interaction tests |
| AC5 | 202 chỉ mở MFA; OTP/recovery gửi đúng một factor, giữ số 0 đầu, sai/hết hạn có recovery path; không giữ password và không mở account trước completion + xác minh `/me` | Unit/component, controlled clock, browser fixtures |
| AC6 | Reload với cookie hợp lệ lấy `/me` + `/csrf`, render account server; không có cookie/401 Auth failure hợp lệ dẫn login. `/me` success + `/csrf` failure không ready | Session integration tests, browser fixtures; live ở AC16 |
| AC7 | 401 login/MFA chỉ báo lỗi flow; network/403/429/5xx/malformed không bị gom thành hết phiên. Retry-After hợp lệ được xử lý, thiếu header không có countdown giả | Adapter/session/form status tests |
| AC8 | POST bị mất phản hồi không được auto-resubmit; safe read reconcile đúng identity. Recovery code/OTP không bị gửi lại ngầm; logout không rõ kết quả không báo thành công | Deferred fetch/session tests và UI assertions |
| AC9 | Logout gửi CSRF đúng khi session hợp lệ; response success clear memory/cache, về login. Pending/error không cho dữ liệu cũ tái xuất hiện và có explicit recovery | Session/component tests; revocation thật ở AC16 |
| AC10 | Read cũ sau logout/đổi account/unmount không khôi phục state/cache. Quay lại tab/pageshow revalidate trước account; không retry loop hoặc polling mới | Controlled promises + visibility/pageshow tests |
| AC11 | Demo routes không tạo Auth request; demo account/course fixture không vào account thật; real cookie không tự bị logout khi mở demo; trở lại live bootstrap lại | Boundary tests, network assertions, demo browser regression |
| AC12 | Không JWT/CSRF/challenge/password/OTP/recovery trong URL, persistent browser storage, logs hoặc fixture runtime production. Không service credential hoặc direct internal route trong bundle | Diff/source/build inspection + storage/network assertions |
| AC13 | Form có accessible name, error announcement, focus có thứ tự và keyboard submit; màn 390/1440px, zoom 200%, text dài không mất control hoặc cuộn ngang form | Testing Library + browser/manual accessibility/responsive check |
| AC14 | Live chưa bật không phát request và không giả login success; demo vẫn dùng được. Fixture chỉ inject ở test, không thành credential fallback trong app | Config/route tests, browser network assertions |
| AC15 | FE typecheck, build, relevant Vitest và Chromium fixture regression pass; hiện không có lint script. User work/staged import/old worktrees được giữ nguyên | Commands từ FE manifest, Git/diff inspection; report giới hạn thật |
| AC16 | Browser qua **public gateway thật** chứng minh login 200 và MFA 202→200, reload restore, logout rồi `/me` bị từ chối, Origin/CSRF được enforce; không có fixture intercept | Separate live smoke evidence với SHA/env/account loại test, không ghi secrets. Nếu dependency thiếu: BLOCKED, chưa công nhận live |

## 8. Unresolved decisions

| Decision | Trạng thái | Khuyến nghị |
| --- | --- | --- |
| D1. Entry thật/demo | **APPROVED — user:** `/login`, `/demo/login` | Đã ghi; không hỏi lại |
| D2. Kiến trúc/phạm vi còn lại | **PENDING:** option A hay B/C; P1–P13, route aliases và AC | Duyệt **A**: HTTP chung + Auth adapter/session riêng; account summary, MFA completion, bootstrap/logout; Tenant và quản lý account để slice sau |
| D3. Tiến độ khi backend edge chưa bàn giao | **PENDING:** preparation FE trước hay chờ toàn bộ runtime | Duyệt **preparation với fixtures**, live mặc định chưa bật; AC16 là gate riêng, không mở rộng sang sửa BE/gateway trong slice FE |

URL public gateway, cấu hình MFA/cookie/Origin và account test là dependency của Auth/Platform cho live, chưa cần user đưa secrets ở Brainstorm. Không yêu cầu thêm lựa chọn về thư viện hoặc chi tiết đặt tên module; Plan xử lý theo hướng được duyệt.

**Recommended next action:** user duyệt gói A + preparation (D2/D3), sau đó `$plan`. Theo [brainstorm skill](../../../.agents/skills/brainstorm/SKILL.md): “`$plan` requires an approved direction. Do not proceed on silence.” Lượt này chưa viết plan hoặc code/config, không chạy lại tests; chỉ ghi brainstorm/handoff và decision D1 đã được duyệt.
