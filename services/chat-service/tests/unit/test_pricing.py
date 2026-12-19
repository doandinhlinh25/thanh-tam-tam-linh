"""Versioned price table and per-attempt cost estimation."""

import pytest

from app.core.config import Settings
from app.services.chat_service import ChatService
from app.services.pricing import (
    CURRENT_PRICING_VERSION,
    PRICE_TABLES,
    estimate_cost,
    normalize_model,
)


def test_current_version_is_published():
    assert CURRENT_PRICING_VERSION in PRICE_TABLES
    assert "gemini-2.5-flash" in PRICE_TABLES[CURRENT_PRICING_VERSION]


def test_paid_gemini_cost_matches_list_price():
    # 4,800 input tokens * 0.30 + 400 output tokens * 2.50, per million.
    cost = estimate_cost("gemini-2.5-flash", 4_800, 400)
    assert cost.cost_status == "known"
    assert cost.cost_estimate == pytest.approx(0.00244)
    assert cost.currency == "USD"
    assert cost.pricing_version == CURRENT_PRICING_VERSION


def test_free_tier_keeps_paid_rate_estimate_for_budgeting():
    cost = estimate_cost("gemini-2.5-flash", 4_800, 400, billing_tier="free")
    assert cost.cost_status == "free_tier"
    assert cost.cost_estimate == pytest.approx(0.00244)


@pytest.mark.parametrize(
    "raw", ["models/gemini-2.5-flash", " Gemini-2.5-Flash ", "gemini-2.5-flash"]
)
def test_provider_model_spellings_are_normalized(raw):
    assert normalize_model(raw) == "gemini-2.5-flash"
    assert estimate_cost(raw, 1, 1).cost_status == "known"


@pytest.mark.parametrize("model", [None, "", "synthetic-model", "gemini-9-ultra"])
def test_unlisted_model_is_unpriced_not_guessed(model):
    cost = estimate_cost(model, 100, 100)
    assert cost.cost_status == "unpriced"
    assert cost.cost_estimate is None
    assert cost.pricing_version is None


@pytest.mark.parametrize(
    ("tokens_in", "tokens_out"),
    [(None, 10), (10, None), (-1, 10), (True, 10), (1.5, 10), ("10", 10)],
)
def test_missing_or_invalid_tokens_leave_cost_unknown(tokens_in, tokens_out):
    cost = estimate_cost("gpt-4o", tokens_in, tokens_out)
    assert cost.cost_status == "unknown"
    assert cost.cost_estimate is None


def test_unknown_pricing_version_is_unpriced():
    cost = estimate_cost("gpt-4o", 10, 10, pricing_version="pricing-1999-01-01")
    assert cost.cost_status == "unpriced"


def test_zero_tokens_cost_zero():
    assert estimate_cost("gpt-4o", 0, 0).cost_estimate == 0.0


def test_billing_tier_setting_defaults_to_paid_and_rejects_typos(monkeypatch):
    monkeypatch.delenv("LLM_BILLING_TIER", raising=False)
    assert Settings(_env_file=None).LLM_BILLING_TIER == "paid"
    monkeypatch.setenv("LLM_BILLING_TIER", "fre")
    with pytest.raises(ValueError):
        Settings(_env_file=None)


@pytest.mark.parametrize(
    ("given", "expected"), [("free", "free"), ("paid", "paid"), ("other", "paid")]
)
def test_chat_service_billing_tier(given, expected):
    assert ChatService(pipeline=object(), billing_tier=given).billing_tier == expected
