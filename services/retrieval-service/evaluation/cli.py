from __future__ import annotations

import argparse
import sys
from pathlib import Path

from evaluation.dataset.loader import DatasetLoadError
from evaluation.dataset.validator import DatasetValidationError
from evaluation.runner.config import RunConfig
from evaluation.runner.executor import EXPECTED_DATASET_FINGERPRINT, run_evaluation
from evaluation.runner.identity import source_manifest
from evaluation.runner.reporting import publish_run_artifacts, validate_output_directory


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Run offline synthetic Retrieval evaluation.")
    commands = parser.add_subparsers(dest="command", required=True)
    run = commands.add_parser("run", help="execute one offline evaluation experiment")
    run.add_argument("--dataset", required=True, type=Path)
    run.add_argument("--output-dir", required=True, type=Path)
    run.add_argument("--mode", default="synthetic")
    run.add_argument("--profile", default="seeded_eligible")
    run.add_argument("--seed", default=42, type=int)
    run.add_argument("--split", default="all")
    run.add_argument("--candidate-k", default=20, type=int)
    run.add_argument("--final-k", default=8, type=int)
    run.add_argument("--suite", default="combined")
    run.add_argument("--pipeline-profile", default="dense_a_prefix")
    run.add_argument("--expected-dataset-fingerprint", default=EXPECTED_DATASET_FINGERPRINT)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    service_root = Path(__file__).resolve().parents[1]
    repository_root = service_root.parents[1]
    dataset = args.dataset if args.dataset.is_absolute() else (Path.cwd() / args.dataset)
    try:
        config = RunConfig(
            mode=args.mode,
            source_profile=args.profile,
            seed=args.seed,
            split=args.split,
            candidate_k=args.candidate_k,
            final_k=args.final_k,
            suite=args.suite,
            pipeline_profile=args.pipeline_profile,
        )
        validate_output_directory(args.output_dir, repository_root, dataset)
        before_files, before_fingerprint = source_manifest(service_root)
        result = run_evaluation(
            dataset,
            config,
            expected_dataset_fingerprint=args.expected_dataset_fingerprint,
        )
        after_files, after_fingerprint = source_manifest(service_root)
        if (
            before_fingerprint != result.source_fingerprint
            or after_fingerprint != result.source_fingerprint
        ):
            raise RuntimeError("source changed during evaluation")
        destination = publish_run_artifacts(
            result,
            args.output_dir,
            repository_root=repository_root,
            dataset_dir=dataset,
            source_files=after_files,
        )
    except (ValueError, FileExistsError, DatasetLoadError, DatasetValidationError) as exc:
        # Error classes are sanitized by their public contracts; do not echo input payloads.
        print(f"invalid evaluation request: {type(exc).__name__}", file=sys.stderr)
        return 2
    except Exception:
        print("evaluation framework failure; no complete run was published", file=sys.stderr)
        return 1
    print(f"Evaluation run complete: {destination}")
    print(f"Experiment fingerprint: {result.experiment_fingerprint}")
    print(f"Cases executed: {len(result.results)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
