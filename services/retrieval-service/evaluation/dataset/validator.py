from __future__ import annotations

import argparse
import hashlib
import json
from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path

from evaluation.dataset.loader import load_dataset
from evaluation.dataset.models import DATA_FILE_NAMES, QUERY_DISTRIBUTION, LoadedDataset


class DatasetValidationError(ValueError):
    """Structural validation errors in stable, sanitized form."""

    def __init__(self, issues: list[str]):
        self.issues = tuple(issues)
        super().__init__("\n".join(issues))


@dataclass(frozen=True, slots=True)
class ValidationSummary:
    dataset_id: str
    dataset_version: str
    schema_version: str
    document_count: int
    corpus_count: int
    query_count: int
    qrel_count: int
    authorization_case_count: int
    split_counts: dict[str, int]
    judgment_completeness: str
    human_review_status: str
    dataset_fingerprint: str
    canonical_eligible_pairs: int
    canonical_judged_pair_coverage: float


def _fingerprint(hashes: dict[str, str]) -> str:
    entries = [{"path": name, "sha256": hashes[name]} for name in sorted(hashes)]
    canonical = json.dumps(entries, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def validate_dataset(dataset: LoadedDataset) -> ValidationSummary:
    issues: list[str] = []
    manifest = dataset.manifest
    root = dataset.root

    if manifest.schema_version != "eval-dataset-v1":
        issues.append("manifest.schema_version: unsupported")
    actual_hashes: dict[str, str] = {}
    for filename in sorted(DATA_FILE_NAMES):
        path = root / filename
        if not path.is_file() or path.is_symlink():
            issues.append(f"{filename}: required regular file is missing")
            continue
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        actual_hashes[filename] = digest
        if manifest.files.get(filename) != digest:
            issues.append(f"{filename}: manifest file hash mismatch")
    if len(actual_hashes) == len(DATA_FILE_NAMES):
        if manifest.dataset_fingerprint != _fingerprint(actual_hashes):
            issues.append("manifest.dataset_fingerprint: mismatch")

    actual_counts = {
        "documents": len(dataset.documents),
        "corpus": len(dataset.corpus),
        "queries": len(dataset.queries),
        "qrels": len(dataset.qrels),
        "authorization_cases": len(dataset.authorization_cases),
    }
    if manifest.counts != actual_counts:
        issues.append("manifest.counts: actual record counts do not match")

    documents_by_key = {}
    versions_by_document: dict[tuple[str, str, str], list[bool]] = defaultdict(list)
    for document in dataset.documents:
        key = (
            document.tenant_id,
            document.course_id,
            document.document_id,
            document.document_version,
        )
        if key in documents_by_key:
            issues.append(f"documents: duplicate identity {key}")
        documents_by_key[key] = document
        versions_by_document[key[:3]].append(document.is_current_version)
    if any(sum(flags) != 1 for flags in versions_by_document.values()):
        issues.append("documents: each document must have exactly one current version")

    corpus_by_id = {}
    identities = set()
    for item in dataset.corpus:
        if item.corpus_id in corpus_by_id:
            issues.append(f"corpus: duplicate corpus_id {item.corpus_id}")
        corpus_by_id[item.corpus_id] = item
        if item.source_identity in identities:
            issues.append(f"corpus: duplicate source identity {item.source_identity}")
        identities.add(item.source_identity)
        key = (item.tenant_id, item.course_id, item.document_id, item.document_version)
        document = documents_by_key.get(key)
        if document is None:
            issues.append(f"corpus {item.corpus_id}: unknown document/version reference")

    queries_by_id = {}
    for query in dataset.queries:
        if query.query_id in queries_by_id:
            issues.append(f"queries: duplicate query_id {query.query_id}")
        queries_by_id[query.query_id] = query
        expected = "unanswerable" if query.category == "unanswerable" else "answerable"
        if query.expected_outcome != expected:
            issues.append(f"query {query.query_id}: category/outcome mismatch")
    distribution = Counter(query.category for query in dataset.queries)
    distribution = {category: distribution.get(category, 0) for category in QUERY_DISTRIBUTION}
    synthetic_only = manifest.judgment_source == "synthetic_author"
    if synthetic_only:
        if len(dataset.queries) != 20 or distribution != QUERY_DISTRIBUTION:
            issues.append(
                "queries: expected exactly 20 records with approved category distribution"
            )
        if manifest.query_distribution != QUERY_DISTRIBUTION:
            issues.append("manifest.query_distribution: mismatch")
    elif manifest.query_distribution != distribution:
        issues.append("manifest.query_distribution: does not match actual query categories")

    qrels_by_pair = {}
    for qrel in dataset.qrels:
        pair = (qrel.query_id, qrel.corpus_id)
        if pair in qrels_by_pair:
            issues.append(f"qrels: duplicate query/corpus pair {pair}")
        qrels_by_pair[pair] = qrel
        if qrel.query_id not in queries_by_id:
            issues.append(f"qrels {pair}: unknown query")
        if qrel.corpus_id not in corpus_by_id:
            issues.append(f"qrels {pair}: unknown corpus")
        if synthetic_only and qrel.judgment_source != "synthetic_author":
            issues.append(f"qrels {pair}: current judgments must remain synthetic draft")
    sources_by_query: dict[str, set[str]] = defaultdict(set)
    for qrel in dataset.qrels:
        sources_by_query[qrel.query_id].add(qrel.judgment_source)
    if any(len(sources) > 1 for sources in sources_by_query.values()):
        issues.append("qrels: a query must not mix synthetic and human judgments")
    human_queries = {
        query_id for query_id, sources in sources_by_query.items() if "human_adjudicated" in sources
    }
    if not synthetic_only and not human_queries:
        issues.append("qrels: a mixed dataset requires adjudicated human judgments")

    all_ids = set(corpus_by_id)
    document_for_chunk = {
        corpus_id: documents_by_key.get(
            (item.tenant_id, item.course_id, item.document_id, item.document_version)
        )
        for corpus_id, item in corpus_by_id.items()
    }
    cases_by_query: dict[str, list] = defaultdict(list)
    seen_case_ids = set()
    denied_scenarios = {
        "cross_tenant_access_denied",
        "cross_course_access_denied",
        "revoked_membership_denied",
        "revoked_course_access_denied",
    }
    required_scenarios = {
        "valid_course_access",
        "cross_tenant_access_denied",
        "cross_course_access_denied",
        "restricted_document_excluded",
        "deleted_document_excluded",
        "unpublished_document_excluded",
        "not_ready_document_excluded",
        "stale_document_version_excluded",
        "revoked_membership_denied",
        "revoked_course_access_denied",
    }
    found_scenarios = set()
    for case in dataset.authorization_cases:
        if case.case_id in seen_case_ids:
            issues.append(f"authorization_cases: duplicate case_id {case.case_id}")
        seen_case_ids.add(case.case_id)
        found_scenarios.add(case.scenario)
        if case.query_id not in queries_by_id:
            issues.append(f"authorization case {case.case_id}: unknown query")
            continue
        cases_by_query[case.query_id].append(case)
        eligible = case.eligible_corpus_ids
        forbidden = case.forbidden_corpus_ids
        if len(eligible) != len(set(eligible)) or len(forbidden) != len(set(forbidden)):
            issues.append(f"authorization case {case.case_id}: duplicate corpus ID in partition")
        if set(eligible) & set(forbidden):
            issues.append(f"authorization case {case.case_id}: eligible/forbidden overlap")
        if any(item not in corpus_by_id for item in eligible + forbidden):
            issues.append(f"authorization case {case.case_id}: unknown corpus reference")
        if case.partition_complete and set(eligible) | set(forbidden) != all_ids:
            issues.append(f"authorization case {case.case_id}: incomplete corpus partition")
        if not case.expected_authorized:
            if eligible:
                issues.append(f"authorization case {case.case_id}: denied case has eligible corpus")
            if case.scenario not in denied_scenarios:
                issues.append(f"authorization case {case.case_id}: denied scenario mismatch")
            if case.scenario == "revoked_membership_denied" and case.membership_status != "revoked":
                issues.append(f"authorization case {case.case_id}: membership revocation missing")
            if case.scenario == "revoked_course_access_denied" and case.course_access != "revoked":
                issues.append(f"authorization case {case.case_id}: course revocation missing")
        else:
            expected_eligible = set()
            for corpus_id, item in corpus_by_id.items():
                document = document_for_chunk[corpus_id]
                if document is None:
                    continue
                actor_allowed = (
                    document.visibility == "course" or case.actor_id in document.allowed_actor_ids
                )
                document_ready = (
                    document.lifecycle_state == "ready"
                    and document.published
                    and not document.deleted
                    and document.is_current_version
                )
                if (
                    item.tenant_id == case.tenant_id
                    and item.course_id == case.course_id
                    and actor_allowed
                    and document_ready
                ):
                    expected_eligible.add(corpus_id)
            if set(eligible) != expected_eligible:
                issues.append(f"authorization case {case.case_id}: eligible set violates policy")
        if case.focus_document_id:
            focused_ids = {
                item.corpus_id
                for item in dataset.corpus
                if item.document_id == case.focus_document_id
                and (
                    case.focus_document_version is None
                    or item.document_version == case.focus_document_version
                )
            }
            if not focused_ids or not focused_ids.issubset(set(forbidden)):
                issues.append(
                    f"authorization case {case.case_id}: focus document must be forbidden"
                )
        if case.scenario.endswith("_excluded") and not case.focus_document_id:
            issues.append(
                f"authorization case {case.case_id}: exclusion scenario needs focus_document_id"
            )

    if not required_scenarios.issubset(found_scenarios):
        issues.append("authorization_cases: required canonical/adversarial scenarios are missing")

    canonical_by_query = {}
    for query_id, query in queries_by_id.items():
        cases = cases_by_query.get(query_id, [])
        canonical = [case for case in cases if case.case_role == "canonical"]
        if len(canonical) != 1:
            issues.append(f"query {query_id}: exactly one canonical authorization case required")
            continue
        case = canonical[0]
        canonical_by_query[query_id] = case
        context = (case.actor_id, case.tenant_id, case.course_id, case.action, case.scope)
        expected_context = (
            query.actor_id,
            query.tenant_id,
            query.course_id,
            query.action,
            query.scope,
        )
        if context != expected_context:
            issues.append(f"canonical case {case.case_id}: context does not match query")
        if (
            not case.expected_authorized
            or case.membership_status != "active"
            or case.course_access != "granted"
        ):
            issues.append(f"canonical case {case.case_id}: must be current and authorized")
        eligible = set(case.eligible_corpus_ids)
        relevant = {
            corpus_id
            for (qid, corpus_id), qrel in qrels_by_pair.items()
            if qid == query_id and qrel.relevance >= manifest.binary_relevance_threshold
        }
        if query.expected_outcome == "answerable" and not (eligible & relevant):
            issues.append(f"query {query_id}: answerable case lacks eligible relevant evidence")
        if query_id in human_queries and any(
            (query_id, corpus_id) not in qrels_by_pair for corpus_id in eligible
        ):
            issues.append(f"query {query_id}: human review must judge every eligible pair")
        if query.expected_outcome == "unanswerable":
            if eligible & relevant:
                issues.append(f"query {query_id}: unanswerable case has eligible relevant evidence")
            if any((query_id, corpus_id) not in qrels_by_pair for corpus_id in eligible):
                issues.append(
                    f"query {query_id}: unanswerable case lacks exhaustive eligible qrels"
                )

    if manifest.judgment_completeness == "complete":
        expected_pairs = {(qid, cid) for qid in queries_by_id for cid in corpus_by_id}
        if set(qrels_by_pair) != expected_pairs:
            issues.append("qrels: complete declaration requires every query/corpus pair")

    split_counts = {}
    split_assignments = {}
    for split_name in ("calibration", "development", "test"):
        ids = getattr(dataset.splits, split_name)
        split_counts[split_name] = len(ids)
        if len(ids) != len(set(ids)):
            issues.append(f"splits.{split_name}: duplicate query ID")
        for query_id in ids:
            if query_id in split_assignments:
                issues.append(f"splits: query {query_id} assigned more than once")
            split_assignments[query_id] = split_name
            query = queries_by_id.get(query_id)
            if query is None:
                issues.append(f"splits.{split_name}: unknown query {query_id}")
            elif query.split != split_name:
                issues.append(f"splits.{split_name}: record split differs for {query_id}")
    if set(split_assignments) != set(queries_by_id):
        issues.append("splits: every query must be assigned exactly once")
    if synthetic_only and split_counts != {"calibration": 4, "development": 6, "test": 10}:
        issues.append("splits: expected calibration=4, development=6, test=10")
    if not all(split_counts.values()):
        issues.append("splits: every split must contain at least one query")
    groups: dict[str, set[str]] = defaultdict(set)
    for query in dataset.queries:
        groups[query.query_group_id].add(query.split)
    if any(len(value) > 1 for value in groups.values()):
        issues.append("splits: query group leakage across splits")

    if issues:
        raise DatasetValidationError(issues)

    eligible_pairs = sum(len(case.eligible_corpus_ids) for case in canonical_by_query.values())
    judged_pairs = sum(
        (qid, cid) in qrels_by_pair
        for qid, case in canonical_by_query.items()
        for cid in case.eligible_corpus_ids
    )
    coverage = judged_pairs / eligible_pairs if eligible_pairs else 1.0
    return ValidationSummary(
        dataset_id=manifest.dataset_id,
        dataset_version=manifest.dataset_version,
        schema_version=manifest.schema_version,
        document_count=actual_counts["documents"],
        corpus_count=actual_counts["corpus"],
        query_count=actual_counts["queries"],
        qrel_count=actual_counts["qrels"],
        authorization_case_count=actual_counts["authorization_cases"],
        split_counts=split_counts,
        judgment_completeness=manifest.judgment_completeness,
        human_review_status=manifest.human_review_status,
        dataset_fingerprint=manifest.dataset_fingerprint,
        canonical_eligible_pairs=eligible_pairs,
        canonical_judged_pair_coverage=coverage,
    )


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Validate an offline Retrieval evaluation dataset."
    )
    parser.add_argument("--dataset", required=True, type=Path)
    args = parser.parse_args()
    summary = validate_dataset(load_dataset(args.dataset))
    print(f"Dataset ID: {summary.dataset_id}")
    print(f"Dataset version: {summary.dataset_version}")
    print(f"Schema version: {summary.schema_version}")
    print(f"Documents: {summary.document_count}")
    print(f"Corpus chunks: {summary.corpus_count}")
    print(f"Queries: {summary.query_count}")
    print(f"Qrels: {summary.qrel_count} ({summary.judgment_completeness})")
    print(f"Authorization cases: {summary.authorization_case_count}")
    print(f"Split counts: {summary.split_counts}")
    print(f"Canonical eligible judgment coverage: {summary.canonical_judged_pair_coverage:.1%}")
    print(f"Human review: {summary.human_review_status}")
    print(f"Dataset fingerprint: {summary.dataset_fingerprint}")
    print("Structural validation: PASS")


if __name__ == "__main__":
    main()
