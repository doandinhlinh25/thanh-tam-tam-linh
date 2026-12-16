# Handoff: 2026-12-11-public-tenant-course-gateway-pr-2b

## Task

- Task ID: `2026-12-11-public-tenant-course-gateway-pr-2b`.
- Original request: “`$scout sang phần 2B`”.
- Context: bước 2 public Tenant/course contract và gateway; user yêu cầu sync GitHub main trước implementation, PR riêng, nhiều checkpoint commit nhỏ và build tuần tự tránh OOM.
- Branch / worktree tại Scout: `feat/public-tenant-course-contract` tại `615b861ce0732df14193b18dfb12e6e5bb7dcfa5`, `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-tenant-course`. Chưa tạo branch/worktree 2B; chỉ hai artifact Scout uncommitted được thêm tại đây.
- Verified live main: `a5002d234f6655d39a2832fe1c40eac4e713825f`, checkpoint `2026-12-11T21:25:42+07:00`; Scout không fetch/sync checkout.
- Owner: Codex, một owner; không delegate hoặc build song song.

## Approved decisions

| Date | Decision | Approved by | Source |
| --- | --- | --- | --- |
| 2026-12-11 | Hướng A: bốn versioned Tenant/course reads, minimal DTO/shared envelope, Tenant sở hữu current ACL, Auth kiểm session; tách 2A contract/handlers và 2B gateway/HTTPS | User, từ task trước | `2026-12-11-public-tenant-course-contract.md:19`; ADR `0002-public-tenant-course-read-boundary.md` |
| 2026-12-11 | Build từng service/image một, nhiều checkpoint commit nhỏ, sync main trước implementation | User | Hội thoại và handoff/Plan 2A |
| 2026-12-11 | Chỉ chạy Scout cho PR 2B ở turn này | User | “$scout sang phần 2B” và skill supplied |

Plan 2A được approve không thay cho approval Plan 2B. Chưa có Plan/Cook hoặc authorization merge/deploy từ request Scout này.

## Stage log

### Scout — 2026-12-11 — Codex

- Status: **DONE** cho khảo sát; dependency/base strategy cần ghi trong Plan trước Cook.
- Report: [PR 2B Scout](../reports/2026-12-11/2026-12-11-public-tenant-course-gateway-pr-2b-scout.md), đủ tám mục và phân loại Verified/Assumption/Unknown.
- Inputs read: root/nested AGENTS inventory; Scout skill, workflow/skill index/handoff template; README/manifests, architecture/conventions, approved ADR/2A Plan/handoff/Brainstorm/Test/Review; public contract/router/middleware/service/repository/helper; full relevant gateway config/plugin/fixture/runner/static tests/CI. Live FE manifest được đối chiếu để tránh dùng discovery cũ.
- Git: đã chạy status, branch -vv, log -10, worktree list. Worktree 2A clean trước ghi; HEAD/remote branch cùng `615b861`; cached/live main cùng `a5002d2`; merge base a5002d2, 17 commits của 2A. Checkout gốc main `365ca45` và untracked user work được giữ nguyên, không reset/stash/clean/prune.
- GitHub: [PR #38](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/38) vẫn OPEN/unmerged, mergeable nhưng BLOCKED. Auth CI **SUCCESS**, existing Gateway Auth HTTPS CI **SUCCESS**, Operations **FAILURE**. Live main chưa có handlers/contract 2A.
- CI investigation: Operations run `48793710736`, artifact ID `16527535836`, temporary merge checkout `ecd0f23010730f8ff9fcd88e4fc53f1dbaccaac1`. Bốn Node operations subtests PASS; native Python **523 PASS / 2 FAIL / 2 SKIP**: cancellation sau issue actor delegation và hash Retrieval contract. Chat/Retrieval diff main..HEAD exit 0; không rerun fresh main hoặc sửa các lỗi này trong Scout. Native Java sau failed Python chưa chạy ở Operations step này. ZIP artifact chỉ đọc trong memory.
- Verified gateway gap: chưa có bốn Tenant/course paths, Tenant service trong HTTPS fixture hoặc Tenant DB user. Production routes mount unchanged; legacy OPA/plugin giữ fail-closed. Direct 2A evidence không thay real Kong 2B evidence.
- Verified implementation constraints: malformed/uppercase ID cần tới Tenant validator; direct unsupported method 405 khác gateway no-route; CORS/no-store/HEAD/conditional status phải giữ. Existing `new URL()` helper chuẩn hóa dot segments trước khi gửi, cần raw-path probe để có boundary evidence thật. Shared Node fixture image đã build Auth/Tenant nhưng không COPY contracts; schema helper cần contract accessible trong runner.
- Resource/isolation finding: runner hiện build `auth-service` và `kong` cùng một compose build; Plan cần tách tuần tự, có thể reuse một Node image cho Auth/Tenant. Dừng Mongo chung tác động cả hai service, chưa đủ chứng minh Tenant DB outage độc lập. New credentials cần scoped DB role, redact và cleanup exact project.
- Baseline thực chạy: `node --test test/gateway-auth-config.test.js test/operations-config.test.js test/tenant-course-contract.test.js` **17/17 PASS**, exit 0, không skip/cancel. `git diff --check` exit 0. Không build/install/start fixture hoặc rerun integration suites.
- Environment verified: Node 24.14.0, npm 11.9.0, Docker Engine reachable 29.8.1, Compose 5.5.1, OpenSSL 3.0.2. OPA CLI không có PATH; fixture/CI Node22 và production Node Dockerfile26 là các môi trường khác, chưa đồng nhất bằng assertion.
- Files affected: chỉ report và handoff này; không source/config/contract/test changes, fetch/checkout/branch/commit/push/PR/merge/deploy. Không sửa historical 2A artifacts.
- Assumptions: reuse isolated gateway fixture/script, shared Node image và contract helper; không build Java/Python/FE image. HTTPS integration chỉ chuẩn bị handoff FE, không bật FE live.
- Unknowns: real Kong path normalization/priority/raw-query behavior cho new routes; raw encoded-path matrix; independent Auth/Tenant/OPA outage evidence; method/headers/status preservation và memory/latency khi fixture mới chạy. Chưa có runtime 2B hoặc browser proof.
- Decisions needed: Plan chọn base/dependency strategy trước Cook, ưu tiên main mới đã có 2A. Nếu stack base vào branch 2A, PR workflows hiện chỉ target main nên phải định nghĩa CI strategy rõ. Không tự merge #38, không bypass Operations failures.
- Remaining work: user chọn Plan; soạn/duyệt Plan 2B; Cook theo approved scope với checkpoint commits/build tuần tự; Test/Review riêng; chỉ publish khi user yêu cầu.
- Recommended next skill: **`$plan` PR 2B** — A/ADR và cách chia PR đã chốt, không cần duyệt lại thiết kế trong Brainstorm. Chỉ quay lại Brainstorm nếu đổi quyền, policy hoặc mở rộng beyond four reads.

### Plan — 2026-12-11 — Codex

- Status: **DONE / DRAFT**, chờ người dùng duyệt bản Plan mới. Request “`$plan cho 2B`” không tự duyệt implementation hoặc bắt đầu Cook.
- Plan: [PR 2B](../plans/2026-12-11/public-tenant-course-pr-2b.md), đủ 12 sections; T0–T7, V0–V8 và AC1–AC12 có verification mapping. Hướng A/ADR từ 2A được giữ, không mở lại Brainstorm hoặc phê duyệt thay user.
- Recheck: `git status --short --branch`, `git log 615b861..HEAD --oneline` (rỗng), worktree list, relevant source/fixtures/CI. Live main kiểm lại bằng ls-remote lúc `2026-12-11T22:00:30+07:00` vẫn `a5002d2`; local/remote 2A `615b861`; #38 OPEN/unmerged/BLOCKED. Auth/Gateway SUCCESS, Operations FAILURE như Scout; không rerun hoặc sửa CI trong Plan.
- Branch policy đề xuất: Cook sau approval fetch/đối chiếu main, tạo worktree/branch `feat/public-tenant-course-gateway` riêng. Nếu 2A chưa merge, cho phép local stack trên reviewed 2A + main mới để tiếp tục; trước publication phải fresh main có 2A và diff chỉ 2B. Không tự merge #38, tạo stacked PR vào base không có CI, gộp PR #37 hoặc rewrite history.
- T0–T7: safe base/deps; four exact HTTPS routes/static ownership; real Tenant fixture/DB user/health/contract mount; raw HTTPS client và real login/role/query; headers/path/conditional; independent Auth/Tenant/OPA faults + committed/in-flight revocation; CI/sanitize/cleanup; docs/metadata/ADR/handoff.
- Technical choices cho approval: service `tenant-public-read-service`, four segment-shape regex, GET/HEAD/OPTIONS only, strip_path false, timeouts3s/10s/10s/retries0; service-owned ACL và one CORS owner. Shared Node image reuse Auth/Tenant, Node image build xong mới build Kong. Không build thêm Java/Python/FE image.
- Fault/race evidence: fixture-only Auth forwarder có authenticated internal control và second-introspection barrier, luôn gọi Auth thật cho identity; appName-scoped Mongo aggregate failpoint chỉ trong test container; stop Auth/Tenant riêng và OPA, restore/recovery assertions. Không production test hook, root runtime credential, fake allow identity, blanket routing hoặc policy weakening.
- Raw client gửi nguyên request target; Kong normalization được verify theo từng actual status/owner/ACL. Không gắn giả định mọi encoded path phải 404; private paths không được mở và public alias vẫn phải enforce quyền. Direct405 khác gateway no-route404 được ghi rõ.
- Resource evidence: bounded bytes/deadlines/counters, all phases tuần tự, no global prune. Proposed `GATEWAY_TEST_ABORT_AFTER_PHASE=tenant-functional` chỉ inject failure để prove finally/cleanup exit nonzero; normal + controlled failure cleanup exact project và secret scans. Đây là planned addition, chưa chạy.
- CI: giữ existing job/check name và main target; thêm exact new paths vào Auth allowlist và config discovery. Không bypass inherited Python failures hoặc nới expected hash. Metadata đổi sang `configured-pr-2b` chỉ sau real runtime PASS, không có nghĩa deployed/browser/FE live.
- Validation của Plan: kiểm đủ 12 sections, task IDs, 12 AC mappings, V0–V8, relative links và trailing whitespace đều PASS; tracked/staged implementation diff vẫn rỗng. Không npm/build/Docker runtime/branch/install/fetch/commit/push/PR/merge/deploy trong stage này. Chỉ thêm Plan và nối handoff; Scout report giữ nguyên; checkout gốc/user work intact.
- Risks/remaining: #38 chưa merged và Operations đỏ; real Kong normalization, failpoint scope, race/fault recovery và runtime limits chờ implementation/Test. Publication/remote CI subgates tách với local Cook/Test. Optional S1 timing improvement của 2A không thuộc required scope 2B.
- Next: user duyệt Plan và gọi **`$cook`**, hoặc yêu cầu sửa Plan. Theo [Plan skill](../../.agents/skills/plan/SKILL.md), “Present the plan and ask for approval”; chỉ sau explicit approval mới đổi Status thành APPROVED và triển khai.

### Cook approval / T0 — 2026-12-12 — Codex

- User approved: “xác nhận plan $cook”; Plan Status APPROVED (by user, 2026-12-12). Standing small-commit/sequential-build instruction remains authorized.
- Fetched origin and verified main a5002d2 / PR38 head615b861, still unmerged. New local dependency worktree: `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-tenant-course-gateway`, branch `feat/public-tenant-course-gateway`, base615b861; main is ancestor, no merge delta needed. Publication still depends on main containing 2A.
- Original checkouts/user work retained. Copied three task artifacts without overwriting files. No source/dependency changes at this checkpoint. Owner single Codex; no agents.

### Test — 2026-12-12 — Codex

- Status: **PARTIAL**. Full local verification passed; publication and browser/deployment gates remain pending.
- Report: [PR 2B Test](../reports/2026-12-11/2026-12-11-public-tenant-course-gateway-pr-2b-test.md).
- Actual diff was re-read. HEAD is `6710430`; no staged changes; only the planned T7 metadata/docs/script edits plus the Cook report remain uncommitted. `git diff --check` passed.
- Static gateway/contract/scope checks passed 22/22. `npm test` passed all root, workspace, Auth, actor-delegation, and Tenant/course suites. `npm run typecheck` passed after the build. Focused Operations regression passed 4/4.
- Final isolated `npm run test:gateway-auth` passed all 21 phases at `.test-data/duy-tam-gateway-0d5d98583547/report.json` with cleanup and secret scan passing. Controlled-failure run at `.test-data/duy-tam-gateway-117454ae6ece/report.json` exited 1 as injected, with cleanup and secret scan passing. Exact project resource filters returned no containers, networks, or volumes.
- AC2–AC10 are PASS locally. AC1 is PARTIAL until 2A is merged and the branch is integrated against fresh main; AC11 is PARTIAL because this branch has no remote CI and the inherited PR #38 Operations check is still failing; AC12 is PARTIAL because browser/SameSite, live FE, deployment and production performance remain separate gates.
- Host OPA CLI is absent, but the pinned OPA fixture image passed its policy checks. No frontend check was required because `apps/web` remains empty/planned and no FE source changed.
- Recommended next stage: **`$review`**. Do not push/create the PR until the approved publication gate (2A merged, fresh-main sync, 2B-only diff) is satisfied.

### Review — 2026-12-12 — Codex

- Decision: **APPROVE WITH CONDITIONS**. Report: [PR 2B Review](../reports/2026-12-11/2026-12-11-public-tenant-course-gateway-pr-2b-review.md).
- Read-only review of diff `615b861...6710430` and the current unstaged/untracked files found no Critical or High issue and no unplanned implementation scope. The review reran the focused gateway/contract tests: 8/8 PASS. No implementation file was changed during Review.
- Finding R1 (Low, confirmed): `scripts/gateway-auth.mjs` validates an invalid `GATEWAY_TEST_ABORT_AFTER_PHASE` after creating secret-bearing fixture files and before entering `try/finally`; that configuration error can leave `.env` and TLS files in `.test-data` without cleanup/report. Move validation before fixture creation or protect setup and add a regression check before publication.
- AC2–AC9 and AC12 pass; AC1/AC11 remain partial due to the publication base and remote CI gates; AC10 is conditional on R1. Live `origin/main` remains `a5002d2`; PR #38 is OPEN/BLOCKED with its inherited Operations check failing.
- Conditions before publication: address R1; then wait for 2A to merge, sync fresh main, reduce the branch diff to 2B only, rerun affected checks and require remote CI on the published head. No push/PR/merge/deploy was performed or authorized by this review request.
- Recommended next stage: return to **`$cook`** to fix R1, then rerun `$test` and `$review` as needed.

### Cook follow-up — 2026-12-12 — Codex

- Addressed Review finding R1 in commit `fcac434 fix(gateway): validate abort phase before fixture setup`.
- `GATEWAY_TEST_ABORT_AFTER_PHASE` is now validated before Docker preflight, fixture directory creation, or secret generation. Added an ordering regression check to `test/gateway-tenant-course-config.test.js`.
- Targeted gateway/contract tests passed 8/8; syntax and whitespace checks passed. Invalid value exited 1 with the expected error and created no new fixture directory. Valid `tenant-functional` controlled failure still exited 1 by design and recorded cleanup/secretScan PASS; its exact project had no remaining containers, network or volume.
- Only the two R1 files were committed. The prior unstaged T7 metadata change in `scripts/gateway-auth.mjs` and other existing work remain untouched. No push or PR action.
- Next: `$test`, then `$review` to refresh evidence and close the review condition. Publication remains blocked on 2A merge, fresh-main sync/2B-only diff, and remote CI.

### Cook follow-up — fault-phase stability — 2026-12-12 — Codex

- The prior Test run had one intermittent `tenant-auth-faults` failure. Investigation found that the fixture's `slow` Auth probe flushed headers and stalled only the body, allowing Tenant's `fetch()` to resolve before JSON parsing timed out. That could produce `AUTH_RESPONSE_INVALID` instead of the intended `AUTH_SERVICE_UNAVAILABLE` transport fault.
- Updated `test/gateway-tenant-course-auth-probe.mjs` so `slow` mode leaves headers pending; updated the E2E failure message to show the received public code and added a static guard in `test/gateway-tenant-course-config.test.js`. Production Auth/Tenant behavior and assertions are unchanged. Checkpoint commit: `bb8c443`.
- Static/config checks passed 22/22; both sequential full `npm run test:gateway-auth` runs passed all 21 phases, including `tenant-auth-faults`, with cleanup and secret scans passing. The second report is `.test-data/duy-tam-gateway-ffc93a1191fd/report.json`; exact project resource checks found no remaining containers, network or volume.
- Report: [fault stability Cook](../reports/2026-12-11/2026-12-11-public-tenant-course-gateway-pr-2b-fault-stability-cook.md). No push/PR/merge/deploy was performed. Next stage: `$test`, then `$review`.

### Test follow-up — 2026-12-12 — Codex

- Tested current HEAD `bb8c443` with the existing unstaged T7 metadata/docs changes preserved. Gateway preflight, syntax, whitespace, static/config/contract checks (**22/22**), `npm test`, `npm run typecheck`, and focused Operations regression (**4/4**) all passed.
- The current sequential `npm run test:gateway-auth` run passed all **21 phases**, including `tenant-auth-faults`; report `.test-data/duy-tam-gateway-b95972ca86b1/report.json` has `result=PASS`, `cleanup=PASS`, and `secretScan=PASS`.
- `GATEWAY_TEST_ABORT_AFTER_PHASE=tenant-functional npm run test:gateway-auth` exited 1 as the intended injected failure. Report `.test-data/duy-tam-gateway-22cf1a101838/report.json` records the injected phase, `cleanup=PASS`, and `secretScan=PASS`; exact project resource checks found no containers, networks, or volumes.
- Overall Test status: **PARTIAL**. AC2–AC10 pass locally; AC1/AC11/AC12 remain partial for unmerged 2A/fresh-main and remote CI, browser/live FE/deployment/performance gates. No new implementation failure. Report: [PR 2B Test](../reports/2026-12-11/2026-12-11-public-tenant-course-gateway-pr-2b-test.md).
- Recommended next stage: `$review`. Do not push or open the PR until the approved 2A merge/fresh-main publication gate is satisfied.

### Review follow-up — 2026-12-12 — Codex

- Decision: **APPROVE WITH CONDITIONS**. Re-read the complete diff from reviewed 2A base `615b861`, current uncommitted/untracked files, Plan ACs, and the latest Test report. R1 (invalid abort value before fixture setup) is closed by `fcac434`; the current Cook fix is `bb8c443`. The review reran `node --test test/gateway-tenant-course-config.test.js test/tenant-course-contract.test.js` and `git diff --check`: **8/8 PASS**.
- New finding R2 (Low, confirmed): `scripts/gateway-auth.mjs:52-81` creates `.env`, TLS key/certificate and permissions before the `try/finally` cleanup scope. OpenSSL/filesystem/chmod setup errors can leave generated credentials in `.test-data` without a report or cleanup. This is distinct from the fixed invalid-abort path.
- Condition: move setup under cleanup protection or add an outer generated-directory cleanup/report path, add a deterministic setup-failure regression, and rerun relevant static/gateway checks. AC2–AC9 and AC12 otherwise pass from current code/evidence; AC1/AC11 remain partial for 2A/fresh-main and remote CI.
- Report: [PR 2B Review](../reports/2026-12-11/2026-12-11-public-tenant-course-gateway-pr-2b-review.md). No implementation files were changed during Review. Return to `$cook` for R2, then `$test` and `$review`.

### Cook follow-up — R2 setup cleanup — 2026-12-12 — Codex

- Added `prepareGatewayFixture()` to create the generated `.env` and TLS files under failure cleanup. It removes the unique directory only after this run successfully created it, so a pre-existing directory collision is preserved. Failures during OpenSSL, write, or chmod return a sanitized error after cleanup. Checkpoint commit: `8e3fcf6`.
- Added an injected missing-OpenSSL regression that proves the fixture directory is removed. The abort-phase ordering guard remains in place.
- Syntax checks passed; static/config/contract checks passed **18/18**; full `npm run test:gateway-auth` passed all **21 phases**, with `cleanup=PASS`, `secretScan=PASS`, and no exact-project resources remaining. Report: [R2 Cook](../reports/2026-12-11/2026-12-11-public-tenant-course-gateway-pr-2b-r2-cook.md).
- This is within T6 fixture cleanup/evidence and T5 regression coverage. No production behavior or dependency changed. A separate setup report is not written because Compose has not started and the created directory itself is removed; this deviation is recorded in the Cook report.
- Next: `$test`, then `$review` to close R2. Fresh-main/2A merge, remote CI, and other publication conditions remain pending.

### Test follow-up — 2026-12-12 — Codex

- Tested current HEAD `8e3fcf6` with the existing T7 metadata/docs/script changes preserved. Preflight (Docker 29.8.1, Compose 5.5.1, OpenSSL 3.0.2), syntax/whitespace, static/config/contract checks (**23/23**), `npm test`, `npm run typecheck`, and focused Operations regressions (**4/4**) all passed.
- The sequential full `npm run test:gateway-auth` passed all **21 phases**. Report `.test-data/duy-tam-gateway-bc3fd980a74e/report.json` records `result=PASS`, `cleanup=PASS`, and `secretScan=PASS`.
- `GATEWAY_TEST_ABORT_AFTER_PHASE=tenant-functional npm run test:gateway-auth` exited 1 at the intended injected failure. Report `.test-data/duy-tam-gateway-9e9a69ecb924/report.json` records `INJECTED_FAILURE`, `cleanup=PASS`, and `secretScan=PASS`; exact-project container, network, and volume filters were empty.
- Overall Test status: **PARTIAL**. AC2–AC10 pass locally; AC1, AC11, and AC12 remain partial pending 2A merge/fresh-main integration and remote CI, browser/live FE, deployment, and production performance gates. No new implementation failure.
- Updated report: [PR 2B Test](../reports/2026-12-11/2026-12-11-public-tenant-course-gateway-pr-2b-test.md). Recommended next stage: `$review`.

### Review follow-up — 2026-12-12 — Codex

- Decision: **APPROVE WITH CONDITIONS**. Refreshed read-only review covers `615b861..8e3fcf6`, current unstaged T7 edits and untracked task artifacts. No new code finding; prior R1 and R2 are closed.
- Independently reran `node --test test/gateway-tenant-course-config.test.js test/tenant-course-contract.test.js`: **9/9 PASS**. Committed and worktree `git diff --check` also passed. No implementation files were modified during Review.
- AC2–AC10 and AC12 pass review. AC1 remains partial until 2A is merged to fresh main and this branch is reduced to a 2B-only diff. AC11 remains partial without remote CI; GitHub reports PR #38 OPEN/BLOCKED, `main=a5002d2`, Operations FAILURE, Auth/Gateway SUCCESS.
- Before publication: wait for 2A merge, sync/integrate fresh main, verify 2B-only diff, commit remaining approved T7 work, and run remote CI. Browser/SameSite, live FE, deployment and production performance remain downstream gates. No push, PR, merge or deploy was performed.
- Report: [PR 2B Review](../reports/2026-12-11/2026-12-11-public-tenant-course-gateway-pr-2b-review.md). The decision does not authorize publication.
