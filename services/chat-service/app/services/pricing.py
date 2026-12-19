"""Versioned LLM price table and per-attempt cost estimation.

Prices are list prices in USD per one million tokens, approved by the
repository owner on 2026-12-18 (docs/proposals/2026-12-18/
d08-weak-evidence-and-pricing.md, part B). Never edit a published version:
add a new one and point ``CURRENT_PRICING_VERSION`` at it, so stored usage
keeps the version it was priced with.
"""

from dataclasses import dataclass
from types import MappingProxyType

CURRENCY = "USD"
CURRENT_PRICING_VERSION = "pricing-2026-12-18"
BILLING_TIERS = ("paid", "free")


@dataclass(frozen=True)
class ModelPrice:
    input_per_million: float
    output_per_million: float


PRICE_TABLES: MappingProxyType[str, MappingProxyType[str, ModelPrice]] = (
    MappingProxyType(
        {
            "pricing-2026-12-18": MappingProxyType(
                {
                    # Output prices include thinking tokens for Gemini.
                    "gemini-2.5-flash": ModelPrice(0.30, 2.50),
                    "gemini-2.5-flash-lite": ModelPrice(0.10, 0.40),
                    "gpt-4o": ModelPrice(2.50, 10.00),
                    "gpt-4o-mini": ModelPrice(0.15, 0.60),
                }
            ),
        }
    )
)


@dataclass(frozen=True)
class CostFacts:
    cost_status: str
    cost_estimate: float | None
    currency: str | None
    pricing_version: str | None


def normalize_model(model: str | None) -> str:
    """Map provider spellings such as ``models/gemini-2.5-flash`` to table keys."""
    return (model or "").strip().lower().removeprefix("models/")


def _count(value: object) -> int | None:
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        return None
    return value


def estimate_cost(
    model: str | None,
    input_tokens: object,
    output_tokens: object,
    *,
    billing_tier: str = "paid",
    pricing_version: str = CURRENT_PRICING_VERSION,
) -> CostFacts:
    """Price one inference attempt.

    ``cost_status`` is ``known`` for paid usage with full token counts and a
    listed model. On the free tier the status is ``free_tier``: nothing is
    billed, and ``cost_estimate`` holds what the same call would cost at paid
    rates, for budget planning. ``unpriced`` means the model is not in the
    table and ``unknown`` means token counts are missing; both leave the
    estimate empty rather than guessing.
    """
    prices = PRICE_TABLES.get(pricing_version, MappingProxyType({}))
    price = prices.get(normalize_model(model))
    if price is None:
        return CostFacts("unpriced", None, None, None)
    tokens_in = _count(input_tokens)
    tokens_out = _count(output_tokens)
    if tokens_in is None or tokens_out is None:
        return CostFacts("unknown", None, None, None)
    amount = round(
        tokens_in * price.input_per_million / 1_000_000
        + tokens_out * price.output_per_million / 1_000_000,
        6,
    )
    status = "free_tier" if billing_tier == "free" else "known"
    return CostFacts(status, amount, CURRENCY, pricing_version)
