from pathlib import Path

import yaml
from openapi_schema_validator import OAS30Validator
from openapi_spec_validator import validate
from openapi_spec_validator.readers import read_from_filename

from app.retrieval.service import RETRIEVER_VERSION

ROOT = Path(__file__).resolve().parents[4]
SPEC_PATH = ROOT / "contracts" / "openapi" / "retrieval.v1.yaml"
COMMON_PATH = ROOT / "contracts" / "openapi" / "common.yaml"


def resolve(reference, spec, common, current_document=None):
    filename, fragment = reference.split("#", 1)
    if filename not in {"", "./common.yaml"}:
        raise AssertionError(f"Unexpected external reference: {filename}")
    document = common if filename == "./common.yaml" else (current_document or spec)
    value = document
    for segment in fragment.strip("/").split("/"):
        value = value[segment.replace("~1", "/").replace("~0", "~")]
    return value, document


def inline(schema, spec, common, current_document=None):
    current_document = current_document or spec
    if "$ref" in schema:
        target, target_document = resolve(schema["$ref"], spec, common, current_document)
        return inline(target, spec, common, target_document)
    return {
        key: (
            inline(value, spec, common, current_document)
            if isinstance(value, dict)
            else [
                inline(item, spec, common, current_document) if isinstance(item, dict) else item
                for item in value
            ]
            if isinstance(value, list)
            else value
        )
        for key, value in schema.items()
        # A lookup hint whose references do not survive inlining; oneOf still checks the value.
        if key != "discriminator"
    }


def test_retrieval_openapi_specification_is_validated():
    spec, base_uri = read_from_filename(str(SPEC_PATH))
    assert spec["openapi"] == "3.0.3"
    validate(spec, base_uri=base_uri)


def test_all_request_and_response_examples_match_openapi_30_schemas():
    spec = yaml.safe_load(SPEC_PATH.read_text(encoding="utf-8"))
    common = yaml.safe_load(COMMON_PATH.read_text(encoding="utf-8"))
    operation = spec["paths"]["/retrieval/search"]["post"]
    count = 0

    for media in operation["requestBody"]["content"].values():
        schema = inline(media["schema"], spec, common)
        for example in media.get("examples", {}).values():
            OAS30Validator(schema).validate(example["value"])
            count += 1

    for response in operation["responses"].values():
        if "$ref" in response:
            response, _ = resolve(response["$ref"], spec, common)
        for media in response.get("content", {}).values():
            schema = inline(media["schema"], spec, common)
            for example in media.get("examples", {}).values():
                OAS30Validator(schema).validate(example["value"])
                count += 1
    assert count == 17


def test_body_limit_contract_and_retriever_version_examples_match_runtime():
    spec = yaml.safe_load(SPEC_PATH.read_text(encoding="utf-8"))
    operation = spec["paths"]["/retrieval/search"]["post"]
    assert "65536 bytes" in operation["requestBody"]["description"]
    too_large = operation["responses"]["413"]["content"]["application/json"]["examples"]
    assert (
        too_large["requestBodyTooLarge"]["value"]["error"]["errorCode"] == "REQUEST_BODY_TOO_LARGE"
    )
    success = operation["responses"]["200"]["content"]["application/json"]["examples"].values()
    assert all(item["value"]["data"]["retriever_version"] == RETRIEVER_VERSION for item in success)
