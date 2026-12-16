"""Citation precision (handbook 7.8).

Definition used here: valid citations whose chunk is judged supporting for the
question (qrels grade >= the dataset threshold, restricted to the authorized
pool) divided by the citations shown. Citations whose evidence id is not part
of the evidence snapshot are *spoofed* and are counted separately; any spoofed
citation is a failure regardless of the ratio.
"""

from __future__ import annotations

from collections.abc import Iterable

from app.evaluation.metrics.types import MetricValue
from app.evaluation.observation import ANSWERED, Observation


def citation_precision(observations: Iterable[Observation]) -> dict:
    answered = [o for o in observations if o.actual_outcome == ANSWERED]
    shown = sum(len(o.citations) for o in answered)
    supporting = sum(
        1 for o in answered for c in o.citations if c["in_pool"] and c["supporting"]
    )
    spoofed = sum(1 for o in answered for c in o.citations if not c["in_pool"])
    no_citation = sum(1 for o in answered if not o.citations)
    return {
        "citation_precision": MetricValue.ratio(
            supporting, shown, "no citations were shown"
        ),
        "answered": len(answered),
        "citations_shown": shown,
        "spoofed_citations": spoofed,
        "answered_without_citation": no_citation,
    }
