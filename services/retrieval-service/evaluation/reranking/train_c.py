"""Train a BGE projection on independent synthetic pairs, without loading any test data."""

import argparse
import hashlib
import json
from pathlib import Path

from app.retrieval.tuned import BASE, FORMAT, REVISION, Encoder

DATA = Path(__file__).with_name("train_c.json")
SEED = 42
STEPS = 60
RATE = 0.003
REGULARIZATION = 0.01
THREADS = 4
TRIPLE_SIZE = 3


def load_pairs(path: Path = DATA) -> list[tuple[str, str]]:
    """Validate the dedicated training fixture and interleave positives and negatives."""
    rows = json.loads(path.read_text(encoding="utf-8"))
    if not rows or not all(
        isinstance(row, list)
        and len(row) == TRIPLE_SIZE
        and all(isinstance(x, str) and x.strip() for x in row)
        and row[1] != row[2]
        for row in rows
    ):
        raise ValueError("Expected query, positive and negative triples")
    if len({row[0] for row in rows}) != len(rows):
        raise ValueError("Duplicate training question")
    return [(q, text) for q, positive, negative in rows for text in (positive, negative)]


def optimize(features, initial):
    """Minimize pairwise logistic loss with an L2 penalty toward the pretrained head."""
    import torch

    delta = features[::2] - features[1::2]
    weights = initial.detach().clone().requires_grad_()
    optimizer = torch.optim.Adam([weights], lr=RATE)

    def objective():
        return (
            torch.nn.functional.softplus(-(delta @ weights)).mean()
            + REGULARIZATION * (weights - initial).square().sum()
        )

    before = objective().item()
    for _ in range(STEPS):
        optimizer.zero_grad()
        objective().backward()
        optimizer.step()
    after = objective().item()
    if not after < before:
        raise ValueError("Training did not reduce the objective")
    return weights.detach().tolist(), before, after


def train(base: Path, output: Path):
    """Save only the adapted layer, provenance and objective, never the base model."""
    import torch

    torch.manual_seed(SEED)
    torch.set_num_threads(THREADS)
    torch.use_deterministic_algorithms(True)
    pairs = load_pairs()
    encoder = Encoder(base)
    features = encoder.features(pairs)
    weights, before, after = optimize(features, encoder.head.weight.flatten())
    training = json.dumps(pairs, ensure_ascii=False, separators=(",", ":")).encode()
    payload = dict(
        format=FORMAT,
        base=BASE,
        revision=REVISION,
        seed=SEED,
        steps=STEPS,
        lr=RATE,
        regularization=REGULARIZATION,
        pairs=len(pairs),
        train_sha256=hashlib.sha256(training).hexdigest(),
        before=before,
        after=after,
    )
    raw = json.dumps(dict(payload, weights=weights), sort_keys=True, allow_nan=False).encode()
    with output.open("xb") as stream:
        stream.write(raw)
    print(json.dumps(dict(payload, sha256=hashlib.sha256(raw).hexdigest())))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    train(args.base, args.output)
