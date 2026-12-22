# Chat answers with rerankers A, B and C (Qwen on Groq)

Date: 2026-12-22. Owner: Người 04 (Chat/RAG/Evaluation).

This report compares the three retrieval variants at the answer level: the
same 34 cases of `synthetic-chat` v0.1.1 go through Chat's real pipeline and a
real LLM, and only the order of the evidence differs.

## Setup

| Item | Value |
| --- | --- |
| Dataset | `synthetic-chat` v0.1.1, fingerprint `47ebbbdf…5ee14b`, split `all`, seed 42 |
| LLM | `qwen/qwen3.8-27b` on Groq, temperature 0.1, `LLM_MAX_OUTPUT_TOKENS=1024`, prompt v1 |
| Pipeline | `candidate_k=20`, `final_k=8`, code at `ed16ed7` |
| A | Chat's own order (dense candidates, no reranker) |
| B | `bge-reranker-v2-m3@953dc6f6f85a`, scores from Retrieval's `score_pairs` |
| C | `bge-c-projection-v1-6b38d222c67b0395` (Linh's checkpoint, SHA-256 `6b38d222…4c55`) |
| Pacing | 4 requests per minute; no call was rate limited in any run |

B and C replay scores that Retrieval computed for the 209 question–passage
pairs Chat exported (`export-pairs` → `score_pairs` → `run --reranker-scores`).
The LLM calls are real. The retrieval step is the evaluation's in-process
fixture, so `retrieval_ms` is not a service latency.

Outputs: `chat-eval-llm-A-qwen/`, `chat-eval-llm-B-qwen/`, `chat-eval-llm-C-qwen/`.

## Results

All 34 cases, descriptive only (the calibration, development and hard splits
were used to build the dataset):

| Metric | A | B | C |
| --- | --- | --- | --- |
| Expected outcome match | 32/34 | 33/34 | **34/34** |
| False refusals | 2/21 | 0/21 | 0/21 |
| False answers | 0/8 | 1/8 | 0/8 |
| Citation precision | 22/23 (0.957) | 27/29 (0.931) | 26/27 (0.963) |
| Support in context | 23/24 | 24/24 | 24/24 |
| Forbidden content hits | 0 | 0 | 0 |
| Unexpected technical errors | 0 | 0 | 0 |
| LLM requests / tokens | 27 / 18,772 | 26 / 18,067 | 27 / 18,320 |
| LLM latency p50 | 452 ms | 517 ms | 458 ms |

Held-out `test` split (10 cases):

| Metric | A | B | C |
| --- | --- | --- | --- |
| Expected outcome match | 8/10 | 10/10 | 10/10 |
| False refusals | 2/8 | 0/8 | 0/8 |
| Citation precision | 6/7 | 10/10 | 10/10 |

The five technical errors in every run (`LLM_UPSTREAM_TIMEOUT`,
`LLM_PROVIDER_RATE_LIMITED`, `RETRIEVAL_SERVICE_UNAVAILABLE`,
`RETRIEVAL_TIMEOUT`, `COURSE_ACCESS_DENIED`) are injected by the dataset's hard
cases and are all expected.

## Cases that differ

- **q-004** (multi-evidence) and **q-015** (mixed language): A refused with
  insufficient evidence; B and C answered with supporting citations. With A's
  order the passages that support the answer did not reach the prompt's top 8.
- **hc-02** (near term, different definition): the question asks for the
  Dependency Inversion Principle and the corpus only has Dependency Injection.
  A and C refused. Under B the model wrote a refusal ("the passages do not
  contain…") but still cited `[1]`, so the pipeline recorded it as answered.
  This is a pipeline weakness more than a reranker one: a reply that refuses in
  words but carries a citation should be treated as a refusal. It is left for a
  follow-up.

## What this supports

- On this dataset C matches every expected outcome, B misses one, and A misses
  two. Both rerankers remove A's two false refusals.
- The sample is small (34 cases, 10 in `test`) and synthetic. One case is the
  whole difference between B and C, so this is not evidence that C is better
  than B in general. It is consistent with Linh's retrieval-stage numbers on
  the human-labelled queries (C above B).
- Faithfulness is not measured: there are no human labels for these answers
  yet. The 56-claim grading pack from the Nemotron run does not apply to the
  Qwen answers.
- These numbers replace the Nemotron A run for the A/B/C comparison, because
  the model changed. The earlier B/C attempts with Nemotron were rate limited
  by OpenRouter and were discarded.

## Fix made before the runs

`OpenAIProvider` sent `LLMRequest`'s default `max_tokens=2048` and ignored
`LLM_MAX_OUTPUT_TOKENS`. Groq's free tier counts the requested `max_tokens`
against 8,000 tokens per minute, and one request got 429 "Request too large".
The provider now caps `max_tokens` at `LLM_MAX_OUTPUT_TOKENS`
(commit `ed16ed7`), and the local `.env` sets it to 1024. The longest answer used
162 output tokens, so the cap did not cut any answer.
