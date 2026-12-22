import hashlib
from pathlib import Path
from urllib.parse import unquote

import yaml


def test_retrieval_contract_is_pinned_canonical_blob():
    path = Path(__file__).resolve().parents[4] / "contracts/openapi/retrieval.v1.yaml"
    raw = path.read_bytes().replace(b"\r\n", b"\n")
    assert (
        hashlib.sha256(raw).hexdigest()
        == "ab9a119a7ce056870d84c942129be31858d507e86e9a62b53bf6e857d76e1627"
    )
    contract = yaml.safe_load(raw)
    schema = contract["components"]["schemas"]["RetrievalSearchRequest"]
    assert schema["additionalProperties"] is False
    assert schema["properties"]["pipeline_variant"]["enum"] == ["A", "B", "C"]
    assert set(schema["required"]) == {
        "request_id",
        "scope",
        "tenant_id",
        "course_id",
        "actor_user_id",
        "action",
        "query",
        "pipeline_variant",
    }


def test_retrieval_contract_references_resolve():
    path = Path(__file__).resolve().parents[4] / "contracts/openapi/retrieval.v1.yaml"
    documents = {
        path.resolve(): yaml.safe_load(path.read_bytes()),
        (path.parent / "common.yaml").resolve(): yaml.safe_load(
            (path.parent / "common.yaml").read_bytes()
        ),
    }

    def resolve_pointer(document, pointer):
        value = document
        for segment in pointer.removeprefix("/").split("/"):
            segment = unquote(segment.replace("~1", "/").replace("~0", "~"))
            value = value[int(segment)] if isinstance(value, list) else value[segment]
        return value

    def visit(value):
        if isinstance(value, dict):
            reference = value.get("$ref")
            if reference is not None:
                target, _, pointer = reference.partition("#")
                source = (path.parent / target).resolve() if target else path.resolve()
                assert source in documents, reference
                assert resolve_pointer(documents[source], pointer), reference
            for child in value.values():
                visit(child)
        elif isinstance(value, list):
            for child in value:
                visit(child)

    visit(documents[path.resolve()])
