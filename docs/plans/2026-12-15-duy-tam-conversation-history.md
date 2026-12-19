# Conversation history utilities — IMPLEMENTATION REQUESTED

User requested backend implementation of rename, title search, pin/archive and
conversation export. Preserve all frontend source and unrelated features. This is
a direct implementation request; no separate plan approval is claimed.

Base: main `1631873`. Branch: `feat/duy-tam-conversation-history-tools-20261215`.

## Scope and acceptance criteria

1. Reuse existing conversations/messages, with additive library metadata.
2. Provide owner-only metadata GET/PATCH, literal title search with bounded cursor
   pagination and pin/archive filtering, JSON/TXT export.
3. Verify active tenant membership and current course read permission, including
   rechecks before releasing reads/exports. No role-based ownership bypass.
4. Browser mutations reuse exact Origin and Tenant-verified CSRF. No new service
   credentials, identity headers, or stored browser proofs.
5. Preserve old read/delete response shapes. Archived threads leave the normal
   history list but remain available by ID and can be restored. Chat writes must
   preserve organization metadata and customized title.
6. Compare-and-set revisions prevent concurrent organization changes being lost.
7. Bound exports, fail without partial output, retain historical citation labels
   only. Validate deleted/changed parent before release.
8. Add OpenAPI, examples, additive index migration, exact gateway routes, CI
   scope/routing and tests. Leave feature off by default. No push or merge.

## Validation

Native Mongo replica-set integration for real query/update/transaction behavior;
HTTP boundary tests with fake external Tenant authority only. Full Chat unit,
contract and integration regressions; Node regression/build, typecheck, config
checks, Ruff on new Python files and `git diff --check`.
