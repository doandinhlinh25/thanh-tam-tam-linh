"""Metric golden vectors (hand computed) and undefined-value handling."""

import pytest

from app.evaluation.metrics.citation_accuracy import citation_precision
from app.evaluation.metrics.faithfulness import (
    faithfulness_from_labels,
    load_labels_csv,
)
from app.evaluation.metrics.latency import latency_summary, percentile
from app.evaluation.metrics.refusal_accuracy import refusal_metrics
from app.evaluation.metrics.summary import summarize
from app.evaluation.observation import Observation


def obs(
    case_id,
    expected,
    actual,
    *,
    split="test",
    cites=(),
    error=None,
    expected_error=None,
    support=None,
    total_ms=1.0,
    llm=False,
    forbidden=False,
):
    return Observation(
        case_id=case_id,
        kind="query",
        split=split,
        category="c",
        variant="A",
        expected_outcome=expected,
        actual_outcome=actual,
        error_code=error,
        expected_error=expected_error,
        citations=list(cites),
        support_in_context=support,
        total_ms=total_ms,
        retrieval_ms=1.0,
        llm_ms=2.0,
        llm_called=llm,
        forbidden_hit=forbidden,
    )


def cite(*, in_pool=True, supporting=True, corpus="c1"):
    return {
        "evidence_id": f"ev-{corpus}",
        "corpus_id": corpus,
        "in_pool": in_pool,
        "supporting": supporting,
    }


def test_citation_precision_counts_supporting_over_shown():
    rows = [
        obs("a", "answered", "answered", cites=[cite(), cite(supporting=False)]),
        obs(
            "b",
            "answered",
            "answered",
            cites=[cite(), cite(in_pool=False, supporting=False)],
        ),
        obs("c", "insufficient_evidence", "insufficient_evidence"),
    ]
    result = citation_precision(rows)
    assert result["citation_precision"].numerator == 2
    assert result["citation_precision"].denominator == 4
    assert result["citation_precision"].value == 0.5
    assert result["spoofed_citations"] == 1
    assert result["answered"] == 2


def test_citation_precision_is_undefined_not_zero_or_one_without_citations():
    result = citation_precision(
        [obs("c", "insufficient_evidence", "insufficient_evidence")]
    )
    assert result["citation_precision"].value is None
    assert result["citation_precision"].reason == "no citations were shown"
    assert (
        citation_precision([obs("x", "answered", "answered")])[
            "answered_without_citation"
        ]
        == 1
    )


def test_refusal_metrics_golden_vector():
    rows = [
        obs("1", "answered", "answered"),
        obs("2", "answered", "insufficient_evidence", support=False),  # retrieval miss
        obs(
            "3", "answered", "insufficient_evidence", support=True
        ),  # generation false refusal
        obs("4", "insufficient_evidence", "insufficient_evidence"),
        obs("5", "insufficient_evidence", "answered"),  # false answer
        obs("6", "answered", "technical_error", error="LLM_UPSTREAM_TIMEOUT"),
    ]
    r = refusal_metrics(rows)
    assert (r["refusal_accuracy"].numerator, r["refusal_accuracy"].denominator) == (
        2,
        5,
    )
    assert (r["false_refusal_rate"].numerator, r["false_refusal_rate"].denominator) == (
        2,
        3,
    )
    assert (r["false_answer_rate"].numerator, r["false_answer_rate"].denominator) == (
        1,
        2,
    )
    assert r["false_refusals_with_support_in_context"] == 1
    assert r["excluded_technical_errors"] == 1
    assert (
        r["technical_error_rate"].numerator,
        r["technical_error_rate"].denominator,
    ) == (1, 6)
    assert r["unexpected_technical_error_rate"].numerator == 1
    assert r["technical_errors_by_code"] == {"LLM_UPSTREAM_TIMEOUT": 1}


def test_expected_technical_errors_are_not_unexpected_and_not_in_refusal_accuracy():
    rows = [
        obs(
            "t",
            "technical_error",
            "technical_error",
            error="RETRIEVAL_TIMEOUT",
            expected_error="RETRIEVAL_TIMEOUT",
        )
    ]
    r = refusal_metrics(rows)
    assert r["refusal_accuracy"].value is None
    assert r["unexpected_technical_error_rate"].numerator == 0
    assert r["technical_error_rate"].value == 1.0
    assert rows[0].outcome_matches is True


def test_wrong_error_code_is_not_a_match():
    row = obs(
        "t",
        "technical_error",
        "technical_error",
        error="OTHER",
        expected_error="RETRIEVAL_TIMEOUT",
    )
    assert row.outcome_matches is False


def test_percentiles_use_nearest_rank():
    values = [float(v) for v in range(1, 21)]
    assert percentile(values, 0.50) == 10.0
    assert percentile(values, 0.95) == 19.0
    assert percentile([5.0], 0.95) == 5.0
    assert percentile([], 0.5) is None
    with pytest.raises(ValueError):
        percentile([1.0], 0)


def test_latency_summary_ignores_llm_stage_when_llm_was_not_called():
    rows = [
        obs("a", "answered", "answered", total_ms=10.0, llm=True),
        obs(
            "b",
            "insufficient_evidence",
            "insufficient_evidence",
            total_ms=2.0,
            llm=False,
        ),
    ]
    summary = latency_summary(rows)
    assert summary["end_to_end_ms"]["n"] == 2
    assert summary["llm_ms"]["n"] == 1


def test_faithfulness_is_not_measured_without_labels():
    result = faithfulness_from_labels([obs("a", "answered", "answered")], None)
    assert result["faithfulness"].value is None
    assert "not measured" in result["faithfulness"].reason


def test_faithfulness_micro_average_and_coverage():
    rows = [
        obs("a", "answered", "answered"),
        obs("b", "answered", "answered"),
        obs("c", "insufficient_evidence", "insufficient_evidence"),
    ]
    result = faithfulness_from_labels(rows, {"a": (3, 4), "c": (0, 1), "other": (1, 1)})
    assert (result["faithfulness"].numerator, result["faithfulness"].denominator) == (
        3,
        4,
    )
    assert result["labelled_answers"] == 1 and result["answered"] == 2
    assert result["label_coverage"].value == 0.5


@pytest.mark.parametrize("bad", [(5, 4), (-1, 2), (1, 0)])
def test_invalid_label_counts_are_rejected(bad):
    with pytest.raises(ValueError, match="invalid label counts"):
        faithfulness_from_labels([obs("a", "answered", "answered")], {"a": bad})


def test_labels_csv_roundtrip_skips_unlabelled_rows_and_rejects_duplicates(tmp_path):
    path = tmp_path / "labels.csv"
    path.write_text(
        "case_id,claims_supported,claims_total\na,2,3\nb,,\n", encoding="utf-8"
    )
    assert load_labels_csv(path) == {"a": (2, 3)}
    path.write_text(
        "case_id,claims_supported,claims_total\na,1,1\na,1,1\n", encoding="utf-8"
    )
    with pytest.raises(ValueError, match="duplicate"):
        load_labels_csv(path)
    path.write_text("case_id,claims_supported,claims_total\na,x,1\n", encoding="utf-8")
    with pytest.raises(ValueError, match="integers"):
        load_labels_csv(path)


def test_labels_csv_accepts_byte_order_mark_and_template_columns(tmp_path):
    path = tmp_path / "labels.csv"
    path.write_bytes(
        "\ufeffcase_id,question,answer,claims_supported,claims_total\r\n"
        "a,Q?,A [1].,5,6\r\n".encode("utf-8")
    )
    assert load_labels_csv(path) == {"a": (5, 6)}


def test_claim_level_sheet_is_summed_per_case(tmp_path):
    path = tmp_path / "claims.csv"
    path.write_bytes(
        "\ufeffcase_id,claim_no,claim,evidence,supported,note\r\n"
        "a,1,x,e,1,\r\na,2,y,e,0,stronger than source\r\nb,1,z,e,1,\r\n".encode()
    )
    assert load_labels_csv(path) == {"a": (1, 2), "b": (1, 1)}


@pytest.mark.parametrize(
    ("rows", "message"),
    [
        ("a,1,\n", "supported must be 1 or 0"),
        ("a,1,yes\n", "supported must be 1 or 0"),
        ("a,1,1\na,1,0\n", "duplicate claim"),
    ],
)
def test_claim_level_sheet_rejects_blank_or_repeated_claims(tmp_path, rows, message):
    path = tmp_path / "claims.csv"
    path.write_text("case_id,claim_no,supported\n" + rows, encoding="utf-8")
    with pytest.raises(ValueError, match=message):
        load_labels_csv(path)


def test_summary_keeps_cohorts_separate_and_labels_the_pooled_one():
    rows = [
        obs("a", "answered", "answered", split="test", cites=[cite()]),
        obs("h", "insufficient_evidence", "answered", split="hard"),
    ]
    summary = summarize(rows)
    assert set(summary) == {"hard", "test", "all (descriptive only)"}
    assert summary["test"]["false_answer_rate"]["value"] is None
    assert summary["hard"]["false_answer_rate"]["value"] == 1.0
    assert summary["all (descriptive only)"]["cases"] == 2
