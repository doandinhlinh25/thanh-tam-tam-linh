# Review: FE transport, Auth adapter, session và login

- Task: `2026-12-05-fe-transport-auth-session-login`.
- Date: 2026-12-05.
- **Decision: REQUEST CHANGES** — một confirmed defect mức Medium làm AC7 chưa đạt. Hai lỗi F1/F2 của Test trước đã được sửa; không mở lại các lỗi đó.
- Reviewed state: worktree `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-fe-auth-session`, branch `feat/fe-auth-session`, base/HEAD `365ca45a34c609962f05836fb3ecd0b0118258b4`; feature còn uncommitted, staged diff trống.
- Inputs: [approved plan](../../plans/2026-12-05/fe-transport-auth-session-login.md), [Brainstorm](2026-12-05-fe-transport-auth-session-login-brainstorm.md), [Re-Test](2026-12-05-fe-transport-auth-session-login-test-retest.md), [handoff](../../handoffs/2026-12-05-fe-transport-auth-session-login.md).
- Review theo stage riêng, đối chiếu actual diff và runtime probes; cùng Codex session đã triển khai, không có reviewer/agent thứ hai. Đây không phải xác nhận độc lập của một người hoặc agent khác.

## Summary and scope

Đã đọc committed range, unstaged tracked diff và các module mới/untracked về HTTP, Auth API/config/session/provider/forms/pages, route/cache boundary, tests/browser configs và tài liệu FE. Committed range từ base đến HEAD trống; phần implementation thực tế nằm ở working tree nên không giới hạn review vào `git diff base...HEAD`.

Phạm vi khớp plan: chỉ `apps/web` và tài liệu FE/task. Không thay đổi BE, contracts, gateway, manifest hoặc lockfile. Demo component chỉ đổi tên export và import tương đối khi chuyển thư mục; thân AdminWorkspace giữ nguyên. Không có runtime Auth fixture fallback hoặc AuthAccount→DemoUser/tenant-role mapping.

Transport giữ credentials/signal, chặn URL ngoài gateway và redirect; shared/Auth decoder tách riêng. Session dùng safe reads, generation và abort để bỏ kết quả cũ, che account trong lúc kiểm phiên/logout và không tự phát lại POST/factor. Password/factors nằm trong form, account/CSRF/challenge trong bộ nhớ. Các boundary này phù hợp phạm vi preparation; chúng không chứng minh server authorization, cookie hoặc revocation thật.

Review phát hiện coverage của Retry-After mới dừng ở login/MFA. Với session-read và logout, UI có thể gửi lại operation trước thời điểm server cho phép.

## Findings

### R1 — Medium — Confirmed defect: Retry-After bị bỏ qua khi kiểm phiên và logout

- **Location:** `apps/web/src/features/auth/model/authSession.ts:65` và `:137`; UI callers tại `apps/web/src/features/auth/pages/LoginPage.tsx:17`, `AccountPage.tsx:14` và `:18`.
- **Finding:** `refresh()` không kiểm tra `state.retryAt` dù nhánh lỗi session-read đã lưu mốc này. Hai error pages luôn bật nút “Thử lại” và không hiển thị countdown. Khi logout trả decoded429 kèm Retry-After, code chỉ truyền `.message` vào `verify()`, làm mất `retryAt`; trạng thái authenticated sau reconcile và `logout()` cũng không giữ/chặn thời gian chờ.
- **Impact:** người dùng có thể gửi liên tục GET kiểm phiên hoặc POST logout trong cửa sổ rate limit. UI yêu cầu “thử lại sau” nhưng vẫn cho gửi ngay và không cho biết thời gian chờ theo contract. Đây là thiếu sót FE/AC7, không phải bằng chứng bypass rate limiting ở server hoặc tự động replay POST.
- **Contract/requirement:** Brainstorm error map quy định countdown khi429 có Retry-After hợp lệ; AC7 yêu cầu xử lý metadata này. `contracts/openapi/auth-account.v1.yaml:1160` định nghĩa Failure429 với Retry-After dạng giây; cả `/logout` và `/me` khai báo response này. Không cần mở rộng BE scope để sửa.
- **Code evidence:** `error()` tạo retryAt tại `authSession.ts:35`; `verify()` giữ nó khi read thất bại, nhưng `refresh()` cho chạy lại ngay. Nhánh logout chỉ lấy message tại `:137`; `verify()` commit authenticated chỉ có account/message tại `:57`. Login và MFA đã có action guard riêng, vì vậy lỗi không áp dụng cho mọi operation.
- **Runtime evidence:** probe inject AuthApi trả `new AuthError(..., "api", 429, undefined, 60)` cho thấy hai logout attempts ngay liên tiếp; sau lần đầu, phase authenticated và retryAt không còn. Session-read probe có retryAt tương lai nhưng `refresh()` lần hai vẫn gọi adapter.
- **Browser evidence:** Chromium với real UI enabled trên server test riêng `127.0.0.1:4176`, intercept Auth contract fixtures, response429 + `Retry-After: 60`: nút logout enabled sau lỗi, **2 POST trong 130 ms**; nút “Thử lại” trên `/login` enabled và click tạo thêm GET trong **53 ms**. Số bootstrap reads ban đầu là2 do development StrictMode; probe so trước/sau click là2→3, không coi hai bootstrap reads là finding này. Hai screenshots đã xem trực tiếp, không có countdown.
- **Artifacts:** ignored `.test-data/fe-auth-session-review/retry-after-repro.json`, `retry-after-browser.json`, `logout-429.png`, `bootstrap-429.png`. Probes hoàn tất exit0 vì assertion của diagnostic xác nhận lỗi đã được tái hiện; exit0 không có nghĩa AC7 PASS. Server/browser test đã đóng.
- **Recommendation:** giữ thời điểm retry theo operation bị429 qua reconciliation; áp dụng giới hạn tại action boundary và UI tương ứng cho session retry/logout, có countdown và cho phép retry chủ động sau khi hết hạn. Safe reads cần để xác định kết quả logout vẫn phải hoạt động; không thêm auto-retry mutation hoặc thời gian giả khi header thiếu/sai. Bổ sung regression tests với đồng hồ kiểm soát cho trước/sau hạn, UI ở `/login`/`/account`, và trường hợp header không hợp lệ.

Reproduce bằng UI:

1. Enable Auth chỉ trên local test server; intercept `/me` và `/csrf` trả profile/CSRF synthetic hợp lệ.
2. Mở `/account`; intercept `/logout` trả `{ code: "error", message: "Rate limited" }`, status429, header `Retry-After: 60`.
3. Click “Đăng xuất”, chờ error và reconcile xong; click lại ngay. Hai POST được phát trước60 giây, không có countdown.
4. Với một page mới, intercept `/me` trả cùng429/header; mở `/login`, chờ error rồi click “Thử lại”. GET mới được phát ngay. Error branch tương ứng trên `/account` dùng cùng refresh/action không có guard.

Không có confirmed Critical/High finding trong phạm vi đã đọc và probes đã chạy. Không diễn giải điều này thành security hoặc production certification.

## Acceptance criteria coverage

PASS chỉ áp dụng mức FE/fixtures được mô tả; live là AC16 riêng.

| AC | Review status | Evidence and limits |
| --- | --- | --- |
| AC1 — routes/guards | PASS | App/routes tách real `/login`/`/account`, demo `/demo/*`, alias `/signup`; App/page/default-browser checks, persona chỉ demo |
| AC2 — shared HTTP | PASS | HTTP guard và strict shared decoder; business/status/cancel/fallback tests, signal/credentials/redirect enforcement |
| AC3 — Auth decoder | PASS | Operation/status-specific decoding, projection DTO; F1 array platformRole regression vẫn nguyên và PASS |
| AC4 — login form | PASS | Email normalization/bounds, raw password và remember DTO; form/action locks, exact browser payload assertions |
| AC5 — MFA | PASS | 202 chỉ challenge, không account; OTP giữ0 đầu, XOR recovery, expiry/restart/no replay; session/form/browser fixtures |
| AC6 — bootstrap | PASS | Ready chỉ sau `/me` và `/csrf`; decoded401 khác malformed/proxy/errors; reload restoration fixture |
| AC7 — context errors/Retry-After | **FAIL** | Context error handling và login/MFA delay có coverage, nhưng R1 xác nhận session retry/logout bỏ qua thời gian chờ hợp lệ |
| AC8 — uncertain POST | PASS | Safe-read reconcile, expected identity guard, no mutation/factor replay; F2 email recovery và browser completed-route lifecycle regression PASS |
| AC9 — logout semantics | PASS | CSRF header, mask pending, clear khi success, read reconciliation/no fake success khi lỗi. R1 về cooldown được tính ở AC7 |
| AC10 — stale lifecycle | PASS | Generation/read abort/dispose, provider visibility/pageshow hooks; controlled stale read và cache family tests. Không chứng minh snapshot atomic giữa nhiều request/tab |
| AC11 — demo isolation | PASS | Provider/query lifetime riêng; demo không Auth request hoặc mapping role; demo regression và return-real bootstrap evidence |
| AC12 — sensitive boundaries | PASS | No storage/log/URL secret sinks trong diff, text rendering/no external avatar, fixtures test-only; source/storage/build evidence |
| AC13 — accessibility/responsive | **BLOCKED** cho full signoff | Labels/errors/focus/keyboard,390/1440px và CSS zoom probes có bằng chứng; screen reader/native browser zoom chưa thực hiện |
| AC14 — default-disabled | PASS | Config chỉ bật bằng exact true; default UI unavailable + demo link, không Auth network hoặc fixture fallback |
| AC15 — FE checks/preservation | PASS cho các checks đã ghi | Exact source khớp Re-Test, full checks có output/exits; lỗi mới R1 được ghi riêng, không đổi kết quả suite lịch sử |
| AC16 — live gateway smoke | **BLOCKED** | Thiếu public environment/versioned `/csrf`/account-factor handoff và real cookie/Origin/CSRF/revocation evidence; live vẫn off |

**13 PASS, 1 FAIL, 2 BLOCKED.** AC7 FAIL thay thế đánh giá PASS của Re-Test cho phạm vi lỗi mới; report Re-Test giữ nguyên làm lịch sử, không sửa ngược evidence cũ.

## Assessment of test evidence

- Đã đối chiếu66 FE file fingerprints đầu Review với `source-final.json` của Re-Test: khớp hoàn toàn, bao gồm browser synchronization mới. Các số full-suite dưới đây là evidence của lượt Re-Test trên cùng snapshot, không phải các suite được chạy lại trong Review.
- Re-Test có exact commands và actual exit codes: `npm run typecheck --prefix apps/web`, `npm run build --prefix apps/web`, `npm test --prefix apps/web -- --run` đều exit0; **134 tests /11 files** PASS. Default/demo Chromium7 và Auth fixture Chromium4 PASS.
- Đã đọc browser spec, command JSON/logs và focused test-only diff: bổ sung chờ demo persona render trước Back là synchronization với UI destination; không bỏ assertion email/password/storage/no-replay. Initial failures và repeat3pass/2fail vẫn được ghi, rồi5/5 synchronized + full4 PASS. Không thấy evidence che failure bằng bỏ test hoặc loosen assertion.
- Hai regression gốc F1/F2 có asserted behavior đúng defect trước; vẫn PASS. Session suite chỉ kiểm delay cho login, error-state cho read429 và logout403/500/network; không assert cooldown của read/logout429. Vì vậy134 tests xanh không bao phủ R1.
- Fresh trong Review: hai runtime probes bằng Vite source loader + Chromium trên actual UI, dùng decoded429/Retry-After fixture; cả hai tái hiện R1. Không sửa test hoặc implementation để tạo kết quả. `git diff --check` PASS.
- Không lặp full build/unit/browser suites vì exact snapshot không đổi và gap đã có targeted evidence. Không chạy root Node/backend suites để thay cho FE verification; không cài dependency hoặc sửa server/gateway config.

## Remaining gates and risk

- AC13: cần screen-reader exercise và native browser zoom signoff. CSS zoom/layout probes không thay thế hai bước này.
- AC16/T9: Auth/Platform/QA bàn giao versioned `/csrf`, public gateway/topology, startup và isolated accounts/factors qua kênh ngoài Git; sau đó kiểm browser thật không interception. Không chỉ vào internal Auth hoặc sửa BE để né dependency trong task FE.
- Fixture tests không chứng minh cookie HttpOnly/SameSite/CORS, Origin/CSRF enforcement, server revocation hoặc Tenant permissions. Runtime default false phù hợp gate hiện hành; chưa đủ điều kiện bật live.
- Bỏ kết quả đọc cũ không rollback cookie của POST đã gửi; nhiều request/tab không có snapshot atomic. Đây là giới hạn đã ghi trong approved design, không được công nhận đã kiểm hết bằng session unit tests.

## Decision and next action

**REQUEST CHANGES** do R1 là confirmed defect trong AC7 đã duyệt. Lý do này độc lập với hai live/accessibility gates đã biết; không yêu cầu mở rộng FE-only scope sang BE.

Lượt tiếp theo đề xuất `$cook` sửa R1 theo T4–T5/T7 và giữ các regression cũ, rồi `$test` lại affected branches cùng các checks thích hợp trước Review mới. Khi đã sửa R1, vẫn ghi AC13/AC16 theo evidence thực tế; không tự coi chúng đạt hoặc bật live.

Review chỉ ghi report/handoff và ignored diagnostic artifacts. Không sửa implementation/tests/config/approved plan, không stage/commit/push/merge/PR/deploy. Fingerprints FE đầu/cuối và Git status được lưu ở `.test-data/fe-auth-session-review/`; root/user work và các worktree khác được giữ nguyên.
