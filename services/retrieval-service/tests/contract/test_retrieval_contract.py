from pathlib import Path

import yaml

from app.main import create_app

REPOSITORY_ROOT = Path(__file__).resolve().parents[4]
CONTRACT_PATH = REPOSITORY_ROOT / "contracts" / "openapi" / "retrieval.v1.yaml"


def test_retrieval_openapi_contract_and_runtime_route_agree():
    contract = yaml.safe_load(CONTRACT_PATH.read_text(encoding="utf-8-sig"))
    assert contract["openapi"] == "3.0.3"
    assert list(contract["paths"]) == ["/retrieval/search"]
    operation = contract["paths"]["/retrieval/search"]["post"]
    assert operation["operationId"] == "searchAuthorizedCourseEvidence"

    runtime = create_app().openapi()
    runtime_path = runtime["paths"]["/internal/v1/retrieval/search"]["post"]
    assert runtime_path["operationId"] == operation["operationId"]
    request_ref = runtime_path["requestBody"]["content"]["application/json"]["schema"]["$ref"]
    runtime_request = runtime["components"]["schemas"][request_ref.rsplit("/", 1)[1]]
    contract_request = contract["components"]["schemas"]["RetrievalSearchRequest"]
    assert set(runtime_request["properties"]) == set(contract_request["properties"])
    assert set(runtime_request["required"]) == set(contract_request["required"])
    for key in ("candidate_k", "final_k"):
        assert (
            runtime_request["properties"][key]["default"]
            == contract_request["properties"][key]["default"]
        )
    assert (
        runtime_request["properties"]["scope"]["const"]
        in contract_request["properties"]["scope"]["enum"]
    )
    assert (
        runtime_request["properties"]["action"]["const"]
        in contract_request["properties"]["action"]["enum"]
    )
    assert (
        runtime_request["properties"]["pipeline_variant"]["enum"]
        == contract_request["properties"]["pipeline_variant"]["enum"]
        == ["A", "B", "C"]
    )

    runtime_success = runtime["components"]["schemas"]["RetrievalSearchSuccessEnvelope"]
    contract_success = contract["components"]["schemas"]["RetrievalSearchSuccess"]
    names = ["RetrievalSearchData", "RerankedSearchData"]
    for success in (runtime_success, contract_success):
        refs = [item["$ref"].rsplit("/", 1)[1] for item in success["properties"]["data"]["oneOf"]]
        assert refs == names
    for name in reversed(names):
        runtime_data = runtime["components"]["schemas"][name]
        contract_data = contract["components"]["schemas"][name]
        assert set(runtime_data["properties"]) == set(contract_data["properties"])
        assert set(runtime_data["required"]) == set(contract_data["required"])
    runtime_candidate_ref = runtime_data["properties"]["candidates"]["items"]["$ref"]
    runtime_candidate = runtime["components"]["schemas"][runtime_candidate_ref.rsplit("/", 1)[1]]
    contract_candidate = contract["components"]["schemas"]["EvidenceCandidate"]
    assert set(runtime_candidate["properties"]) == set(contract_candidate["properties"])
    assert set(runtime_candidate["required"]) == set(contract_candidate["required"])
    assert "error" in runtime_success["required"] and "error" in contract_success["required"]


def test_k_fields_are_optional_with_contract_defaults_and_runtime_validation():
    contract = yaml.safe_load(CONTRACT_PATH.read_text(encoding="utf-8-sig"))
    schema = contract["components"]["schemas"]["RetrievalSearchRequest"]
    assert "candidate_k" not in schema["required"]
    assert "final_k" not in schema["required"]
    assert schema["properties"]["candidate_k"]["default"] == 20
    assert schema["properties"]["final_k"]["default"] == 8
    assert "final_k <= candidate_k" in schema["description"]


def test_success_error_is_null_only_and_503_documents_actor_blocker():
    contract = yaml.safe_load(CONTRACT_PATH.read_text(encoding="utf-8-sig"))
    success_error = contract["components"]["schemas"]["RetrievalSearchSuccess"]["properties"][
        "error"
    ]
    assert success_error["type"] == "object"
    assert success_error["nullable"] is True
    assert success_error["enum"] == [None]

    response = contract["components"]["responses"]["DependencyUnavailable"]
    examples = response["content"]["application/json"]["examples"]
    assert examples["actorVerificationUnavailable"]["value"]["error"]["errorCode"] == (
        "ACTOR_VERIFICATION_UNAVAILABLE"
    )
    assert examples["dependencyUnavailable"]["value"]["error"]["errorCode"] == (
        "DEPENDENCY_UNAVAILABLE"
    )
    assert examples["serviceAuthenticationUnavailable"]["value"]["error"]["errorCode"] == (
        "SERVICE_AUTH_UNAVAILABLE"
    )


def test_contract_has_no_reranker_or_document_provider_route():
    contract = yaml.safe_load(CONTRACT_PATH.read_text(encoding="utf-8-sig"))
    assert all("rerank" not in path for path in contract["paths"])
    assert all("documents/vector-search" not in path for path in contract["paths"])
