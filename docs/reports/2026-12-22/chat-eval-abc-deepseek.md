# Chat answers with rerankers A, B and C (DeepSeek V4.1 Flash)

Date: 2026-12-22. Owner: Người 04 (Chat/RAG/Evaluation).

DeepSeek V4.1 Flash is Chat's official model from 2026-12-22. This report
repeats the answer-level A/B/C comparison with it. The Qwen run
(`chat-eval-abc-qwen.md`) and the Nemotron run stay as historical results.

**Read this first.** In this dataset A is not a real search result. Each case
has a fixed pool of passages, and A shows them in a seeded pseudo-random order
(`seeded_order`); B and C rerank that same pool. The table shows that both
rerankers recover from a poor order, not that they beat real retrieval. On
real Qwen dense retrieval A scored highest (nDCG@8 0.877, against B 0.839 and
C 0.853; see `abc-reconciliation.md`), so A stays the default variant.

## Setup

| Item | Value |
| --- | --- |
| Dataset | `synthetic-chat` v0.1.1, fingerprint `47ebbbdf…5ee14b`, split `all`, seed 42. Synthetic only; nothing real is sent to the relay. |
| LLM | `deepseek-v4.1-flash-free` through `https://100milionseek.top/v1`, temperature 0.1, `LLM_MAX_OUTPUT_TOKENS=1024`, `LLM_TIMEOUT_SECONDS=120`, prompt v1 |
| Pipeline | `candidate_k=20`, `final_k=8`, code at `2a54c67` (includes the cited-refusal parser fix) |
| B / C | `bge-reranker-v2-m3@953dc6f6f85a` / `bge-c-projection-v1-6b38d222c67b0395`, replayed from Retrieval's `score_pairs` |
| Pacing | 3 requests per minute (one call every 20 s) |

Overload handling: a case that failed with a provider error
(`LLM_UNAVAILABLE`, `LLM_PROVIDER_UNAVAILABLE`, `LLM_UPSTREAM_TIMEOUT`,
`LLM_UPSTREAM_BAD_GATEWAY`, `LLM_PROVIDER_RATE_LIMITED`) and was not expected to
fail would have been re-run with `--resume-from`, so overload is never counted
as a wrong answer. No case needed it: all three runs completed on the first
attempt with no provider error.

Outputs: `chat-eval-llm-A-deepseek/`, `chat-eval-llm-B-deepseek/`,
`chat-eval-llm-C-deepseek/`.

## Results

All 34 cases, descriptive only:

| Metric | A | B | C |
| --- | --- | --- | --- |
| Expected outcome match | 32/34 | **34/34** | **34/34** |
| False refusals | 2/21 | 0/21 | 0/21 |
| False answers | 0/8 | 0/8 | 0/8 |
| Citation precision | 25/29 (0.862) | 30/33 (0.909) | 30/32 (0.938) |
| Support in context | 23/24 | 24/24 | 24/24 |
| Unexpected technical errors | 0 | 0 | 0 |
| LLM requests / tokens | 26 / 40,239 | 27 / 42,374 | 26 / 40,594 |
| LLM latency p50 / p95 | 7.3 s / 25.5 s | 8.7 s / 31.8 s | 7.8 s / 55.2 s |

Held-out `test` split (10 cases):

| Metric | A | B | C |
| --- | --- | --- | --- |
| Expected outcome match | 8/10 | 10/10 | 10/10 |
| False refusals | 2/8 | 0/8 | 0/8 |
| Citation precision | 7/9 | 11/13 | 11/13 |

The five technical errors in every run are the dataset's injected hard cases
and are all expected.

A's two misses are the same as with Qwen: **q-004** (multi-evidence) and
**q-015** (mixed language) were refused because A's seeded order left the
supporting passages outside the top 8. B and C answered both. hc-02, which B
got wrong with Qwen, was refused correctly by all three variants.

## What this supports

- With DeepSeek, B and C match every expected outcome and A misses the same
  two cases it missed with Qwen. B and C cannot be told apart on outcomes.
- Citation precision is lower than with Qwen (0.86–0.94 against 0.93–0.96).
  DeepSeek writes longer answers with more citations, and some cite a passage
  that does not carry the claim. The blind grading pack will show whether this
  also lowers faithfulness.
- The sample is small (34 cases, 10 in `test`) and synthetic.
- Faithfulness was graded on the blind pack; see the next section.

## Faithfulness

Tam graded all 197 claims of the blind pack `faithfulness-deepseek-review/`
(61 answers, variant hidden) on 2026-12-22, following `rubric.md`. The labels
are human (`--label-source human`), but they come from **one grader who also
owns the Chat component**, not from an independent reviewer, and the
two-grader calibration in section 5 of the rubric was not done. Treat the
numbers as a first measurement, not an independent one.

| | A | B | C |
| --- | --- | --- | --- |
| Faithfulness, all answered | 54/57 (0.947) | 67/69 (0.971) | 65/71 (0.915) |
| Faithfulness, `test` split | 18/18 | 28/29 | 27/29 |
| Label coverage | 19/19 | 21/21 | 21/21 |

The 11 claims graded unsupported fall into three groups:

- **Dropped hedge (5):** the answer states as fact what the source says "can"
  happen ("can suit stable constraints", "can increase maintenance cost").
- **Beyond the evidence (4):** claims the cited chunk does not make. Three are
  summary sentences in C, which tends to end with a summary paragraph (calling
  the Open/Closed approach "safe", saying short cycles help "cope with
  change"); one is A tying Dependency Injection to coupling with a chunk that
  only defines DI.
- **No citation (2):** a sentence with no `[n]` next to it (q-003 C, q-014 B).

C's lower score comes from those summary sentences, not from wrong facts.
With 57–71 claims per variant, a difference of two or three claims is within
noise, so faithfulness does not separate the variants either.

Files: the graded sheet `results/grading_sheet-tam.csv` (SHA-256
`efec929f…2444564`), the per-variant labels `results/labels-{A,B,C}.csv` from
`key/expand_labels.py`, and the `score` outputs `results/score-{A,B,C}/`.

## Limitations of the relay

- The relay is a third-party service, not DeepSeek's own API. Only synthetic
  evaluation data was sent to it, and real course data should not be.
- Every call reports about 780 more input tokens than the same prompt used on
  Qwen (median 777–779 per variant, range 687–1,017). Chat did not send them,
  so the relay most likely adds its own system prompt. Token counts and any
  cost estimate from this provider are therefore inflated, and the injected
  text may influence answers in ways this evaluation cannot see.
- Latency is far higher than Qwen on Groq (p50 about 8 s against 0.5 s) and
  has a long tail (p95 up to 55 s). An earlier test saw 3 of 18 calls return
  503 overload with `retry_after` 20 s; it did not happen in these runs, but
  users would see it as `LLM_UNAVAILABLE`.
- `deepseek-v4.1-flash-free` is not in Chat's price table, so usage is stored
  with `costStatus=unpriced`.
