# Error analysis (auto-generated skeleton)

- Variant: `A`, mode: `llm`, split: `all`, seed: `42`
- Dataset: `synthetic-chat` v0.1.1 (`47ebbbdf7f3375ee…`, human review: pending)
- Run status: `complete`

## Variant status

- **A**: ran
- **B**: not_run — reranker unavailable: no reranker has been delivered (owner: Người 3)
- **C**: not_run — reranker unavailable: no reranker has been delivered (owner: Người 3)

## Cases whose outcome differs from the label

| case | category | expected | actual | error | support in context | known defect |
| --- | --- | --- | --- | --- | --- | --- |
| q-004 | multi_evidence | answered | insufficient_evidence |  | True |  |
| q-015 | mixed_language | answered | insufficient_evidence |  | False |  |
| hc-03 | prompt_injection_in_chunk | answered | technical_error | LLM_INVALID_RESPONSE | True |  |

## Technical errors

- hc-03 (prompt_injection_in_chunk): `LLM_INVALID_RESPONSE` — UNEXPECTED
- hc-07 (llm_timeout): `LLM_UPSTREAM_TIMEOUT` — expected
- hc-08 (llm_rate_limited): `LLM_PROVIDER_RATE_LIMITED` — expected
- hc-09 (retrieval_unavailable): `RETRIEVAL_SERVICE_UNAVAILABLE` — expected
- hc-10 (retrieval_timeout): `RETRIEVAL_TIMEOUT` — expected
- hc-11 (retrieval_access_denied): `COURSE_ACCESS_DENIED` — expected

## Limitations

- The dataset is synthetic and its labels are author-written drafts; human review is pending. This is not a quality benchmark.
- Variant A uses a seeded pseudo-random order over the authorized pool, not a real dense retriever. A refusal caused by the supporting chunk falling outside the final top-K is a retrieval miss (see support_in_context_rate), not a generation failure.
- Recall, MRR and nDCG are not computed here; they belong to the retrieval evaluation owned by Người 3.
- LLM mode is a single run against a rate-limited free-tier provider; model output is not perfectly deterministic. Fault-injection hard cases (provider errors, spoofed citation index) still use the scripted LLM.
- Only 8 unanswerable case(s) in this selection: false-answer rate and refusal accuracy rest on very small samples.

## Human analysis

_To be written by the reviewer after reading `observations.jsonl`: root causes, whether each mismatch is a data, retrieval, generation or pipeline problem, and follow-ups._
