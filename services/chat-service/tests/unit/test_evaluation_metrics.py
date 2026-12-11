import csv
import io
import json

import pytest
from pydantic import ValidationError

from app.schemas.evaluation import QuestionInput
from app.services.evaluation_export import export_run
from app.services.evaluation_metrics import score_case, summarize, token_f1


def question(**values):
    return {
        "id": "evq-" + "a" * 32,
        "question": "Câu hỏi",
        "referenceAnswer": "Cần nộp bài đúng hạn.",
        "evidence": "Nguồn",
        "answerable": True,
        "expectedSources": [],
        **values,
    }


def test_metrics_distinguish_retrieved_candidates_from_citations_and_lexical_f1():
    q = question(
        expectedSources=[
            {"documentId": "doc1", "chunkId": "chunk1"},
            {"documentId": "doc2"},
        ]
    )
    observation = {
        "status": "answered",
        "answer": "Cần nộp bài đúng hạn. [1]",
        "retrievedSources": [
            {"documentId": "doc1", "chunkId": "chunk1"},
            {"documentId": "doc2", "chunkId": "chunk9"},
        ],
        "citations": [
            {"documentId": "doc1", "chunkId": "chunk1"},
            {"documentId": "wrong"},
        ],
    }
    values = score_case(q, observation)["values"]
    assert values == {
        "recall": 100.0,
        "answerQuality": 100.0,
        "citationAccuracy": 50.0,
        "refusalAccuracy": 100.0,
    }
    assert token_f1("a a b", "a b b") == pytest.approx(66.6667)
    assert token_f1("é", "e\u0301") == 100.0


def test_unlabeled_metrics_are_unknown_and_errors_not_refusals():
    q = question(answerable=False)
    correct = score_case(
        q,
        {
            "status": "insufficient_evidence",
            "answer": "",
            "citations": [],
            "retrievedSources": [],
        },
    )
    assert correct["values"]["refusalAccuracy"] == 100
    assert all(
        correct["values"][key] is None
        for key in ("recall", "answerQuality", "citationAccuracy")
    )
    failure = {"status": "error", "metrics": score_case(q, {"status": "error"})}
    summary = summarize([failure, {"status": "pending"}])
    assert summary["completed"] == 1 and summary["technicalErrors"] == 1
    assert all(v is None for v in summary["values"].values())


@pytest.mark.parametrize(
    "text",
    [
        "=HYPERLINK(1)",
        "+SUM(1)",
        "-1+1",
        "@cmd",
        "  =formula",
        "\tcommand",
        "\rcommand",
    ],
)
def test_csv_is_formula_safe_and_json_preserves_original(text):
    run = {
        "id": "run",
        "cases": [{"question": question(question=text), "status": "pending"}],
    }
    data = list(csv.reader(io.StringIO(export_run(run, "csv").decode("utf-8-sig"))))
    assert data[1][1] == "'" + text
    assert (
        json.loads(export_run(run, "json"))["cases"][0]["question"]["question"] == text
    )


def test_question_schema_rejects_spoofing_and_unbounded_input():
    with pytest.raises(ValidationError):
        QuestionInput(**question(actorId="spoof"))
    with pytest.raises(ValidationError):
        QuestionInput(**question(question="x" * 4001))
