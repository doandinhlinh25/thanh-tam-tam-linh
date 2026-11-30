# RET-EVAL-03 Synthetic Runner

## Purpose and boundary

This package is an offline evaluation harness. It composes the existing EVAL-01
dataset loader/validator with the EVAL-02 metrics engine. The only implemented
candidate source is synthetic; it performs no HTTP, database, embedding, vector,
LLM, reranker, or production authorization operation. Synthetic metrics are
mechanics checks and are not a Dense Retrieval benchmark or an ACL acceptance
result.

Frozen dataset files and the existing Dataset and Metrics packages remain the
source of truth. The runner uses stable `corpus_id` values and canonical
authorization cases. Quality cases use exactly one complete canonical
eligibility partition per selected query. Authorization cases are a separate
suite and are never added to quality macro averages. Authorization split
selection remains independent of the quality query split, so selecting a
quality split does not silently discard the frozen authorization cases.

## Public entry points

- `evaluation.runner.config.RunConfig`: immutable, strict configuration.
- `evaluation.runner.executor.run_evaluation(dataset_dir, config, ...)`:
  validates the frozen dataset, plans cases, runs the selected offline source,
  evaluates valid quality observations, and returns an in-memory `RunResult`.
- `evaluation.runner.reporting.publish_run_artifacts(...)`: validates that the
  explicit absolute output path is external and unused, writes to an owned
  staging directory, reconciles artifacts, writes the complete manifest last,
  and publishes by same-filesystem rename.
- `python -m evaluation.cli run ...`: standard-library CLI around the same API.

RunConfig defaults are schema `eval-run-config-v1`, synthetic mode,
`seeded_eligible`, seed 42, split `all`, candidate K 20, final K 8, suite
`combined`, and `dense_a_prefix`. K values are strict integers and satisfy
`1 <= final_k <= candidate_k <= 100`. The 100 cap is a provisional guardrail,
not a benchmarked operating limit. Supported split labels come from EVAL-01:
`calibration`, `development`, `test`, and `all`. `all` is not a held-out model
benchmark.

Suites are `quality`, `authorization`, `combined`, and `diagnostic`. The
`scripted_edge_cases` profile is only allowed with `diagnostic`. The
`oracle_diagnostic` and `poor_ranking_diagnostic` profiles are qrels-driven
diagnostics and must be run separately from clean seeded evaluation. No
replay/live source placeholder is implemented.

## Candidate source and ordering

The `CandidateSource` protocol is synchronous and receives one immutable
evaluation case and RunConfig. `SyntheticCandidateSource` implements:

- `seeded_eligible`: uses only the complete eligible ID set. Qrels are not
  consulted for ordering. The pool may be short or empty; it is never padded.
- `oracle_diagnostic`: sorts judged candidates by descending grade, then stable
  SHA-256 tie-break, with unjudged candidates after judged candidates.
- `poor_ranking_diagnostic`: places unjudged candidates first, then known grades
  in ascending order with the same deterministic tie-break.

The ordering key is SHA-256 over UTF-8 canonical JSON with sorted keys, compact
separators, `ensure_ascii=False`, and `allow_nan=False`. The JSON object fields
are `generator_version`, `seed`, `case_id`, and `corpus_id`; generator version
is `synthetic-order-v1`. Candidates sort by `(digest, corpus_id)`. The key does
not include K, output position, run ID, wall clock, or Python `hash()` state.
For seed 42, case `case-α`, and corpus ID `chunk-7`, the canonical bytes are:

```text
{"case_id":"case-α","corpus_id":"chunk-7","generator_version":"synthetic-order-v1","seed":42}
```

The independent golden digest is
`a62850ff364e3c6238298d2ee852a68378ce69675c2c2d0cfe5522f945ed6b03`.

## Validation and outcomes

Each case keeps outcome, expected-outcome match, raw provider/final
observations, trusted validated IDs, quality availability, penalty eligibility,
and security diagnostics as separate dimensions. Outcomes are `SUCCESS`,
`ACCESS_DENIED`, `TECHNICAL_FAILURE`, and `INVALID_RESULT`. A successful empty
pool is an observed empty result. An unavailable observation after a technical
failure is represented as unavailable, not as an empty result. Denied and
failed cases do not release trusted final IDs.

The entire provider candidate pool is inspected before final K. Unknown IDs,
known forbidden IDs, unknown eligibility, duplicates, and overflow invalidate
the whole pool. Unknown identity and unknown eligibility remain distinct from
known forbidden membership. A malformed or forbidden candidate after the
final cutoff still invalidates the observation. A valid final output must be a
subset of the validated pool and, for normal execution, its prefix of length
at most final K.

Quality metrics are delegated to `evaluation.metrics.evaluate_ranking` with the
full known corpus, complete eligible corpus, query judgments, full candidate
ranking, and stage cutoff. Candidate metrics use candidate K; final metrics
use final K. The runner does not implement a second relevance formula.

## Aggregation semantics

Success-only answerable quality summaries include only successful results with
that metric defined and call the existing `arithmetic_mean` helper. Each metric
has its own defined/undefined counts and undefined reasons.

Failure-penalized results are a separate conservative aggregate. For each
answerable quality case, metric definability is established by passing an empty
ranking through the existing Metrics Engine with the same eligibility,
judgments, and cutoff. Only metrics the engine defines enter that metric's
penalty population. A successful defined value contributes its actual value;
a technical failure, invalid result, or unexpected denial contributes zero
only to the separately labeled aggregate. Expected authorization denials are
not quality cases. The denominator is successful-defined cases plus
metric-definable failed cases. Undefined ground-truth metrics are excluded,
never forced to zero. Failure rates and reliability counts are reported
separately.

Unanswerable diagnostics report outcomes and returned counts separately; they
do not claim refusal accuracy. Partial qrels remain partial. Missing judgment
is not changed to grade zero. Recall remains recall over known eligible
relevant judgments, and human ground-truth review remains pending.

## Security accounting

Provider and final observations are classified independently. Occurrence-level
categories are mutually exclusive: known eligible, known forbidden, unknown
corpus ID, or unknown eligibility. Duplicate occurrence counts are an
additional integrity diagnostic.

- UCR is known-forbidden occurrences divided by observed candidate occurrences;
  it is undefined when no observed occurrences exist. Unavailable observations
  are not treated as observed empty lists.
- SVQR is cases with a confirmed stage violation divided by executed security
  cases. An unavailable stage observation remains in the execution denominator
  and is reported in observation-coverage counts. A known forbidden occurrence
  confirms a case-level stage violation.
- Authorization outcome matches, unexpected allow/deny, technical failures,
  and invalid results are separate counts.

The scripted controls use frozen synthetic IDs for cross-tenant, cross-course,
and deleted-document examples, plus cutoff, identity, duplicate, denial,
timeout, empty-result, and invalid-output scenarios. They validate the
evaluator's detection and accounting only. They are not production ACL tests.

## Fingerprints and artifacts

The source fingerprint is SHA-256 over a sorted path/hash manifest for actual
Dataset, Metrics, runner, CLI, package-init, pyproject, and lockfile bytes. It
includes untracked source files, excludes absolute paths, timestamps, bytecode,
virtual environments, and generated runs. The experiment fingerprint covers
dataset ID/version/schema/fingerprint, canonical validated configuration,
generator and metric-semantics identifiers, selected case IDs, and source
fingerprint. Run ID, timestamps, output path, and elapsed time are excluded.
Git HEAD is recorded independently.

Every completed run contains exactly:

1. `manifest.json`
2. `query_results.jsonl`
3. `summary.json`
4. `metrics_by_category.csv`
5. `failures.jsonl`
6. `report.md`

JSON serialization rejects NaN/Infinity and preserves undefined metrics as
`null` plus the Metrics Engine reason. CSV undefined values are blank. The
manifest hashes the other five artifacts; it is written only after content and
count reconciliation. Existing output paths are rejected. Staging artifacts
are owned by the invocation and are removed only on a failed publication.

Example (use a fresh absolute directory outside the checkout):

```powershell
python -m evaluation.cli run `
  --dataset evaluation/datasets/synthetic-se-v0.1 `
  --mode synthetic --profile seeded_eligible --seed 42 `
  --split all --candidate-k 20 --final-k 8 --suite quality `
  --output-dir "C:\Temp\ret-eval-run-a"
```

CLI exit codes: 0 means artifacts published, 1 means framework/publication
failure, and 2 means invalid request or dataset. Exit 0 does not assert actual
retrieval quality or production security. Offline runner elapsed time is not
retrieval latency. No LLM, vector service, or authorization provider is called.
