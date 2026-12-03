from __future__ import annotations

import pytest

from evaluation.runner.config import RunConfig


def test_default_config_is_immutable_and_uses_approved_values():
    config = RunConfig()
    assert config.stable_dict() == {
        "schema_version": "eval-run-config-v1",
        "mode": "synthetic",
        "source_profile": "seeded_eligible",
        "seed": 42,
        "split": "all",
        "candidate_k": 20,
        "final_k": 8,
        "suite": "combined",
        "pipeline_profile": "dense_a_prefix",
    }
    with pytest.raises((AttributeError, TypeError)):
        config.seed = 9


@pytest.mark.parametrize(("candidate_k", "final_k"), [(1, 1), (100, 100), (20, 1), (50, 8)])
def test_valid_k_boundaries(candidate_k, final_k):
    assert RunConfig(candidate_k=candidate_k, final_k=final_k)


@pytest.mark.parametrize(
    ("candidate_k", "final_k"),
    [(0, 1), (20, 0), (-1, 1), (20, 21), (101, 8), (True, 1), (20, False), (20.0, 8), ("20", 8)],
)
def test_invalid_or_coercible_k_is_rejected(candidate_k, final_k):
    with pytest.raises(ValueError):
        RunConfig(candidate_k=candidate_k, final_k=final_k)


@pytest.mark.parametrize(
    "kwargs",
    [
        {"seed": True},
        {"seed": -1},
        {"seed": 2**63},
        {"split": "unknown"},
        {"mode": "live"},
        {"source_profile": "missing"},
        {"suite": "missing"},
        {"pipeline_profile": "B"},
        {"source_profile": "scripted_edge_cases"},
    ],
)
def test_invalid_run_configuration_is_rejected(kwargs):
    with pytest.raises(ValueError):
        RunConfig(**kwargs)


def test_mapping_config_rejects_unknown_fields_and_null_k():
    with pytest.raises(ValueError, match="unknown"):
        RunConfig.from_mapping({"unexpected": True})
    with pytest.raises(ValueError):
        RunConfig.from_mapping({"candidate_k": None})


def test_diagnostic_profile_must_use_diagnostic_suite():
    with pytest.raises(ValueError):
        RunConfig(source_profile="scripted_edge_cases", suite="combined")
    assert RunConfig(source_profile="scripted_edge_cases", suite="diagnostic")
