"""Versioned, CPU-only BGE cross-encoder with a fine-tuned output projection."""

import hashlib
import json
import math
from collections.abc import Sequence
from pathlib import Path

from app.retrieval.reranker import CrossEncoderReranker

BASE = "BAAI/bge-reranker-v2-m3"
REVISION = "953dc6f6f85a1b2dbfca4c34a2796e7dde08d41e"
BASE_SHA = "d9e3e081faff1eefb84019509b2f5558fd74c1a05a2c7db22f74174fcedb5286"
WIDTH = 1024
MAX_LENGTH = 512
BATCH = 4
FORMAT = "bge-c-projection-v1"


def read_head(path: Path, expected_sha: str) -> dict:
    """Authenticate checkpoint bytes and validate shape before loading ML dependencies."""
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != expected_sha:
        raise ValueError("Checkpoint digest mismatch")
    payload = json.loads(raw)
    weights = payload["weights"]
    if (
        payload["format"] != FORMAT
        or payload["base"] != BASE
        or payload["revision"] != REVISION
        or not isinstance(weights, list)
        or len(weights) != WIDTH
        or not all(type(x) in (float, int) and math.isfinite(x) for x in weights)
    ):
        raise ValueError("Invalid projection")
    return payload


class Encoder:
    """Extract the exact frozen input to XLM-R's final linear layer."""

    def __init__(self, path: Path):
        import torch
        from transformers import AutoModelForSequenceClassification, AutoTokenizer

        with (path / "model.safetensors").open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != BASE_SHA:
                raise ValueError("Expected the pinned BGE safetensors")
        self.tokenizer = AutoTokenizer.from_pretrained(path, local_files_only=True)
        self.model = (
            AutoModelForSequenceClassification.from_pretrained(
                path, local_files_only=True, use_safetensors=True, dtype=torch.float32
            )
            .eval()
            .requires_grad_(False)
        )
        self.head = self.model.classifier.out_proj

    def features(self, pairs: Sequence[tuple[str, str]]):
        """Compute one CLS representation per ordered query and document pair."""
        import torch

        with torch.no_grad():
            return torch.cat(
                [self._batch(pairs[i : i + BATCH]) for i in range(0, len(pairs), BATCH)]
            )

    def _batch(self, pairs):
        import torch

        q, d = zip(*pairs, strict=True)
        batch = self.tokenizer(
            list(q),
            list(d),
            padding=True,
            truncation=True,
            max_length=MAX_LENGTH,
            return_tensors="pt",
        )
        cls = self.model.roberta(**batch).last_hidden_state[:, 0, :]
        return torch.tanh(self.model.classifier.dense(cls))


class TunedScorer:
    """Apply the verified C weights to the same frozen features as B."""

    def __init__(self, base: Path, checkpoint: Path, digest: str):
        self.base = base
        self.weights = read_head(checkpoint, digest)["weights"]
        self.encoder = None
        self.threads = None

    def load(self):
        """Load the local encoder once on the owning worker."""
        if self.encoder is None:
            import torch

            if self.threads:
                torch.set_num_threads(self.threads)
            self.encoder = Encoder(self.base)

    def score(self, query: str, passages: Sequence[str]) -> Sequence[float]:
        """Return logits without modifying the source passages."""
        self.load()
        features = self.encoder.features([(query, text) for text in passages])
        return self.project(features)

    def project(self, features) -> list[float]:
        """Score a frozen feature matrix, also used in paired offline evaluation."""
        import torch

        return (
            features @ torch.tensor(self.weights, dtype=features.dtype)
            + self.encoder.head.bias.item()
        ).tolist()


def build_tuned(settings, *, preload=False) -> CrossEncoderReranker | None:
    """Build C only when enabled, with its own checkpoint identity and execution budget."""
    if not settings.retrieval_c_enabled:
        return None
    scorer = TunedScorer(
        Path(settings.retrieval_c_base),
        Path(settings.retrieval_c_checkpoint),
        settings.retrieval_c_sha256,
    )
    scorer.threads = settings.retrieval_c_threads
    if preload:
        scorer.load()
    return CrossEncoderReranker(
        scorer,
        version=f"{FORMAT}-{settings.retrieval_c_sha256[:16]}",
        timeout_seconds=settings.retrieval_reranker_timeout_seconds,
        max_candidates=settings.retrieval_reranker_max_candidates,
    )
