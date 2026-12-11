# Review sau R1: FE transport, Auth adapter, session và login

- Task: `2026-12-05-fe-transport-auth-session-login`.
- Date: 2026-12-05.
- **Decision: APPROVE WITH CONDITIONS — cho mốc FE preparation.** R1 đã đóng; không có confirmed defect mới cần Cook. Hai điều kiện chưa kiểm chứng C1/C2 bên dưới vẫn mở, chưa chấp nhận mốc live hoặc full accessibility.
- Reviewed worktree: `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-fe-auth-session`, branch `feat/fe-auth-session`, base/HEAD `365ca45a34c609962f05836fb3ecd0b0118258b4`. Working diff còn uncommitted; staged diff và committed range từ base đều trống.
- Inputs: [approved plan](../../plans/2026-12-05/fe-transport-auth-session-login.md), [Brainstorm](2026-12-05-fe-transport-auth-session-login-brainstorm.md), [Review trước R1](2026-12-05-fe-transport-auth-session-login-review.md), [Cook R1](2026-12-05-fe-transport-auth-session-login-cook-r1.md), [Test R1](2026-12-05-fe-transport-auth-session-login-test-r1.md), [handoff](../../handoffs/2026-12-05-fe-transport-auth-session-login.md).
- Review thực hiện ở stage riêng nhưng cùng Codex session đã Cook/Test; không có reviewer hoặc agent thứ hai. Không tuyên bố đây là đánh giá độc lập của một người/agent khác.

## Summary and scope

Actual tracked/untracked diff được đối chiếu plan, không chỉ đọc reports hoặc committed range trống. Fresh fingerprints67 FE files khớp exact cuối Test R1. Phần source đã đọc ở Review trước được giữ nguyên ngoài bounded R1 fix đã ghi trong Cook; lượt này đọc lại session/action guards, timer và consuming pages, Auth/HTTP contracts, provider/cache/routes, forms và các tests/evidence mới.

Phạm vi vẫn là `apps/web` và docs FE/task; không BE/contracts/gateway, dependency/migration hoặc thay đổi chính sách authorization. Shared HTTP và Auth decoder tách đúng boundary. AuthAccount không trở thành demo role/tenant membership; workspace thật chờ Tenant contract. Cookie/Origin/CSRF enforcement vẫn là trách nhiệm server/gateway.

Demo component move chỉ đổi export/import tương đối; AdminWorkspace body không bị refactor. Shared transport signature giữ compatibility, structured failures không bị mất vì HTTP status, abort tách riêng. Session masks account trong checking/logout, generation/read cancellation bỏ kết quả cũ, mutation không auto-replay. Source không thêm runtime fixture fallback hoặc persistent credential storage.

Minor deviation `RetryAction.tsx` đã được Cook ghi rõ: helper feature-local21 dòng, dùng ở ba call sites trên hai pages, chia sẻ countdown/native button. Deviation hợp lý và giới hạn trong T5; không cần library hay abstraction rộng hơn. Test thêm5 cases có mục tiêu rõ, không xóa/nới assertions cũ.

## Findings and conditions, sorted by severity

Không có unresolved **Confirmed defect** trong diff đã đọc hoặc checks đã chạy. C1/C2 là khoảng trống bằng chứng đã được plan cho phép ghi BLOCKED trong giai đoạn preparation; không phải lỗi code mới hoặc kết quả kiểm thử thất bại.

### C1 — Medium — Concern: mốc live chưa có bằng chứng public gateway/session thật

- **Location:** `apps/web/README.md:72`, `apps/web/src/features/auth/api/authApi.ts:61`, `apps/web/.env.example:1`; AC16/T9.
- **Finding:** `/csrf` vẫn source-derived, chưa có versioned operation/handoff và browser smoke thật qua public gateway cho login/MFA/restore/logout, Origin/CSRF và revocation.
- **Impact:** chưa thể xác nhận tài khoản được cấp hoạt động trên môi trường đích hoặc chấp nhận live integration. Fixtures kiểm hành vi FE, không chứng minh enforcement server/topology.
- **Evidence:** adapter ghi rõ contract gap; runtime flag default false; Test R1 AC16 BLOCKED, mọi browser Auth case dùng network interception. README/API map giữ dependency rõ, không có workaround gọi internal Auth.
- **Recommendation / condition:** Auth/Platform/QA bàn giao versioned `/csrf`, public environment/topology và isolated test accounts/factors ngoài Git; chạy live browser smoke không interception, ghi outcomes đã khử secrets. Giữ real Auth mặc định off trước khi gate này đạt; không mở rộng task FE sang sửa BE/gateway để coi dependency đã xong.

### C2 — Low — Concern: full accessibility signoff còn thiếu exercise thủ công

- **Location:** `apps/web/src/features/auth/components/RetryAction.tsx:18`, Login/MFA/account pages; AC13.
- **Finding:** screen-reader và native browser zoom chưa được exercise. Labels/status/errors/focus/keyboard và CSS zoom có coverage nhưng chưa đủ bằng chứng cho hai check này.
- **Impact:** chưa thể kết luận đầy đủ về announcements/focus với assistive technology hoặc reflow khi dùng native zoom.
- **Evidence:** Test R1 ghi AC13 BLOCKED; browser kiểm390/1440px,long text,CSS zoom200%, keyboard và focus. CSS zoom được ghi đúng là layout probe; không có report manual screen reader/native zoom PASS.
- **Recommendation / condition:** kiểm login/MFA/account và error/countdown/retry bằng screen reader và native zoom200%, ghi browser/AT, kết quả và issue cụ thể nếu có. Chỉ đóng AC13 khi có bằng chứng; không suy ra barrier đã tồn tại chỉ vì chưa test.

## Resolution of previous findings

| Finding | Current disposition | Source and evidence |
| --- | --- | --- |
| R1 — read/logout bỏ qua Retry-After | **CLOSED — FIX VERIFIED** | `authSession.ts:72` chặn refresh khi read-error deadline chưa hết; `:25`, `:59`, `:131`, `:144` giữ/khôi phục/guard logout deadline độc lập qua safe reads. Hai pages dùng RetryAction, timer không gọi action. Model/browser cases trước/sau hạn, read10s/logout60s, header thiếu/sai và cleanup đã PASS |
| F1 — coercion array platformRole | **Remains fixed** | Auth decoder so sánh enum literals trực tiếp; original regression không đổi, PASS trong full Test suite |
| F2 — email mất sau lost login response | **Remains fixed** | Non-secret email draft thuộc LoginPage, password vẫn local form; original regression và browser retained-email/password-clear/no-replay/lifecycle assertions vẫn nguyên và PASS |

R1 không được giải quyết chỉ bằng disabled button: public session actions cũng có guard. Safe reconciliation không bị chặn bởi logout deadline; nếu read riêng bị429, refresh dùng deadline đọc. Khi read phục hồi, state authenticated lại mang logout deadline còn hiệu lực. Logout success/anonymous/dispose xóa deadline. Clock chỉ mở nút sau hạn, không tạo POST hoặc retry loop.

## Acceptance criteria coverage

PASS giới hạn ở FE/known contract fixtures; không nâng chúng thành live/security certification.

| AC | Status | Review evidence / limit |
| --- | --- | --- |
| AC1 — routes/guards | PASS | App/routes real `/login`/`/account`, demo `/demo/*`, `/signup` alias và persona guards; route/default browser assertions |
| AC2 — shared transport | PASS | Strict shared envelope, business/status/cancellation/fallback tests; gateway path/origin/credentials/signal và redirect guards |
| AC3 — Auth DTO/status | PASS | Operation-specific decoder200/202/error, malformed rejection, strict profile enum và F1 regression |
| AC4 — login form | PASS | Normalized bounded email, raw bounded password, remember DTO, form/action locks và browser payload assertion |
| AC5 — MFA | PASS | Challenge chỉ202, OTP string/recovery XOR, expiry/restart/error, factor/password lifecycle; browser completion và no replay |
| AC6 — bootstrap | PASS | `/me`+`/csrf` mới commit ready,401 decoded khác malformed/403/5xx; reload fixture restoration |
| AC7 — errors/Retry-After | **PASS — R1 closed** | Source guards + countdown, independent read/logout deadlines, valid/missing/invalid delays, no auto-request; model/component/browser evidence |
| AC8 — uncertain POST | PASS | Safe read reconciliation/expected identity, no auto mutation/factor replay; F2 email retention/browser Back after completed demo render |
| AC9 — logout | PASS | CSRF header, account masked pending, success clears,403/500/network reconcile không fake success;429 preserves cooldown |
| AC10 — stale lifecycle | PASS | Generation/abort/dispose, visibility/pageshow, query family disposal và timer cleanup; không claim snapshot atomic across tabs/requests |
| AC11 — demo isolation | PASS | Auth provider không mount ở demo; query/state lifetimes riêng, no tenant-role mapping, demo zero Auth network và regression suite |
| AC12 — sensitive boundaries | PASS | Memory-only secrets, text rendering/no avatar fetch, test-only fixtures; source/storage/build evidence có giới hạn, không thay security audit |
| AC13 — responsive/accessibility | **BLOCKED** cho full signoff | C2: keyboard/focus/viewport/CSS zoom evidence có; screen reader/native zoom thiếu |
| AC14 — default-disabled | PASS | Config exact true opt-in, `.env.example` false; disabled no Auth requests và demo link, no fixture fallback |
| AC15 — checks/preservation | PASS | Actual source khớp Test snapshot;148 unit/component +14 browser PASS có logs/exits; fresh critical45 PASS; bounded paths/hashes/diff checks |
| AC16 — live gateway | **BLOCKED** | C1: public environment/versioned `/csrf` và actual session/Origin/CSRF/revocation/MFA evidence chưa có |

**14 PASS,0 FAIL,2 BLOCKED.** Plan phân biệt preparation và live; hai gaps được ghi đúng thay vì coi chúng PASS. Vì vậy decision có điều kiện, không APPROVE vô điều kiện cho toàn bộ milestone.

## Assessment of tests and checks

- Đã đọc command exit JSONs/logs và actual tests. Test R1 trên exact current snapshot chạy typecheck/build exit0, **148/148 Vitest /11 files** và **7 Auth fixture +7 default/demo Chromium PASS**; đây là kết quả stage Test, không báo như toàn bộ suites được chạy lại trong Review.
- **Fresh Review check:** `npm test --prefix apps/web -- --run src/features/auth/model src/features/auth/components src/features/auth/pages` → **exit0,45/45 tests /3 files PASS**. Evidence mới ở ignored `.test-data/fe-auth-session-review-r1/critical-auth.log` và `.json`.
- R1 cases có khả năng bắt regression: count adapter calls trước59999ms, không tự request khi hết hạn, giữ deadline sau reconcile/visibility, tách read10s/logout60s, disabled/countdown60→1, Enter retry. Cook red evidence7 failures trước sửa được giữ lại; không dựa riêng assertion phản chiếu private fields.
- Bốn HTTP-decoder→UI cases missing/invalid delay và timer replacement/expiry/unmount case kiểm những branch Test bổ sung. Original F1/F2 và R1 model/browser tests không bị nới để xanh. Không có automatic retry/sleep/timeout workaround.
- Source snapshot khớp nên không lặp build/full browser chỉ để thêm số lượt chạy; không có claim đáng ngờ hoặc failure mới buộc mở rộng checks. `git diff --check` và scope/manifest/demo-move checks PASS.
- Test/browser fixtures không chứng minh server permissions, HttpOnly/SameSite/CORS hoặc CSRF enforcement. Root Node/OPA suites không được dùng để chứng nhận FE.

## Remaining risk and final decision

**APPROVE WITH CONDITIONS**, áp dụng cho **FE preparation** của direction A sau R1. Không có confirmed defect đang mở cần quay lại Cook trong phần đã kiểm. C1/AC16 và C2/AC13 phải có bằng chứng trước khi chấp nhận các mốc tương ứng; real Auth giữ mặc định off.

Giới hạn concurrency đã có trong approved design vẫn áp dụng: bỏ kết quả đọc cũ không rollback cookie của POST đã gửi, và nhiều request/tab không có atomic snapshot ở FE. Không suy ra security/production readiness từ các suite xanh.

Recommended next action: bàn giao/hoàn tất C1 và C2 rồi cập nhật evidence; code FE không cần sửa thêm chỉ để đóng R1. Nếu user muốn tích hợp Git, cần yêu cầu riêng cho commit/PR theo frontend Git flow; review không tự authorize remote mutations hoặc activation.

Review chỉ ghi report/handoff và ignored evidence. Không sửa implementation/tests/config/approved plan; fingerprints67 FE files đầu/cuối khớp, staged diff trống. Không commit/push/merge/PR/deploy. Report Review REQUEST CHANGES cũ được giữ nguyên; quyết định này thay thế đánh giá đó cho **current reviewed snapshot** sau khi R1 đóng.
