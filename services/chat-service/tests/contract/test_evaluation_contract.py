from pathlib import Path

import yaml

from app.main import app
from app.schemas.evaluation import AdvanceRun, CreateSet, StartRun, UpdateSet


def test_evaluation_contract_covers_exact_runtime_routes_and_input_refs():
    path = Path(__file__).parents[4] / "contracts/openapi/evaluation-management.v1.yaml"
    spec = yaml.safe_load(path.read_text(encoding="utf-8"))
    for model in (CreateSet, UpdateSet, StartRun, AdvanceRun):
        schema = model.model_json_schema(ref_template="#/components/schemas/{model}")
        for name, definition in schema.pop("$defs", {}).items():
            assert spec["components"]["schemas"][name] == definition
        assert spec["components"]["schemas"][model.__name__] == schema
    methods = {"get", "post", "put", "delete"}
    expected = {
        (path, method)
        for path, item in spec["paths"].items()
        for method in methods
        if method in item
    }
    runtime = {
        (path, method)
        for path, item in app.openapi()["paths"].items()
        if "/evaluation-" in path
        for method in methods
        if method in item
    }
    assert expected == runtime and len(expected) == 11
    for path, item in spec["paths"].items():
        assert any(
            p["name"] == "X-Tenant-Id" and p["required"] for p in item["parameters"]
        )
        for method in methods & item.keys():
            operation = item[method]
            assert operation["security"] == [
                {"sessionCookie": [], **({"csrfToken": []} if method != "get" else {})}
            ]

    def visit(value):
        if isinstance(value, dict):
            if "$ref" in value:
                node = spec
                for part in value["$ref"].removeprefix("#/").split("/"):
                    node = node[part]
            for child in value.values():
                visit(child)
        elif isinstance(value, list):
            for child in value:
                visit(child)

    visit(spec)


def test_tenant_reporting_contract_declares_evaluation_actions():
    path = (
        Path(__file__).parents[4] / "contracts/openapi/reporting-authorization.v1.yaml"
    )
    spec = yaml.safe_load(path.read_text(encoding="utf-8"))
    schema = spec["paths"]["/internal/reporting/authorize"]["post"]["requestBody"][
        "content"
    ]["application/json"]["schema"]
    assert {"evaluation:read", "evaluation:write"} <= set(
        schema["properties"]["action"]["enum"]
    )
