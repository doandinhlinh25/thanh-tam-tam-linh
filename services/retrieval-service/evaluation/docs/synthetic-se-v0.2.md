# synthetic-se v0.2.0

v0.2 adds the nine Vietnamese L08 review queries to v0.1 with human judgments. v0.1 stays frozen and remains the runner default.

## Content

- Documents and corpus are byte-identical to v0.1.
- `queries.jsonl`, `qrels.jsonl` and `authorization_cases.jsonl` start with the exact v0.1 bytes. New records are appended after them.
- Nine queries `vi-001`, `vi-003`, `vi-009`, `vi-010`, `vi-012`, `vi-013`, `vi-015`, `vi-018`, `vi-020` copy their parent's tenant, course, actor, group and split. Each has its own canonical authorization case with the parent's eligible partition.
- 90 qrels have `judgment_source: human_adjudicated`, `review_status: adjudicated`, a hard-negative flag, reviewer Thanh Tâm and review date 2026-12-21. Every eligible pair of each Vietnamese query is judged.
- Parent queries keep their synthetic draft qrels. A query never mixes the two sources.

## Adjudication

The draft and human grades crossed the binary threshold (>=2) for four pairs. Decisions:

| Query | Chunk | Draft | Human | Final |
|---|---|---|---|---|
| vi-009 | c-a2-process-01 | 1 | 2 | 1 |
| vi-009 | c-a2-req-04 | 2 | 0 | 0 |
| vi-012 | c-b1-test-03 | 2 | 1 | 1 |
| vi-013 | c-b1-test-05 | 2 | 0 | 0 |

With c-b1-test-05 at 0, vi-013 has a single relevant chunk (c-b1-test-04), so `vi-013` is categorized `scenario_application`. The English parent `q-013` keeps `multi_evidence` because its own draft qrels still list two relevant chunks.

## Limits

- One human reviewer. A second independent review of the test split is still recommended before treating these labels as a benchmark.
- The corpus is synthetic English text. Scores measure the synthetic ranking only until a live index runs.

## Run

    python -m evaluation.dataset.validator --dataset evaluation/datasets/synthetic-se-v0.2
    python -m evaluation.cli run --dataset evaluation/datasets/synthetic-se-v0.2 --split test --output-dir <absolute-path> --expected-dataset-fingerprint 64de87496d43dafe847e9d5038ca43a222e3ca71cbd41ddaee6cf8a0b323de5a
