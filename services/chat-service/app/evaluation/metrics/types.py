"""Shared metric value type. ``value`` is ``None`` when a metric is undefined."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class MetricValue:
    value: float | None
    numerator: int | None = None
    denominator: int | None = None
    reason: str | None = None  # why the value is undefined (never silently 0 or 1)

    @classmethod
    def ratio(cls, numerator: int, denominator: int, reason: str) -> MetricValue:
        if denominator == 0:
            return cls(None, numerator, denominator, reason)
        return cls(numerator / denominator, numerator, denominator, None)

    def to_dict(self) -> dict:
        return {
            "value": self.value,
            "numerator": self.numerator,
            "denominator": self.denominator,
            "reason": self.reason,
        }
