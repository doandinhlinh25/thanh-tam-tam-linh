from __future__ import annotations

import math
from collections.abc import Sequence

from evaluation.metrics.models import MeanResult
from evaluation.metrics.validation import MetricErrorCode, MetricInputError


def arithmetic_mean(values: object) -> MeanResult:
    """Return a pure mean; empty input is explicitly undefined."""
    if isinstance(values, (str, bytes, bytearray)) or not isinstance(values, Sequence):
        raise MetricInputError(MetricErrorCode.INVALID_MEAN_VALUE)
    if not values:
        return MeanResult(value=None, status="undefined", reason="empty_values")

    normalized: list[float] = []
    for value in values:
        if type(value) not in (int, float):
            raise MetricInputError(MetricErrorCode.INVALID_MEAN_VALUE)
        try:
            numeric = float(value)
        except (OverflowError, ValueError):
            raise MetricInputError(MetricErrorCode.INVALID_MEAN_VALUE) from None
        if not math.isfinite(numeric):
            raise MetricInputError(MetricErrorCode.INVALID_MEAN_VALUE)
        normalized.append(numeric)

    # Divide before summing to avoid overflow when the finite mean is representable.
    mean = math.fsum(value / len(normalized) for value in normalized)
    if not math.isfinite(mean):
        raise MetricInputError(MetricErrorCode.INVALID_MEAN_VALUE)
    return MeanResult(value=mean, status="defined")
