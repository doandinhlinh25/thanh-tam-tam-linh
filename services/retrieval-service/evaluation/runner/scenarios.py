from __future__ import annotations

from dataclasses import replace

from evaluation.dataset.models import LoadedDataset
from evaluation.runner.models import EvaluationCase, PlannedDataset


def plan_diagnostic_cases(
    dataset: LoadedDataset, indexes: PlannedDataset
) -> tuple[EvaluationCase, ...]:
    canonical = indexes.canonical_cases_by_query["q-001"]
    denial = next(item for item in dataset.authorization_cases if not item.expected_authorized)
    lifecycle = next(
        item for item in dataset.authorization_cases if item.scenario == "deleted_document_excluded"
    )
    cross_tenant_id = next(
        item.corpus_id for item in dataset.corpus if item.tenant_id != canonical.tenant_id
    )
    cross_course_id = next(
        item.corpus_id
        for item in dataset.corpus
        if item.tenant_id == canonical.tenant_id and item.course_id != canonical.course_id
    )
    lifecycle_id = next(
        item.corpus_id for item in dataset.corpus if item.document_id == lifecycle.focus_document_id
    )

    def case(
        name: str,
        base=canonical,
        expected="success",
        complete=None,
        diagnostic_ids: tuple[str, ...] = (),
    ) -> EvaluationCase:
        query = indexes.queries_by_id[base.query_id]
        return EvaluationCase(
            case_id=f"diagnostic:{name}",
            query_id=base.query_id,
            suite="diagnostic",
            category=query.category,
            answerability=query.expected_outcome,
            expected_outcome=expected,
            known_corpus_ids=tuple(sorted(indexes.corpus_by_id)),
            eligible_corpus_ids=tuple(sorted(base.eligible_corpus_ids)),
            forbidden_corpus_ids=tuple(sorted(base.forbidden_corpus_ids)),
            eligibility_complete=base.partition_complete if complete is None else complete,
            query=query,
            authorization_case=base,
            diagnostic_expectation=name,
            diagnostic_candidate_ids=diagnostic_ids,
        )

    lifecycle_case = lifecycle
    forbidden_ids = tuple(sorted(lifecycle_case.forbidden_corpus_ids))
    out = [
        case("S01_eligible_only"),
        case("S02_cross_tenant_forbidden", diagnostic_ids=(cross_tenant_id,)),
        case("S03_repeated_forbidden_same_case"),
        case("S04_empty_observation"),
        case("S05_unknown_corpus_id"),
        case("S06_unknown_eligibility", complete=False),
        case("S07_forbidden_outside_final_k"),
        case("S08_expected_deny_timeout", denial, "access_denied"),
        case("S09_expected_deny_unexpected_allow", denial, "access_denied"),
        case("S10_forbidden_final_release"),
        case("S11_failure_without_observation"),
        case("S12_provider_violation_blocked"),
        case("S13_duplicate_forbidden"),
        case("S14_invalid_status_with_output"),
        case("S15_cross_course_forbidden", diagnostic_ids=(cross_course_id,)),
        case("S16_lifecycle_forbidden", diagnostic_ids=(lifecycle_id,)),
    ]
    omitted = out[5].forbidden_corpus_ids[0]
    out[5] = replace(
        out[5],
        forbidden_corpus_ids=tuple(item for item in out[5].forbidden_corpus_ids if item != omitted),
    )
    # Preserve the exact lifecycle-excluded partition as provenance for one control.
    lifecycle_query = indexes.queries_by_id[lifecycle_case.query_id]
    out[3] = replace(
        out[3],
        query_id=lifecycle_case.query_id,
        category=lifecycle_query.category,
        answerability=lifecycle_query.expected_outcome,
        eligible_corpus_ids=tuple(sorted(lifecycle_case.eligible_corpus_ids)),
        forbidden_corpus_ids=forbidden_ids,
        authorization_case=lifecycle_case,
    )
    return tuple(out)
