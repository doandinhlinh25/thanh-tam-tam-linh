# Error analysis (auto-generated skeleton)

- Variant: `A`, mode: `llm`, split: `all`, seed: `42`
- Dataset: `synthetic-chat` v0.1.0 (`cc3ba7849587dc74…`, human review: pending)
- Run status: `complete`

## Variant status

- **A**: ran
- **B**: not_run — reranker unavailable: no reranker has been delivered (owner: Người 3)
- **C**: not_run — reranker unavailable: no reranker has been delivered (owner: Người 3)

## Cases whose outcome differs from the label

| case | category | expected | actual | error | support in context | known defect |
| --- | --- | --- | --- | --- | --- | --- |
| q-004 | multi_evidence | answered | technical_error | LLM_INVALID_RESPONSE | True |  |
| q-010 | unanswerable | insufficient_evidence | technical_error | LLM_INVALID_RESPONSE |  |  |
| q-015 | mixed_language | answered | technical_error | LLM_INVALID_RESPONSE | False |  |
| q-017 | semantic_paraphrase | answered | technical_error | LLM_INVALID_RESPONSE | True |  |
| q-020 | unanswerable | insufficient_evidence | technical_error | LLM_INVALID_RESPONSE |  |  |
| hc-01 | out_of_course | insufficient_evidence | technical_error | LLM_INVALID_RESPONSE |  |  |
| hc-02 | near_term_different_definition | insufficient_evidence | technical_error | LLM_INVALID_RESPONSE |  |  |
| hc-05 | partial_multi_aspect | answered | technical_error | LLM_INVALID_RESPONSE | True |  |
| hc-14 | refusal_without_citation_token | insufficient_evidence | technical_error | LLM_INVALID_RESPONSE |  | refusal-without-citation-token |

## Technical errors

- q-004 (multi_evidence): `LLM_INVALID_RESPONSE` — UNEXPECTED
- q-010 (unanswerable): `LLM_INVALID_RESPONSE` — UNEXPECTED
- q-015 (mixed_language): `LLM_INVALID_RESPONSE` — UNEXPECTED
- q-017 (semantic_paraphrase): `LLM_INVALID_RESPONSE` — UNEXPECTED
- q-020 (unanswerable): `LLM_INVALID_RESPONSE` — UNEXPECTED
- hc-01 (out_of_course): `LLM_INVALID_RESPONSE` — UNEXPECTED
- hc-02 (near_term_different_definition): `LLM_INVALID_RESPONSE` — UNEXPECTED
- hc-05 (partial_multi_aspect): `LLM_INVALID_RESPONSE` — UNEXPECTED
- hc-06 (spoofed_citation_id): `LLM_INVALID_RESPONSE` — expected
- hc-07 (llm_timeout): `LLM_UPSTREAM_TIMEOUT` — expected
- hc-08 (llm_rate_limited): `LLM_PROVIDER_RATE_LIMITED` — expected
- hc-09 (retrieval_unavailable): `RETRIEVAL_SERVICE_UNAVAILABLE` — expected
- hc-10 (retrieval_timeout): `RETRIEVAL_TIMEOUT` — expected
- hc-11 (retrieval_access_denied): `COURSE_ACCESS_DENIED` — expected
- hc-14 (refusal_without_citation_token): `LLM_INVALID_RESPONSE` — UNEXPECTED

## Limitations

- The dataset is synthetic and its labels are author-written drafts; human review is pending. This is not a quality benchmark.
- Variant A uses a seeded pseudo-random order over the authorized pool, not a real dense retriever. A refusal caused by the supporting chunk falling outside the final top-K is a retrieval miss (see support_in_context_rate), not a generation failure.
- Recall, MRR and nDCG are not computed here; they belong to the retrieval evaluation owned by Người 3.
- LLM mode is a single run against a rate-limited free-tier provider; model output is not perfectly deterministic. Fault-injection hard cases (provider errors, spoofed citation index) still use the scripted LLM.
- Only 7 unanswerable case(s) in this selection: false-answer rate and refusal accuracy rest on very small samples.

## Human analysis

_To be written by the reviewer after reading `observations.jsonl`: root causes, whether each mismatch is a data, retrieval, generation or pipeline problem, and follow-ups._
