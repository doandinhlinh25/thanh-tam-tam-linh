# Chat readability and local web rebuild

- Request/approved scope: fix tiny text in the supplied student assistant screenshot, allow document names to wrap, rebuild only web, and remove the superseded web image after successful verification. The user directly approved this small change; no backend changes were needed.
- Worktree: `thanh-tam-tam-linh-fe-auth-session`, branch `feat/fe-auth-session`, baseline `365ca45`. Existing tracked/untracked feature work was preserved; no commit, push, merge, dependency change, or volume cleanup.

## Cook

- `apps/web/src/shared/theme/styles.css`: main chat/question/composer text 11–12px → 16px; source names/page badges 7–8px → 14px; supporting text 14px, timestamps 13px, navigation 15px. Stable rem sizes prevent nested relative-size shrinkage and retain readable text on mobile.
- Citation filenames wrap within their button; page badges can move onto the next line. Source-list filenames also wrap. Increased secondary-text contrast, source drawer typography, and relevant control sizes; stack chat/context below 1100px to keep text usable beside the sidebar.
- This report and `docs/handoffs/2026-12-05-local-containers.md` record the authorized rebuild and verification. No auth/session/chat behavior changes.
- All requested tasks complete. No additional dependencies or significant scope deviations.

## Executed checks

- `npm run test:e2e --prefix apps/web -- --workers=1 --output=../../.test-data/readability-fix/browser-demo`: **7 passed**, including chat, citation keyboard/focus and contrast, feedback, retry, and course isolation.
- Layout probe against Vite and then the actual rebuilt Nginx container at `http://localhost:3000`: **PASS at 390, 768, 1024, 1440, 1920px**. Main text measures 16px, source/notes 14px; a deliberately long filename spans multiple lines without ellipsis or horizontal overflow. No page errors. Screenshots inspected at 390 and 1920px. The injected filename is layout-only browser data, not a fixture/source change.
- `node infrastructure/local/local.mjs build web`: **exit 0**; TypeScript and Vite production build pass. Only web was built; no parallel service builds.
- `docker compose --parallel 1 -p thanh-local --env-file infrastructure/local/.env -f infrastructure/sandbox/compose.yaml -f infrastructure/local/compose.yaml up -d --no-build --no-deps --wait --wait-timeout 60 web`: **exit 0**. New web container healthy, OOMKilled false; `/healthz` returns 200/`ok`.
- Actual browser auth smoke through Nginx/Kong: login200, restored session on reload, invalid CSRF403, logout200, anonymous me401. No request interception or browser-storage credentials.
- Container IDs compared before/after: only `thanh-local-web-1` changed. Other services and unrelated containers preserved.
- `git diff --check`: **PASS**. No new unit tests for this CSS-only fix; existing browser behavior checks and layout probes cover the changed behavior. Native zoom and screen-reader testing were not performed.

## Image replacement

- Old: `sha256:1de86027094e7afbd8da950d59cba80c672ef070a020cbd28b6cf5eaf8ceb9c3`.
- New/current `thanh-local-web:dev`: `sha256:e0d5eacb9e3597f4464b6316b0e9de517aa4e6060249c83ac23cb0dd0440905f`.
- After the successful replacement, the old image was already absent: `docker image inspect` returned `No such image`, image inventory did not contain its ID, and no container referenced it. A planned explicit image removal was therefore unnecessary. No global prune or force deletion was used.
- Evidence is ignored under `.test-data/readability-fix/`: original styles, before/after screenshots, measured fonts/layout, build log, container ID inventories, auth status log, and `image-replacement.json`.

Local demo: `http://localhost:3000/demo/login` → Sinh viên → Trợ lý AI. Real account entry remains `http://localhost:3000/login`.
