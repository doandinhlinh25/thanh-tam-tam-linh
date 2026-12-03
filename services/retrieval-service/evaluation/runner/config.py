from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Literal

RUN_CONFIG_SCHEMA = "eval-run-config-v1"
GENERATOR_VERSION = "synthetic-order-v1"
MAX_K = 100
SUPPORTED_SPLITS = frozenset({"all", "calibration", "development", "test"})
SUPPORTED_PROFILES = frozenset(
    {"seeded_eligible", "oracle_diagnostic", "poor_ranking_diagnostic", "scripted_edge_cases"}
)
SUPPORTED_SUITES = frozenset({"quality", "authorization", "combined", "diagnostic"})


@dataclass(frozen=True, slots=True)
class RunConfig:
    schema_version: str = RUN_CONFIG_SCHEMA
    mode: Literal["synthetic"] = "synthetic"
    source_profile: str = "seeded_eligible"
    seed: int = 42
    split: str = "all"
    candidate_k: int = 20
    final_k: int = 8
    suite: str = "combined"
    pipeline_profile: str = "dense_a_prefix"

    def __post_init__(self) -> None:
        for name in (
            "schema_version",
            "mode",
            "source_profile",
            "split",
            "suite",
            "pipeline_profile",
        ):
            if type(getattr(self, name)) is not str:
                raise ValueError(f"{name} must be a string")
        if self.schema_version != RUN_CONFIG_SCHEMA:
            raise ValueError("unsupported run configuration schema")
        if self.mode != "synthetic":
            raise ValueError("only synthetic mode is supported")
        if self.source_profile not in SUPPORTED_PROFILES:
            raise ValueError("unsupported synthetic source profile")
        if self.source_profile == "scripted_edge_cases" and self.suite != "diagnostic":
            raise ValueError("scripted_edge_cases requires the diagnostic suite")
        if type(self.seed) is not int or not 0 <= self.seed <= 2**63 - 1:
            raise ValueError("seed must be a strict integer in [0, 2**63-1]")
        if self.split not in SUPPORTED_SPLITS:
            raise ValueError("unsupported split")
        if type(self.candidate_k) is not int or type(self.final_k) is not int:
            raise ValueError("candidate_k and final_k must be strict integers")
        if not 1 <= self.final_k <= self.candidate_k <= MAX_K:
            raise ValueError(f"K must satisfy 1 <= final_k <= candidate_k <= {MAX_K}")
        if self.suite not in SUPPORTED_SUITES:
            raise ValueError("unsupported suite")
        if self.pipeline_profile != "dense_a_prefix":
            raise ValueError("only dense_a_prefix is supported")

    @classmethod
    def from_mapping(cls, values: Mapping[str, object]) -> RunConfig:
        if not isinstance(values, Mapping):
            raise ValueError("run configuration must be an object")
        allowed = {field for field in cls.__dataclass_fields__}
        unknown = set(values) - allowed
        if unknown:
            raise ValueError("unknown run configuration field")
        return cls(**dict(values))

    def stable_dict(self) -> dict[str, object]:
        return {
            "schema_version": self.schema_version,
            "mode": self.mode,
            "source_profile": self.source_profile,
            "seed": self.seed,
            "split": self.split,
            "candidate_k": self.candidate_k,
            "final_k": self.final_k,
            "suite": self.suite,
            "pipeline_profile": self.pipeline_profile,
        }
