"""Bounded, current-scope exports with formula-safe CSV cells."""

import csv
import io
import json

from fastapi.encoders import jsonable_encoder

from app.core.exceptions import ValidationException


def csv_cell(value):
    text = "" if value is None else str(value)
    if text.startswith(("\t", "\r", "\n")) or text.lstrip().startswith(
        ("=", "+", "-", "@")
    ):
        return "'" + text
    return text


def export_run(run: dict, format: str) -> bytes:
    if format == "json":
        body = json.dumps(
            jsonable_encoder(run), ensure_ascii=False, allow_nan=False
        ).encode("utf-8")
    elif format == "csv":
        stream = io.StringIO(newline="")
        writer = csv.writer(stream, quoting=csv.QUOTE_ALL)
        writer.writerow(
            [
                "questionId",
                "question",
                "referenceAnswer",
                "expectedEvidence",
                "answerable",
                "status",
                "answer",
                "recall",
                "answerQualityTokenF1",
                "citationAccuracy",
                "refusalAccuracy",
                "errorCode",
                "metricReasons",
                "runId",
                "runStatus",
                "setRevision",
                "metricVersion",
                "actualSources",
                "expectedSources",
            ]
        )
        for case in run["cases"]:
            q = case["question"]
            metrics = case.get("metrics", {})
            values = metrics.get("values", {})
            writer.writerow(
                [
                    csv_cell(value)
                    for value in [
                        q["id"],
                        q["question"],
                        q["referenceAnswer"],
                        q["evidence"],
                        q["answerable"],
                        case["status"],
                        case.get("answer"),
                        *[
                            values.get(k)
                            for k in (
                                "recall",
                                "answerQuality",
                                "citationAccuracy",
                                "refusalAccuracy",
                            )
                        ],
                        case.get("errorCode"),
                        json.dumps(metrics.get("reasons", {}), ensure_ascii=False),
                        run["id"],
                        run.get("status"),
                        run.get("setRevision"),
                        run.get("summary", {}).get("metricVersion"),
                        json.dumps(case.get("citations", []), ensure_ascii=False),
                        json.dumps(q.get("expectedSources", []), ensure_ascii=False),
                    ]
                ]
            )
        body = stream.getvalue().encode("utf-8-sig")
    else:
        raise ValidationException("Export format must be csv or json")
    if len(body) > 4 * 1024 * 1024:
        raise ValidationException("Evaluation export exceeds its bounded contract")
    return body
