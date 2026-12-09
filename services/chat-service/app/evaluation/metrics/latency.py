"""Latency summary (nearest-rank percentiles) per stage."""

from __future__ import annotations

import math
from collections.abc import Iterable

from app.evaluation.observation import Observation


def percentile(values: list[float], fraction: float) -> float | None:
    """Nearest-rank percentile; ``None`` for an empty sample."""
    if not values:
        return None
    if not 0 < fraction <= 1:
        raise ValueError("fraction must be in (0, 1]")
    ordered = sorted(values)
    rank = max(1, math.ceil(fraction * len(ordered)))
    return round(ordered[rank - 1], 3)


def latency_summary(observations: Iterable[Observation]) -> dict:
    rows = list(observations)
    stages = {
        "end_to_end_ms": [o.total_ms for o in rows],
        "retrieval_ms": [o.retrieval_ms for o in rows],
        "llm_ms": [o.llm_ms for o in rows if o.llm_called],
    }
    return {
        name: {
            "n": len(values),
            "p50": percentile(values, 0.50),
            "p95": percentile(values, 0.95),
        }
        for name, values in stages.items()
    }
