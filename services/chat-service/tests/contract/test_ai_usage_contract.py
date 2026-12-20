"""The dedicated report contract covers exactly its runtime operation."""

from pathlib import Path

import yaml

from app.main import app
from app.services.ai_usage_report import METRICS


def test_ai_usage_contract_matches_runtime():
    contracts = Path(__file__).parents[4] / "contracts/openapi"
    contract = yaml.safe_load(
        (contracts / "ai-usage.v1.yaml").read_text(encoding="utf-8")
    )
    documented = {
        (path, method)
        for path, item in contract["paths"].items()
        for method in ("get", "post", "delete")
        if method in item
    }
    runtime = {
        (path.removeprefix("/api/v1"), method)
        for path, item in app.openapi()["paths"].items()
        if path.endswith("/ai-usage")
        for method in ("get", "post", "delete")
        if method in item
    }
    assert documented == runtime
    assert set(contract["components"]["schemas"]["Metrics"]["properties"]) == set(
        METRICS
    )
    reporting = yaml.safe_load(
        (contracts / "reporting-authorization.v1.yaml").read_text(encoding="utf-8")
    )
    schema = reporting["paths"]["/internal/reporting/authorize"]["post"]["requestBody"][
        "content"
    ]["application/json"]["schema"]
    assert "usage:read" in schema["properties"]["action"]["enum"]
