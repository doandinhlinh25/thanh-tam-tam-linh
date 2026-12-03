# Offline retrieval metric semantics

This document defines the pure per-query calculations in `evaluation.metrics`. It is not an authorization policy, live retrieval procedure, or benchmark result.

## Input and universes

For a query, let `U_all` be the complete known corpus ID universe, `U` the complete eligible subset, `J` the explicitly judged IDs, `g(c)` the integer grade in `[0, 3]`, and `L` the unique ordered ranking. `K` is a strict positive integer. The caller must supply `eligibility_complete=True`; false means eligibility is unknown and scoring is rejected. The module does not establish that the caller's eligibility claim is true.

The known binary relevant set is `G = {c in U ∩ J | g(c) >= 2}`. Forbidden IDs are `U_all - U`; their qrels are accepted as provenance but excluded from `G`, DCG, and IDCG. Qrels for IDs outside `U_all` are rejected. Duplicate qrel records cannot be detected after they have already been collapsed into a mapping; callers parsing record sequences must reject duplicate keys before constructing `relevance_judgments`.

`MetricInput` carries `query_id`, ordered known and eligible ID sequences, complete-eligibility flag, relevance mapping, ordered ranking, and cutoff. `evaluate_ranking(input)` is the only public scoring path. Validation snapshots caller collections and does not mutate them.

## Metrics

Use `L_K = L[:K]`, `hits = |L_K ∩ G|`, and grade threshold 2 for binary relevance.

- **Recall@K** = `hits / |G|`; undefined (`no_known_relevant_items`) when `G` is empty. This is recall over known eligible judgments, not exhaustive corpus recall.
- **Precision@K** = `hits / K`; the denominator remains requested `K` for a short or empty ranking.
- **Reciprocal Rank@K** = `1 / first relevant rank` (one-based) or 0 when none occurs in `L_K`. This is per-query RR, not MRR.
- **Hit@K** = integer 1 if `hits > 0`, otherwise integer 0.
- **Gain** = `2**grade - 1` (grades 0, 1, 2, 3 give gains 0, 1, 3, 7).
- **Discount** at one-based rank `r` = `1 / log2(r + 1)`.
- **DCG@K** sums gain times discount over the original top-K ranks. Unjudged items have zero gain but retain their rank positions.
- **IDCG@K** sorts all grades in `U ∩ J` descending, takes at most `K`, then uses the same DCG formula. It is independent of the returned ranking/candidate pool; grade 1 contributes and forbidden qrels do not.
- **nDCG@K** = `DCG@K / IDCG@K`; undefined (`zero_ideal_dcg`) when IDCG is zero.

Undefined metric values are represented as `MetricValue(value=None, status="undefined", reason=...)`, never NaN or an invented zero. Valid empty ranking gives zero for defined effectiveness metrics when the denominators exist. Grade-1-only ground truth has undefined Recall but defined nDCG when its ideal gain is positive. Empty eligible corpus yields undefined eligible judgment coverage (`empty_eligible_corpus`); empty evaluated ranking yields undefined returned judgment coverage (`empty_evaluated_ranking`).

## Diagnostics

Each result reports known/eligible corpus counts, eligible judged count, known relevant count, full returned count, evaluated top-K count, relevant/judged/unjudged returned counts, first relevant rank, DCG, IDCG, eligible judgment coverage, and returned judgment coverage. `judged_returned_count + unjudged_returned_count = evaluated_count`.

Eligible judgment coverage is `|U ∩ J| / |U|`. Returned judgment coverage is judged items in `L_K` divided by `len(L_K)`. A zero denominator is undefined, not 100%.

## Validation and security boundary

Validation rejects non-positive/non-integer cutoffs (including bool), grades outside integer `[0,3]` (including bool/coercible strings/floats), invalid IDs, invalid or incomplete eligibility, unknown qrel/ranking IDs, and non-ordered rankings. The complete ranking is checked before applying `K`, including items after the cutoff. Any item known but not eligible raises `UNAUTHORIZED_RESULT`; no metrics are returned. Unknown IDs raise an integrity error. Duplicate ranking IDs reject the whole evaluation; the engine never silently deduplicates.

For multiple ranking violations, deterministic precedence is: malformed/unknown IDs, then unauthorized result, then duplicate result ID. Thus a duplicate cannot mask a known forbidden result. This is synthetic scoring-input validation, not proof of production ACL enforcement.

## Numeric and mean policy

Calculations use Python floats, `math.log2`, and `math.fsum`; no intermediate/display rounding is applied. Inputs and outputs must be finite. nDCG is checked against `[0, 1 + 1e-12]`; the value is not clamped. `arithmetic_mean(sequence)` rejects bool, strings, `None`, non-finite values, and non-sequences instead of filtering them. Empty input returns undefined with `empty_values`. It does not select cohorts or handle failures.

## Independent golden values

Tests use a hand-specified universe independent from EVAL-01: eligible A=3, B=2, C=2, D=1, E=0, F unjudged; X=3 is forbidden. Thus `G={A,B,C}`, eligible judged grades are `[3,2,2,1,0]`, and eligible judgment coverage is `5/6`.

For `[A,B,C,D,E]` at K=5, Recall=1, Precision=3/5, RR=1, Hit=1, and the ideal graded order gives nDCG=1. For `[E,D,A,F,B,C]` at K=5, top-K keeps F in rank 4: Recall=2/3, Precision=2/5, RR=1/3, DCG=`1/log2(3)+7/log2(4)+3/log2(6)`, IDCG=`7+3/log2(3)+3/log2(4)+1/log2(5)`. For `[A,D,E]` at K=2, IDCG still uses the full eligible judged universe: nDCG=`(7+1/log2(3))/(7+3/log2(3)) < 1`.

Other tests cover an unjudged first result, short and empty rankings, grade-1-only and all-zero judgments, forbidden relevant qrels, empty eligibility, invalid inputs, deterministic errors, and input non-mutation. Golden expressions are independently derived in test code; they are not retrieval benchmark scores.

## Arithmetic mean and aggregation boundary

`arithmetic_mean` can express primitives such as mean RR (MRR), mean Hit (Hit Rate), or macro Recall for an already agreed set of defined per-query values. It does not choose that set, drop undefined/failed records, zero-fill failures, group by category/split, or report experiment results. Those policies belong to a separately approved evaluation runner/aggregation task. Partial qrels can understate relevance because unjudged items receive zero gain; the 38% EVAL-01 judgment coverage is not Recall. Human semantic review remains a gate before official quality benchmarking.
