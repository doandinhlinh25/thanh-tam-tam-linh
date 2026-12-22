"""CLI: python -m evaluation.reranking.cli --dataset DIR --output-dir DIR [options].

Requires the optional ``reranker`` extra and access to the model weights.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from app.retrieval.reranker import CrossEncoderPairScorer, CrossEncoderReranker, RerankerError
from evaluation.reranking.ab import render_markdown, run_ab_sync
from evaluation.runner.executor import EXPECTED_DATASET_FINGERPRINT


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Offline Variant A vs B reranker comparison.")
    parser.add_argument("--dataset", required=True, type=Path)
    parser.add_argument("--output-dir", required=True, type=Path)
    parser.add_argument("--split", default="test")
    parser.add_argument("--seed", default=42, type=int)
    parser.add_argument("--candidate-k", default=20, type=int)
    parser.add_argument("--final-k", default=8, type=int)
    parser.add_argument("--model-id", default="BAAI/bge-reranker-v2-m3")
    parser.add_argument("--model-revision", default=None)
    parser.add_argument("--reranker-version", default="rerank-b-baseline-v1")
    parser.add_argument("--timeout-seconds", default=60.0, type=float)
    parser.add_argument("--max-length", default=512, type=int)
    parser.add_argument("--batch-size", default=16, type=int)
    parser.add_argument("--device", default=None)
    parser.add_argument(
        "--expected-dataset-fingerprint",
        default=EXPECTED_DATASET_FINGERPRINT,
        help="frozen dataset to accept; defaults to synthetic-se v0.1",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    if args.output_dir.exists():
        print("output directory already exists; choose a new one", file=sys.stderr)
        return 2
    scorer = CrossEncoderPairScorer(
        args.model_id,
        revision=args.model_revision,
        max_length=args.max_length,
        batch_size=args.batch_size,
        device=args.device,
    )
    reranker = CrossEncoderReranker(
        scorer,
        version=args.reranker_version,
        timeout_seconds=args.timeout_seconds,
        max_candidates=args.candidate_k,
    )
    try:
        scorer.load()
        report = run_ab_sync(
            args.dataset,
            reranker,
            split=args.split,
            seed=args.seed,
            candidate_k=args.candidate_k,
            final_k=args.final_k,
            expected_dataset_fingerprint=args.expected_dataset_fingerprint,
        )
    except RerankerError as exc:
        print(f"reranker failure: {exc.code}", file=sys.stderr)
        return 1
    except ValueError as exc:
        print(f"invalid evaluation request: {type(exc).__name__}", file=sys.stderr)
        return 2
    finally:
        reranker.close()
    data = report.to_dict()
    data["config"]["model_id"] = args.model_id
    data["config"]["model_revision"] = args.model_revision
    args.output_dir.mkdir(parents=True)
    (args.output_dir / "report.json").write_text(
        json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    (args.output_dir / "report.md").write_text(render_markdown(report), encoding="utf-8")
    print(render_markdown(report))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
