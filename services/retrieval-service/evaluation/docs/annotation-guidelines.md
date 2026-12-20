# Synthetic relevance annotation guidelines

## Vietnamese review

Run `python -X utf8 -m evaluation.review_sheet` from the Retrieval service. Save its
JSONL output as UTF-8 outside the frozen dataset. Each row pairs a pending question
with one eligible passage from its parent's canonical authorization case.
Reviewers work independently without access to parent grades or retrieval scores.

For each row, record a grade from 0 to 3, a Vietnamese rationale citing the page
and a boolean hard_negative. Mark a hard negative only when it shares the topic
but fails to answer the question. Check every eligible passage before declaring
a question unanswerable. Flag ambiguous translations and missing context for
adjudication. Record reviewer, date and dataset revision with each completed sheet.
Keep unresolved grades outside the benchmark. Publish only an approved new dataset
version after checking document and course overlap across splits.

All current judgments are synthetic-author draft data. No human review or benchmark acceptance has occurred.

## Relevance grades

- 3 — Highly relevant: directly provides central evidence needed to answer.
- 2 — Relevant: materially supports an answer, possibly only in part.
- 1 — Marginal: related topic but not useful evidence for the answer.
- 0 — Not relevant: does not support the answer.

Future binary metrics use grade >=2. nDCG retains all grades with exponential gain. Missing judgment is never silently treated as grade zero.

## Judgment practice

Judge semantic relevance independently from actor authorization. A chunk in another tenant can be semantically relevant and still forbidden; it must not enter the authorized denominator or be returned. Hard negatives share a topic but answer another question. Multi-evidence queries identify each chunk that contributes necessary evidence. Unanswerable queries have no grade >=2 item in their eligible corpus; current draft data explicitly judges every eligible pair for both unanswerable queries.

Other qrels are partial: selected positive, marginal and hard-negative examples are recorded, not an exhaustive query/corpus matrix. Future Recall is limited to known judged relevant items until review completes. Grades are not inferred from retrieval output or keyword heuristics.

## Human review checklist

Review query clarity/category/language/outcome; every grade and rationale; grade 3 versus 2; grade 1 versus 0; hard-negative meaning; multi-evidence completeness; eligible evidence for unanswerable queries; separation of relevance and authorization; lifecycle/provenance; split/group leakage; and tenant/course cases. Record disagreements and adjudicate with rationale; do not average away unresolved differences. Change status only through a reviewed, versioned data update. Human review remains pending.
