# Conversation history — local validation

Subsequent PR #47 review/fix full rerun: **579 passed, 2 skipped**, 59.85 seconds;
see [follow-up report](pr47-conversation-history-followup.md). Results below
describe the initial implementation run.

Branch: `feat/duy-tam-conversation-history-tools-20261215`; base main `1631873`.
Tests run on uncommitted working-tree implementation, not a published commit.

| Check | Evidence/result |
|---|---|
| Full Chat unit/contract/integration | `node .test-data/conversation-native.cjs tests/unit tests/contract tests/integration` — **577 passed, 2 skipped**, one existing Starlette/httpx deprecation warning, 63.09 seconds |
| New contract plus CORS test added after full run | `python -m pytest -p no:cacheprovider tests/contract/test_conversation_library.py -q` — **2 passed** |
| Node regression and workspace build | `npm test` — exit 0, nine suites, **131 tests passed**, no skipped/failing tests |
| Typecheck | `npm run typecheck` — exit 0 |
| Gateway/CI config | `node --test test/operations-config.test.js test/gateway-auth-config.test.js` — **15 passed** |
| Python style | Ruff check on six new Python files; format on new files — passed |
| Whitespace | `git diff --check` — passed |

Native test harness starts a disposable MongoDB 7.0.24 replica set and runs the
actual Python Mongo queries and HTTP controllers. Tenant authority alone is fake
for deterministic permission changes. No production database, browser session or
service secret is used. Harness and detailed console logs remain ignored under
`.test-data/`; commands/results are recorded here for the handoff.

The two skips are existing Mongo principal-isolation tests: MONGODB_AUTH_TEST_URI
is not configured. Tests do not establish database-user permission isolation.
One redundant gateway-config run under the restricted shell failed to launch Git
Bash (Windows exit 3221225794); rerun with native tool permissions passed 15/15.
The full Node run also passed in that environment.

Coverage includes legacy metadata defaults, literal regex-character search,
pin-first stable cursor tie-breaking, cursor/filter mismatch, archive/restore,
stale chat save preservation, concurrent revision CAS, owner/tenant isolation,
current course denial, dependency failure, invalid session, Origin/CSRF, body/query
validation, feature flag, empty/filtered pages, JSON/TXT attachments, chronological
messages, safe citation projection, hard deletion, export message/byte bounds,
revocation and parent deletion/change before export release, timeout mapping and
browser PATCH preflight without actor spoofing headers.

The first native run caught a wrong findOneAndUpdate timeout keyword. Corrected
to Mongo maxTimeMS; the full run above includes the corrected code. No Docker/Kong
E2E, deployed-service E2E, authenticated Mongo principal test or GitHub CI run is
claimed. New API controls are not connected to frontend, which is untouched.
