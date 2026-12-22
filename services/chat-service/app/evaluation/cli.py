"""CLI: ``python -m app.evaluation.cli run ...``.

Exit codes: 0 success, 2 usage/dataset/config error, 3 report publication error,
4 run aborted because the request/token budget was reached (partial report
published), 5 variant not run (for example B/C without a reranker; report
published).
"""

from __future__ import annotations

import argparse
import asyncio
import json
import subprocess
import sys
from pathlib import Path

from app.evaluation.config import MODES, SPLIT_CHOICES, VARIANTS, EvalRunConfig
from app.evaluation.dataset import DEFAULT_DATASET_DIR, DatasetError, load_dataset
from app.evaluation.metrics.faithfulness import load_labels_csv
from app.evaluation.observation import Observation
from app.evaluation.report import (
    LABEL_SOURCES,
    ReportError,
    publish_report,
    publish_scores,
)
from app.evaluation.runner import RUN_ABORTED_BUDGET, RUN_NOT_RUN, run_evaluation
from app.evaluation.score_table import export_pairs, load_score_table


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m app.evaluation.cli",
        description="Chat RAG evaluation runner (synthetic dataset).",
    )
    sub = parser.add_subparsers(dest="command", required=True)
    run = sub.add_parser("run", help="run a variant and publish a report")
    run.add_argument("--dataset", type=Path, default=DEFAULT_DATASET_DIR)
    run.add_argument("--variant", choices=sorted(VARIANTS), default="A")
    run.add_argument("--mode", choices=MODES, default="offline")
    run.add_argument("--split", choices=SPLIT_CHOICES, default="test")
    run.add_argument("--seed", type=int, default=42)
    run.add_argument(
        "--output",
        type=Path,
        required=True,
        help="new absolute directory; existing paths are never overwritten",
    )
    run.add_argument(
        "--labels",
        type=Path,
        default=None,
        help="CSV of human faithfulness labels (case_id,claims_supported,claims_total)",
    )
    run.add_argument(
        "--resume-from",
        type=Path,
        default=None,
        help="observations.jsonl of an earlier run; finished cases are not re-run",
    )
    run.add_argument(
        "--reranker-scores",
        type=Path,
        default=None,
        help="B/C: reranker scores computed by Retrieval for the exported pairs",
    )
    run.add_argument("--requests-per-minute", type=int, default=8)
    run.add_argument("--max-requests", type=int, default=120)
    run.add_argument("--max-total-tokens", type=int, default=200_000)

    pairs = sub.add_parser(
        "export-pairs",
        help="write the question/passage pairs Retrieval must score for B and C",
    )
    pairs.add_argument("--dataset", type=Path, default=DEFAULT_DATASET_DIR)
    pairs.add_argument("--output", type=Path, required=True)

    score = sub.add_parser(
        "score",
        help="re-score an earlier run's observations with faithfulness labels",
    )
    score.add_argument("--observations", type=Path, required=True)
    score.add_argument("--labels", type=Path, required=True)
    score.add_argument(
        "--label-source",
        choices=LABEL_SOURCES,
        required=True,
        help="who produced the labels: a person, or an AI reviewer (proposed)",
    )
    score.add_argument(
        "--output",
        type=Path,
        required=True,
        help="new absolute directory; existing paths are never overwritten",
    )
    return parser


def _git_sha(start: Path) -> str:
    try:
        completed = subprocess.run(
            ["git", "rev-parse", "HEAD"],
            cwd=start,
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        return completed.stdout.strip() or "unknown"
    except (OSError, subprocess.SubprocessError):
        return "unknown"


def _load_completed(path: Path) -> dict[str, Observation]:
    completed: dict[str, Observation] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.strip():
            observation = Observation.from_dict(json.loads(line))
            completed[observation.case_id] = observation
    return completed


def _real_provider():
    from app.ai.llm.factory import LLMFactory
    from app.core.config import Settings, secret_value

    settings = Settings()
    if (
        not secret_value(settings.LLM_API_KEY).strip()
        or not (settings.LLM_MODEL or "").strip()
    ):
        raise ValueError("llm mode needs LLM_API_KEY and LLM_MODEL (set them in .env)")
    return LLMFactory.get_provider(settings), settings.LLM_MODEL


def _score(args: argparse.Namespace) -> int:
    try:
        observations_bytes = args.observations.read_bytes()
        labels_bytes = args.labels.read_bytes()
        observations = [
            Observation.from_dict(json.loads(line))
            for line in observations_bytes.decode("utf-8").splitlines()
            if line.strip()
        ]
        labels = load_labels_csv(args.labels)
    except (ValueError, KeyError, TypeError, OSError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    try:
        published = publish_scores(
            observations,
            labels,
            args.output,
            observations_bytes=observations_bytes,
            labels_bytes=labels_bytes,
            label_source=args.label_source,
            git_sha=_git_sha(Path(__file__).resolve().parent),
        )
    except ReportError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 3
    print(
        f"label_source={args.label_source} cases={len(observations)} report={published}"
    )
    if args.label_source != "human":
        print(
            "note: AI-proposed labels; faithfulness is not an accepted benchmark result",
            file=sys.stderr,
        )
    return 0


def _export_pairs(args: argparse.Namespace) -> int:
    try:
        data = export_pairs(load_dataset(args.dataset))
        with args.output.open("x", encoding="utf-8") as stream:
            json.dump(data, stream, ensure_ascii=False, indent=2)
            stream.write("\n")
    except (ValueError, DatasetError, OSError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    print(f"pairs={len(data['pairs'])} output={args.output}")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    if args.command == "score":
        return _score(args)
    if args.command == "export-pairs":
        return _export_pairs(args)
    try:
        config = EvalRunConfig(
            variant=args.variant,
            mode=args.mode,
            split=args.split,
            seed=args.seed,
            requests_per_minute=args.requests_per_minute,
            max_requests=args.max_requests,
            max_total_tokens=args.max_total_tokens,
        )
        dataset = load_dataset(args.dataset)
        provider = None
        if config.mode == "llm":
            provider, _model = _real_provider()
        completed = _load_completed(args.resume_from) if args.resume_from else None
        labels = load_labels_csv(args.labels) if args.labels else None
        reranker = None
        if args.reranker_scores is not None:
            if config.variant_config.reranker is None:
                raise ValueError("--reranker-scores applies to variants B and C only")
            reranker = load_score_table(
                args.reranker_scores,
                config.variant_config.reranker,
                dataset.fingerprint,
            )
    except (ValueError, DatasetError, OSError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    result = asyncio.run(
        run_evaluation(
            dataset,
            config,
            llm_provider=provider,
            reranker=reranker,
            completed=completed,
        )
    )
    try:
        published = publish_report(
            result,
            args.output,
            dataset_manifest=dataset.manifest,
            questions={case.case_id: case.question for case in dataset.cases},
            git_sha=_git_sha(Path(__file__).resolve().parent),
            labels=labels,
        )
    except ReportError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 3

    print(
        f"variant={config.variant} mode={config.mode} split={config.split} "
        f"status={result.run_status} cases={len(result.observations)} report={published}"
    )
    if result.run_status == RUN_ABORTED_BUDGET:
        print(
            f"warning: aborted: {result.status_reason}; partial report published",
            file=sys.stderr,
        )
        return 4
    if result.run_status == RUN_NOT_RUN:
        print(f"note: variant not run: {result.status_reason}", file=sys.stderr)
        return 5
    return 0


if __name__ == "__main__":
    sys.exit(main())
