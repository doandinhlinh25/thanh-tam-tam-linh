"""Immutable configuration for an evaluation run."""

from __future__ import annotations

from dataclasses import asdict, dataclass

from app.evaluation.dataset import ALL_SPLITS

MODES = ("offline", "llm")
SPLIT_CHOICES = (*ALL_SPLITS, "all")

# Constants hard-coded in app.ai.pipeline.AIPipeline. The runner cannot change
# them without touching production code, so they are recorded rather than
# configured, to keep every variant on exactly the same settings.
PIPELINE_CONSTANTS = {
    "candidate_k": 20,
    "final_k": 8,
    "temperature": 0.1,
    "prompt_version": "v1",
    "pipeline_variant_sent": "A",
}


@dataclass(frozen=True)
class VariantConfig:
    """A/B/C differ only in the reranking step."""

    name: str
    reranker: str | None  # None, "base" or "finetuned" (see retrieval-evidence.yaml)


VARIANTS = {
    "A": VariantConfig("A", None),
    "B": VariantConfig("B", "base"),
    "C": VariantConfig("C", "finetuned"),
}


@dataclass(frozen=True)
class EvalRunConfig:
    variant: str = "A"
    mode: str = "offline"
    split: str = "test"
    seed: int = 42
    # Free-tier protection (llm mode only).
    requests_per_minute: int = 8
    max_requests: int = 120
    max_total_tokens: int = 200_000
    rate_limit_retries: int = 1
    rate_limit_wait_seconds: float = 30.0

    def __post_init__(self) -> None:
        if self.variant not in VARIANTS:
            raise ValueError(f"unknown variant {self.variant!r}")
        if self.mode not in MODES:
            raise ValueError(f"unknown mode {self.mode!r}")
        if self.split not in SPLIT_CHOICES:
            raise ValueError(f"unknown split {self.split!r}")
        for name in ("seed",):
            value = getattr(self, name)
            if isinstance(value, bool) or not isinstance(value, int):
                # Config errors are ValueError by contract (the CLI maps them to exit 2).
                raise ValueError(f"{name} must be an integer")  # noqa: TRY004
        for name in (
            "requests_per_minute",
            "max_requests",
            "max_total_tokens",
        ):
            value = getattr(self, name)
            if isinstance(value, bool) or not isinstance(value, int) or value < 1:
                raise ValueError(f"{name} must be a positive integer")
        if (
            isinstance(self.rate_limit_retries, bool)
            or not isinstance(self.rate_limit_retries, int)
            or not 0 <= self.rate_limit_retries <= 3
        ):
            raise ValueError("rate_limit_retries must be an integer in 0..3")
        if self.rate_limit_wait_seconds < 0:
            raise ValueError("rate_limit_wait_seconds must be >= 0")

    @property
    def variant_config(self) -> VariantConfig:
        return VARIANTS[self.variant]

    def to_dict(self) -> dict:
        return asdict(self)
