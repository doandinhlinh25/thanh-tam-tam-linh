# Dataset specification — eval-dataset-v1

## Identity and scope

Dataset ID synthetic-se; version 0.1.0; schema eval-dataset-v1; corpus version synthetic-corpus-v1; execution mode synthetic. Frozen data lives in evaluation/datasets/synthetic-se-v0.1. Text is synthetic Software Engineering education content, not extracted from a real course or Document chunking pipeline.

Files: documents.jsonl, corpus.jsonl, queries.jsonl, qrels.jsonl, authorization_cases.jsonl, splits.json, plus manifest.json. JSONL is UTF-8 JSON objects per line; blank lines, unknown fields, nulls and invalid types are rejected. Manifest contains hashes keyed by fixed filenames, never arbitrary paths.

## Records and identity

Document records bind tenant/course/document/version/name to lifecycle_state, published, deleted, is_current_version, visibility and restricted actor allowlist. Evaluation lifecycle vocabulary ready/not_ready is fixture-only, not a production enum.

Corpus records carry corpus_id, source tuple (tenant_id, course_id, document_id, document_version, chunk_id), positive inclusive page range, text and content_sha256. Hash is SHA-256 over exact UTF-8 bytes of decoded text; no whitespace/Unicode normalization. Corpus identity is stable and does not use production evidence_id. Production evidence IDs bind request/index context (app/retrieval/evidence.py); qrels bind corpus_id to the canonical source tuple. Changes to document version, chunk boundaries, index or text require explicit versioning and judgment review.

Queries bind text/category/language to synthetic actor, tenant, course, action chat:ask, scope course_only, answerability, query group and split. Categories: definition_factual, semantic_paraphrase, comparison, multi_evidence, scenario_application, unanswerable, mixed_language.

Qrels use integer grade 0–3, source synthetic_author, status draft and rationale. Future binary metrics use grade >=2; nDCG uses exponential gain. Missing judgment is not grade zero. Overall judgments are partial. Both unanswerable queries have explicit judgments for every eligible corpus item. Answerable queries have known positive judgments but may have unjudged eligible items, so future Recall is over the known judged-relevant universe until annotation is complete.

Authorization is independent of semantic relevance. Each case partitions all corpus IDs into eligible/forbidden. Eligibility requires matching tenant/course, ready, published, not deleted, current document version, and course visibility or actor allowlist. Denied requests have no eligible corpus and are not a valid empty search. These scenarios are proposed synthetic fixtures, not production ACL evidence.

Every query has exactly one canonical context-matching case; adversarial cases cover cross-scope, revoked access and lifecycle exclusion. Splits assign every query once: calibration 4, development 6, test 10. Query groups cannot cross splits. The author inspected all data, so test is not blinded and is only a smoke split.

## Manifest/fingerprint

Manifest records actual counts, approved category distribution, scale [0,1,2,3], threshold 2, partial judgment completeness, human_review_status pending, hashes and dataset fingerprint. Hashes cover the exact bytes of the six data files including splits.json; manifest.json is excluded to avoid circular hashing.

Aggregate fingerprint is SHA-256 of UTF-8 canonical JSON for a lexically sorted list of {path, sha256}, serialized with sorted keys, compact separators and ensure_ascii=false. No timestamp or absolute path participates. Validation never updates hashes. Modified data fails validation until an explicit versioned update regenerates metadata.

## Future metric data requirements (not implemented)

Recall@K, MRR@K, nDCG@K, Precision@K, Hit Rate@K use corpus_id. Binary relevance is grade >=2; nDCG uses exponential gain; missing qrels differs from grade zero. Authorized relevant items define Recall's denominator; IDCG uses eligible judged corpus, not only retrieved candidates. Report answerable/unanswerable separately, retain technical failures separately from empty results, and treat security violations as a separate gate. No metric calculator/result exists in RET-EVAL-01.
