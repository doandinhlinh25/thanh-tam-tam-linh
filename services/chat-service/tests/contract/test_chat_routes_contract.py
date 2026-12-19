"""Structural checks for the public Chat contract and registered API routes."""

import re
from pathlib import Path

import yaml

from app.main import app

CONTRACT_PATH = Path(__file__).parents[4] / "contracts" / "openapi" / "chat.yaml"
PUBLIC_ROUTES = {
    ("/tenants/{}/feedback", "get"),
    ("/tenants/{}/feedback-summary", "get"),
    ("/tenants/{}/feedback/{}", "get"),
    ("/courses/{}/chat", "post"),
    ("/personal-documents/chat", "post"),
    ("/conversations", "get"),
    ("/conversations/{}", "get"),
    ("/conversations/{}", "delete"),
    ("/messages/{}/feedback", "post"),
    ("/feedback", "post"),
}
MUTATIONS = {
    ("/courses/{}/chat", "post"),
    ("/personal-documents/chat", "post"),
    ("/conversations/{}", "delete"),
    ("/messages/{}/feedback", "post"),
    ("/feedback", "post"),
}
FAILURE_STATUSES = {"400", "401", "403", "502", "503", "504"}


def normalize_path(path: str) -> str:
    return re.sub(r"\{[^}]+\}", "{}", path.removeprefix("/api/v1"))


def operation_parameters(operation: dict) -> dict[tuple[str, str], dict]:
    result = {}
    for parameter in operation.get("parameters", []):
        if "$ref" in parameter:
            ref_name = parameter["$ref"].rsplit("/", 1)[-1]
            parameter = contract["components"]["parameters"][ref_name]
        result[(parameter["in"], parameter["name"].lower())] = parameter
    return result


contract = yaml.safe_load(CONTRACT_PATH.read_text(encoding="utf-8"))


def test_contract_documents_exact_registered_public_business_routes():
    documented = {
        (normalize_path(path), method)
        for path, path_item in contract["paths"].items()
        for method in ("get", "post", "delete", "patch")
        if method in path_item
    }
    runtime_openapi = app.openapi()["paths"]
    runtime = {
        (normalize_path(path), method)
        for path, path_item in runtime_openapi.items()
        if path.startswith("/api/v1/")
        for method in ("get", "post", "delete", "patch")
        if method in path_item
    }

    assert documented == PUBLIC_ROUTES
    # Management evaluations have a separate contract; keep exact coverage of both.
    evaluation = yaml.safe_load(
        (CONTRACT_PATH.parent / "evaluation-management.v1.yaml").read_text(
            encoding="utf-8"
        )
    )
    evaluation_routes = {
        (normalize_path(path), method)
        for path, item in evaluation["paths"].items()
        for method in ("get", "post", "delete")
        if method in item
    }
    usage = yaml.safe_load(
        (CONTRACT_PATH.parent / "ai-usage.v1.yaml").read_text(encoding="utf-8")
    )
    usage_routes = {
        (normalize_path(path), method)
        for path, item in usage["paths"].items()
        for method in ("get",)
        if method in item
    }
    library = yaml.safe_load(
        (CONTRACT_PATH.parent / "conversation-library.v1.yaml").read_text(
            encoding="utf-8"
        )
    )
    library_routes = {
        (normalize_path(path), method)
        for path, item in library["paths"].items()
        for method in ("get", "patch")
        if method in item
    }
    assert runtime == PUBLIC_ROUTES | evaluation_routes | usage_routes | library_routes


def test_session_and_tenant_security_are_documented_without_alternatives():
    schemes = contract["components"]["securitySchemes"]
    assert schemes["sessionCookie"]["in"] == "cookie"
    assert schemes["sessionCookie"]["name"] == "tokenAdmin"
    assert contract["security"] == [{"sessionCookie": []}]

    for path, path_item in contract["paths"].items():
        for method, operation in path_item.items():
            if method not in {"get", "post", "delete"}:
                continue
            normalized = (normalize_path(path), method)
            parameters = operation_parameters(operation)
            selector = parameters[("header", "x-tenant-id")]
            assert selector["required"] is True
            assert selector["schema"]["pattern"] == r"^[a-fA-F0-9]{24}$"
            if normalized in MUTATIONS:
                assert parameters[("header", "origin")]["required"] is True
                assert operation["security"] == [{"sessionCookie": [], "csrfToken": []}]
            else:
                assert ("header", "origin") not in parameters
                assert "security" not in operation or all(
                    "csrfToken" not in requirement
                    for requirement in operation["security"]
                )


def test_routes_document_auth_failure_statuses_and_course_object_id():
    course = contract["paths"]["/courses/{courseId}/chat"]["post"]
    course_id = next(
        parameter
        for parameter in course["parameters"]
        if parameter.get("name") == "courseId"
    )
    assert course_id["schema"]["pattern"] == r"^[a-fA-F0-9]{24}$"

    for path_item in contract["paths"].values():
        for method, operation in path_item.items():
            if method not in {"get", "post", "delete"}:
                continue
            assert FAILURE_STATUSES <= set(operation["responses"])
    assert (
        "404"
        in contract["paths"]["/conversations/{conversationId}"]["get"]["responses"]
    )
    assert (
        "404"
        in contract["paths"]["/messages/{messageId}/feedback"]["post"]["responses"]
    )


def test_personal_chat_is_preserved_as_fail_closed_and_legacy_feedback_matches_runtime():
    personal = contract["paths"]["/personal-documents/chat"]["post"]
    assert "403 FORBIDDEN" in personal["description"]
    assert (
        personal["requestBody"]["content"]["application/json"]["schema"]["$ref"]
        == "#/components/schemas/PersonalChatRequest"
    )
    assert (
        personal["responses"]["200"]["content"]["application/json"]["schema"]["$ref"]
        == "#/components/schemas/ChatResponse"
    )

    legacy = contract["paths"]["/feedback"]["post"]
    assert legacy["requestBody"]["required"] is True
    assert (
        legacy["requestBody"]["content"]["application/json"]["schema"]["$ref"]
        == "#/components/schemas/LegacyFeedbackRequest"
    )
    assert (
        legacy["responses"]["200"]["content"]["application/json"]["schema"]["$ref"]
        == "#/components/schemas/FeedbackEnvelope"
    )
    schema = contract["components"]["schemas"]["LegacyFeedbackRequest"]
    assert schema["required"] == ["rating"]
    assert set(schema["properties"]) == {
        "message_id",
        "rating",
        "comment",
        "reason",
        "shareForReview",
    }
    runtime_schemas = app.openapi()["components"]["schemas"]
    assert "FeedbackCreateRequest" in runtime_schemas
    assert set(runtime_schemas["FeedbackCreateRequest"]["properties"]) >= {
        "message_id",
        "rating",
        "comment",
        "reason",
    }


def test_quota_429_documents_the_runtime_error_code_and_retry_after():
    from app.core.exceptions import QuotaExceededException

    too_many = contract["components"]["responses"]["TooManyRequests"]
    assert QuotaExceededException.status_code == 429
    assert QuotaExceededException.error_code in too_many["description"]
    assert "Retry-After" in too_many["headers"]
    example = too_many["content"]["application/json"]["example"]
    assert example["successful"] is False and example["data"] is None
    assert example["error"]["errorCode"] == QuotaExceededException.error_code
    assert set(example["error"]) >= {"errorCode", "errorMessage", "fieldErrors"}
    chat = contract["paths"]["/courses/{courseId}/chat"]["post"]["responses"]
    assert chat["429"]["$ref"].endswith("/TooManyRequests")
