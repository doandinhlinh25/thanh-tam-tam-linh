# Synthetic relevance annotation guidelines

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
