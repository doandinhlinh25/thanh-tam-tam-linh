# Review: `my_feedback` in conversation history

- Task ID: `2026-12-23-chat-history-my-feedback`
- Branch: `feat/chat-history-my-feedback` (commit `21803d2`), base `origin/main` @ `40e37cc`
- Inputs: the plan, test report and handoff, plus the diff read directly (`git diff origin/main...HEAD`)
- Reviewer: independent agent, read-only. No pytest, Docker or npm run. Only the scope check was run.

## Summary

`GET /conversations/{conversationId}` now adds `my_feedback: {rating, reason} | null` to each message. User messages always get `null`. The service makes one call to `IFeedbackRepository.list_by_messages`, with only the page's assistant message ids. That call runs after `get_by_id` has confirmed the caller owns the conversation and `list_by_conversation` has returned owner-scoped messages. The Mongo query filters on `messageId $in`, `tenantId`, `ownerUserId == caller` and `userId == caller`.

The only feedback write path is `MongoFeedbackRepository.save`. It sets `ownerUserId = userId = feedback.user_id` and requires the parent assistant message to be in the caller's tenant/owner scope. A reviewer or other role therefore cannot write feedback under the owner's `ownerUserId`. `postgres_backfill.py` skips foreign-user feedback (`feedback_user_not_owner`) and always writes `ownerUserId`. Comment, `shareForReview`/`reviewSnapshot` and `needsReview` are not returned: `_my_feedback` builds a new dict with only `rating` and `reason`, and the response model has no other fields.

No Critical, High or Medium findings.

## Findings (sorted by severity)

### F1. A malformed feedback document can now fail the whole history page (Concern, Low)
- **Location**: `services/chat-service/app/repositories/mongodb/feedback_repository.py` `list_by_messages` → `_entity` (lines 27-38)
- **Finding**: `_entity` indexes `d["userId"]`, `d["rating"]`, `d["tenantId"]` and `d["createdAt"]` directly.
- **Impact**: Before this change, history never read the feedback collection. Now one feedback document missing `createdAt` or `rating` raises `KeyError`, and the endpoint returns 500 for the whole page. `save` and the backfill always set these fields, so this is unlikely. The same fragility already exists in `get_by_message_and_user`.
- **Evidence**: The projection includes the fields, but nothing guards against them being absent.
- **Recommendation**: Optional. Map with `d.get(...)` in `list_by_messages`, or skip a document that fails to map, so a bad feedback row cannot block reading history.

### F2. Numeric-string ratings are hidden instead of normalized (Suggestion, Low)
- **Location**: `services/chat-service/app/services/conversation_service.py` `_my_feedback`
- **Finding**: Only an `int` rating is normalized. A stored digit string such as `"4"` becomes `null`. `scripts/postgres_backfill.py::_rating` normalizes digit strings, and `save` stores `str(rating)`.
- **Impact**: Small. `FeedbackRequest.validate_rating` converts ints to `positive`/`negative` before `save`, and the backfill normalizes too, so digit strings should not exist. If one does, the user sees "not rated" and nothing leaks. Separately, a `bool` rating counts as an int (`True` → `negative`), but no write path produces one.
- **Recommendation**: Optional. Reuse the backfill rule: treat `text.lstrip("-").isdigit()` the same as an int, and exclude `bool`.

### F3. The projection reads `comment` it never uses (Suggestion, Low)
- **Location**: `feedback_repository.py` `list_by_messages` projection
- **Finding**: `comment` is fetched from Mongo and then dropped by `_my_feedback`.
- **Impact**: Nothing leaks today. Leaving it out of the projection would keep it from leaking in a future change. `_entity` reads it with `d.get("comment")`, so removing it is safe.
- **Recommendation**: Remove `"comment": 1` from the projection.

### F4. Test gaps (Suggestion, Low)
- No HTTP-level test for `GET /conversations/{id}` that checks `my_feedback` in the actual FastAPI response. The test report says so too. Serialization is covered through `ConversationDetailEnvelope.model_validate(...).model_dump(mode="json")`, which is close to what FastAPI does.
- `tests/contract/test_chat_routes_contract.py` does not compare `ChatMessage` properties with the runtime schema, so contract drift would not be caught. This is a pre-existing gap.
- The integration test does not insert a second user's feedback on the same message and check that it is absent. It checks isolation only by changing the query arguments. `save` cannot store `userId != ownerUserId`, so the remaining risk is low. The reported mutation test (dropping the owner/user filters makes it fail) shows the test catches the main regression.

### F5. Merge-order note for CI pins (Note)
- **Location**: `.github/scripts/check-auth-scope.sh` lines 3-15 and `.github/workflows/auth-features.yml:60`
- Verified on this branch:
  - The scope check exits 0: `git diff --no-renames --name-only origin/main...HEAD | bash .github/scripts/check-auth-scope.sh` → `EXIT=0`.
  - `git hash-object --no-filters .github/scripts/check-auth-scope.sh` = `cb42b2ec…`, matching the workflow.
  - All three pinned blobs (`43f0422…`, `4e76992…`, `4dcb1c3…`) match `git ls-files --stage`, mode 100644.
- PRs #109, #110 and #111 edit the same top block of the script and the same workflow hash line. Whichever merges second will conflict textually. After rebasing it, recompute the script hash and update the workflow line. If a sibling PR also changes `conversation_service.py`, `response.py` or the feedback repository interface, that PR's blob pins (or this one's) must be regenerated after rebase.

## Items checked with no finding
- **Index**: The unique `feedback_message_user` index `{tenantId, messageId, userId}` supports `tenantId` equality plus `messageId $in` (at most 100 ids, because the controller caps `limit` at 100). `ownerUserId` is applied as a residual filter. One query per page, no N+1.
- **Legacy documents without `ownerUserId`**: The new query would miss them. So does every existing read and write path (`get_by_message_and_user` and the `save` upsert key include `ownerUserId`), and the backfill always writes the field, so this is consistent and not a regression.
- **Rating and reason**: Stored ratings are `positive`/`negative` (`validate_rating`). `reason` is the caller's own value, capped at 255 by the request schema, matching the contract `maxLength: 255`. `needs_review` is unaffected.
- **Contract**:
  - The `nullable: true` + `allOf: [$ref]` pattern is already used elsewhere in the repo's contracts.
  - `MyFeedback` has `additionalProperties: false` and requires `rating` and `reason`, which matches the runtime output exactly.
  - The field is not added to `ChatMessage.required`, so the change is additive and backward compatible.
- **Response model**: `my_feedback: MyFeedbackSchema | None = None` serializes as `null` or `{rating, reason}`. `rating: str` is loose, but the service only emits the two enum values.
- **Abstract method**: `MongoFeedbackRepository` does not subclass the ABC; it uses duck typing, as before. `ConversationService` is the only consumer. Tests use `AsyncMock`, and the existing CRUD test sets `list_by_messages.return_value = {}`. No other service implements the interface. The gateway does not reshape message fields.
- **Scope**: The changed files match the plan. No debug leftovers. Formatting is limited to the touched files.

## Acceptance criteria
| AC | Status | Evidence (from code) |
| - | - | - |
| AC1 rated assistant → `{rating, reason}`; unrated or user message → null | Met | `conversation_service.py` uses `_my_feedback(own_feedback.get(m.id))` only when `role_str == "assistant"`; unit test |
| AC2 no `comment`; legacy numeric rating normalized | Met (int only, see F2) | `_my_feedback` returns `{rating, reason}`; test checks "private note" is absent |
| AC3 repository returns only the owner's feedback in the right tenant | Met | Filter on `tenantId`, `ownerUserId`, `userId`; integration test |
| AC4 one query per page, assistant ids only | Met | `assert_awaited_once_with([...4 assistant ids])` |
| AC5 history still renders without a feedback repo | Met | The `self.feedback_repo is not None` guard; unit test |
| AC6 no regressions | Met per test report (not re-run here) | Test report: 938 passed against a baseline of 936 plus 2 new tests; the same 16 environment errors on both, caused by Node |

## Test evidence
The tests are meaningful. They would fail if the owner filter were removed, if `comment` leaked, if user messages received feedback, or if the repository were called per message. The mutation results are reported with commands, and the test report gives the commands and the baseline comparison. I did not re-run pytest (not allowed). I re-ran the scope check and the hash checks myself.

## Remaining risks
- A malformed feedback document can cause a 500 on the history page (F1).
- CI pin conflicts with the sibling PRs (F5).

## Decision: APPROVE
No Critical, High or Medium findings, and all acceptance criteria are met. F1–F4 are optional follow-ups. Before merging after any of #109/#110/#111, rebase and regenerate the pin hash and blobs (F5).
