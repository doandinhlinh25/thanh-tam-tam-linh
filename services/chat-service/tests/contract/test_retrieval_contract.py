import hashlib
from pathlib import Path
from urllib.parse import unquote

import yaml


def test_retrieval_contract_is_pinned_canonical_blob():
    path = Path(__file__).resolve().parents[4] / "contracts/openapi/retrieval.v1.yaml"
    raw = path.read_bytes()
    assert (
        hashlib.sha256(raw).hexdigest()
        == "9aadee5c8d6630f693f8951875a4d7bb8d9d3c56d43971f7b9d8bd4927cacaf8"
    )
    contract = yaml.safe_load(raw)
    schema = contract["components"]["schemas"]["RetrievalSearchRequest"]
    assert schema["additionalProperties"] is False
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
