# Handoff: chat-eval-abc (T4)

- Plan: `docs/plans/2026-12-04/chat-eval-abc-t4.md` (APPROVED by user, 2026-12-06)
- Branch: `feat/chat-eval-abc`, created from `origin/integrate/system-final` (`3bdb2e2`). Changes are **uncommitted**, at the user's request (no commit, push or PR).
- Report: `docs/reports/2026-12-06/2026-12-06-chat-eval-abc-variant-a.md`

## Cook (2026-12-06)

### Summary

The Chat evaluation runner and the Variant A report now exist. The runner drives the real `AIPipeline` over a synthetic dataset, in `offline` (scripted LLM) and `llm` (Gemini free tier) modes. Variants B and C are modelled but report `not_run (reranker unavailable)`. Running a real model exposed four pipeline-level problems (F1 to F4 in the report).

### Tasks

| Task | Status | Evidence |
| --- | --- | --- |
| T1 preflight | DONE | Branch created. Baseline chat suite and lint recorded. Known CRLF contract-hash failure unchanged. |
| T2 dataset loader/validator | DONE | `app/evaluation/dataset.py`; 15 tests (tamper, split isolation, cross-tenant pool, ACL trap). |
| T3 dataset | DONE | `synthetic-chat-v0.1`: 20 queries copied byte-identically from the retrieval dataset (hashes verified) plus 14 hard cases. Labels are drafts. |
| T4 config and ports | DONE | `config.py`, `ports.py`; B/C `not_run` without a reranker; `RerankerPort` tested with a fake. |
| T5 runner | DONE | `runner.py`; deterministic offline; resume; budget abort; hard cases classified as technical errors. |
| T6 metrics | DONE | Citation precision, refusal accuracy (+ false refusal/answer), technical errors, latency, faithfulness aggregation, `support_in_context_rate`. Golden tests. |
| T7 reporting | DONE | `report.py`; atomic, never overwrites; credential scan covers `.env`; 11 tests. |
| T8 CLI | DONE | `python -m app.evaluation.cli run ...`; exit codes 0, 2, 3, 4, 5. |
| T9 docs | DONE | `README.md`, `docs/dataset_card.md`, `docs/rubric.md`, `docs/labeling_guideline.md`. |
| T10 hard cases | DONE | Covered in `tests/evaluation/test_runner.py` (parametrized). |
| T11 gate calibration | DEFERRED (by design) | Retrieval scores have no approved scale. |
| T12 run Variant A | DONE | Offline, and `llm` twice (26 requests, about 18k tokens each, 0 rate-limit errors). |
| T13 handoff and runbook | DONE | This file; runbook sections 8 (new row) and 9. |

### Final checks

- `pytest tests/evaluation`: 79 passed.
- Full chat suite: 482 passed, 1 failed (pre-existing CRLF hash pin), 50 skipped (Mongo integration; Docker was not running, so those tests were not re-run in this session).
- `ruff check app scripts tests/evaluation`: all checks passed.

### Files

New: `app/evaluation/{dataset,config,ports,observation,report}.py`, `metrics/{types,latency,refusal_accuracy,summary}.py`, dataset directory, `README.md`, `docs/*.md`, four test modules, report artifacts.
Modified: `runner.py`, `cli.py`, `metrics/citation_accuracy.py`, `metrics/faithfulness.py` (stubs replaced), `.gitattributes` (LF rule for the dataset), `docs/runbooks/chat-service.md`.
Deleted: `tests/evaluation/test_evaluation_runner.py` (a placeholder `assert True`).
Untouched: all production code outside `app/evaluation`.

### Deviations

1. New module `dataset.py` instead of extending `dataset_loader.py`; the old loader is left in place.
2. Report output may be inside the repository. The plan said "external path"; reports are meant to be reviewed and committed, so safety rests on new-path-only, atomic publish, a credential scan, and synthetic data.
3. `answer_relevance.py` remains an unimplemented stub (not in handbook 7.8).
4. A hard case (hc-14) deliberately encodes a known pipeline defect, and q-015 mismatches because of the seeded order; both are reported as label mismatches, not hidden.
5. `.gitattributes` was changed (LF for the dataset) because the manifest hashes file bytes.

### Open items

- **F1 (high):** refusals without `[n]` become `LLM_INVALID_RESPONSE` (502). Needs a separate production PR (`answer_parser.parse_answer`), then re-run.
- F2, F3: partial answers discarded by substring refusal detection; lexical grounding false rejections. Need decisions.
- Human faithfulness labels and review of draft qrels (especially q-004).
- B and C need a reranker from Người 3.
- Rotate the Google AI Studio key: it was pasted into the chat. Replace `LLM_API_KEY` in the (git-ignored) `.env`.
- Docker was stopped during this task; restart it to re-run the Mongo integration tests.
