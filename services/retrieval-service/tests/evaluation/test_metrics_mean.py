from __future__ import annotations

import math

import pytest

from evaluation.metrics import MetricErrorCode, MetricInputError, arithmetic_mean


@pytest.mark.parametrize(
    ("values", "expected"),
    [
        ([1, 0, 1, 0], 0.5),
        ([1, 0.5, 0.25], 7 / 12),
        ([1, 1 / 9], 5 / 9),
        ([3], 3.0),
        ([0, 0], 0.0),
        ([1, 1], 1.0),
        ((1, 2, 3), 2.0),
    ],
)
def test_arithmetic_mean_golden_values(values, expected):
    first = arithmetic_mean(values)
    second = arithmetic_mean(values)
    assert first.status == "defined"
    assert math.isclose(first.value, expected, rel_tol=1e-12, abs_tol=1e-12)
    assert first == second


def test_empty_mean_is_explicitly_undefined():
    result = arithmetic_mean(())
    assert result.value is None
    assert result.status == "undefined"
    assert result.reason == "empty_values"


@pytest.mark.parametrize(
    "values", [None, "1", 1, {1, 2}, [None], [True], ["1"], [math.nan], [math.inf], [-math.inf]]
)
def test_invalid_mean_inputs_are_rejected_without_filtering(values: object):
    with pytest.raises(MetricInputError) as caught:
        arithmetic_mean(values)
    assert caught.value.code is MetricErrorCode.INVALID_MEAN_VALUE


def test_large_finite_mean_avoids_intermediate_overflow():
    result = arithmetic_mean((1e308, 1e308))
    assert result.value == 1e308
