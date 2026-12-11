"""Explicit, deterministic metrics on live observations; no LLM-as-judge claims."""

import re
import unicodedata
from collections import Counter

METRIC_VERSION = "evaluation-live-v1"


def token_f1(reference: str, actual: str) -> float | None:
    def tokens(text):
        return Counter(
            re.findall(r"\w+", unicodedata.normalize("NFKC", text).casefold())
        )

    expected, answer = tokens(reference), tokens(re.sub(r"\[\d+\]", "", actual))
    if not expected:
        return None
    if not answer:
        return 0.0
    overlap = sum((expected & answer).values())
    return round(200.0 * overlap / (sum(expected.values()) + sum(answer.values())), 4)


def score_case(question: dict, observation: dict) -> dict:
    metrics = {
        key: None
        for key in ("recall", "answerQuality", "citationAccuracy", "refusalAccuracy")
    }
    reasons = {}
    if observation["status"] not in {"answered", "insufficient_evidence"}:
        return {
            "values": metrics,
            "reasons": {key: "technical_error" for key in metrics},
        }
    refused = observation["status"] == "insufficient_evidence"
    metrics["refusalAccuracy"] = 100.0 if refused != question["answerable"] else 0.0
    if question["answerable"]:
        metrics["answerQuality"] = (
            0.0
            if refused
            else token_f1(question["referenceAnswer"], observation["answer"])
        )
        if metrics["answerQuality"] is None:
            reasons["answerQuality"] = "reference_has_no_tokens"
    else:
        reasons["answerQuality"] = "reference_f1_not_applicable_to_refusal"
    expected = question.get("expectedSources", [])

    def matches(source, label):
        return source.get("documentId") == label["documentId"] and (
            not label.get("chunkId") or source.get("chunkId") == label["chunkId"]
        )

    if expected:
        unique = {(s["documentId"], s.get("chunkId")) for s in expected}
        labels = [{"documentId": doc, "chunkId": chunk} for doc, chunk in unique]
        metrics["recall"] = round(
            100.0
            * sum(
                any(matches(s, label) for s in observation["retrievedSources"])
                for label in labels
            )
            / len(labels),
            4,
        )
        cited = observation["citations"]
        if cited:
            metrics["citationAccuracy"] = round(
                100.0
                * sum(any(matches(s, label) for label in labels) for s in cited)
                / len(cited),
                4,
            )
        else:
            reasons["citationAccuracy"] = "no_citations"
    else:
        reasons.update(
            recall="expected_sources_not_labeled",
            citationAccuracy="expected_sources_not_labeled",
        )
    return {"values": metrics, "reasons": reasons}


def summarize(cases: list[dict]) -> dict:
    finished = [case for case in cases if case["status"] != "pending"]
    result = {
        "metricVersion": METRIC_VERSION,
        "answerQualityMethod": "reference_token_f1",
        "recallMethod": "expected_source_recall_at_returned_k",
        "total": len(cases),
        "completed": len(finished),
        "technicalErrors": sum(c["status"] == "error" for c in finished),
        "measured": {},
        "values": {},
    }
    for key in ("recall", "answerQuality", "citationAccuracy", "refusalAccuracy"):
        values = [
            c["metrics"]["values"][key]
            for c in finished
            if c.get("metrics", {}).get("values", {}).get(key) is not None
        ]
        result["measured"][key] = len(values)
        result["values"][key] = round(sum(values) / len(values), 4) if values else None
    return result
