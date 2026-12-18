"""Faithfulness from human rubric labels (handbook 7.8, assignment rubric).

Faithfulness is the share of answer claims supported by the cited evidence.
It is *only* computed from labels supplied by a person; the pipeline's own
lexical grounding check is a safeguard, not a faithfulness measurement. With
no labels the metric is undefined and is reported as "not measured".
"""

from __future__ import annotations

import csv
from collections.abc import Iterable
from pathlib import Path

from app.evaluation.metrics.types import MetricValue
from app.evaluation.observation import ANSWERED, Observation

Labels = dict[str, tuple[int, int]]  # case_id -> (supported_claims, total_claims)


CLAIM_SUPPORTED_VALUES = {"1": True, "0": False}


def _load_claim_rows(rows: Iterable[dict], first_line: int) -> Labels:
    """Aggregate one row per claim (``case_id,claim_no,supported``) per case."""
    seen: set[tuple[str, str]] = set()
    counts: dict[str, list[int]] = {}
    for number, row in enumerate(rows, first_line):
        try:
            case_id = row["case_id"].strip()
            claim_no = row["claim_no"].strip()
            raw = row["supported"].strip()
        except (KeyError, AttributeError) as exc:
            raise ValueError(f"labels line {number}: missing column") from exc
        if raw not in CLAIM_SUPPORTED_VALUES:
            raise ValueError(
                f"labels line {number}: supported must be 1 or 0 for "
                f"{case_id!r} claim {claim_no!r}"
            )
        if (case_id, claim_no) in seen:
            raise ValueError(
                f"labels line {number}: duplicate claim {claim_no!r} in {case_id!r}"
            )
        seen.add((case_id, claim_no))
        pair = counts.setdefault(case_id, [0, 0])
        pair[0] += CLAIM_SUPPORTED_VALUES[raw]
        pair[1] += 1
    return {case_id: (s, t) for case_id, (s, t) in counts.items()}


def load_labels_csv(path: Path | str) -> Labels:
    """Read ``case_id,claims_supported,claims_total`` rows.

    A claim-level sheet (columns ``case_id``, ``claim_no`` and ``supported``
    holding 1 or 0, one row per claim) is also accepted and summed per case;
    every claim must be graded, so a blank cell is an error.

    Spreadsheet tools often save CSV with a UTF-8 byte order mark, so the
    file is read as ``utf-8-sig``; extra columns such as the question and
    answer from the labelling template are ignored.
    """
    labels: Labels = {}
    with Path(path).open(encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        if {"claim_no", "supported"} <= set(reader.fieldnames or ()):
            return _load_claim_rows(reader, 2)
        for number, row in enumerate(reader, 2):
            try:
                case_id = row["case_id"].strip()
                supported = row["claims_supported"].strip()
                total = row["claims_total"].strip()
            except (KeyError, AttributeError) as exc:
                raise ValueError(f"labels line {number}: missing column") from exc
            if not supported and not total:
                continue  # an unlabelled row from the template
            try:
                pair = (int(supported), int(total))
            except ValueError as exc:
                raise ValueError(
                    f"labels line {number}: counts must be integers"
                ) from exc
            if case_id in labels:
                raise ValueError(f"labels line {number}: duplicate case {case_id!r}")
            labels[case_id] = pair
    return labels


def faithfulness_from_labels(
    observations: Iterable[Observation], labels: Labels | None
) -> dict:
    answered = {o.case_id: o for o in observations if o.actual_outcome == ANSWERED}
    if not labels:
        return {
            "faithfulness": MetricValue(None, reason="not measured: no human labels"),
            "labelled_answers": 0,
            "answered": len(answered),
            "label_coverage": MetricValue(None, reason="no human labels"),
        }
    used: Labels = {}
    for case_id, (supported, total) in labels.items():
        if case_id not in answered:
            continue  # label belongs to another cohort or a non-answered case
        if total < 1 or supported < 0 or supported > total:
            raise ValueError(
                f"invalid label counts for {case_id!r}: {supported}/{total}"
            )
        used[case_id] = (supported, total)
    supported_sum = sum(s for s, _ in used.values())
    total_sum = sum(t for _, t in used.values())
    return {
        "faithfulness": MetricValue.ratio(
            supported_sum, total_sum, "no labelled answers in this cohort"
        ),
        "labelled_answers": len(used),
        "answered": len(answered),
        "label_coverage": MetricValue.ratio(
            len(used), len(answered), "no answered questions in this cohort"
        ),
    }
