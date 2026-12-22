"""Training boundary and checkpoint checks requiring no ML packages."""

import hashlib
import json

import pytest

from app.retrieval.tuned import BASE, FORMAT, REVISION, WIDTH, read_head
from evaluation.reranking.train_c import DATA, load_pairs


def test_train_is_separate_from_frozen_evaluation():
    """Never reuse a held-out query or passage as a training example."""
    dataset = DATA.parents[1] / "datasets" / "synthetic-se-v0.2"
    pairs = load_pairs()
    assert len(pairs) == 32
    for filename, field, index in (("queries", "query", 0), ("corpus", "text", 1)):
        held_out = {
            json.loads(line)[field].casefold()
            for line in (dataset / f"{filename}.jsonl").read_text(encoding="utf-8").splitlines()
        }
        assert not held_out.intersection(pair[index].casefold() for pair in pairs)


def test_invalid_training_pairs(tmp_path):
    """Reject a negative identical to its positive passage."""
    path = tmp_path / "pairs.json"
    path.write_text('[["question","same","same"]]')
    with pytest.raises(ValueError):
        load_pairs(path)


def test_checkpoint_digest_and_model_identity(tmp_path):
    """Accept a complete projection only for the pinned encoder."""
    path = tmp_path / "projection.json"
    payload = dict(format=FORMAT, base=BASE, revision=REVISION, weights=[0.1] * WIDTH)
    path.write_bytes(json.dumps(payload).encode())
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    assert read_head(path, digest) == payload
    with pytest.raises(ValueError):
        read_head(path, "bad")
    for change in ({"revision": "wrong"}, {"weights": []}, {"weights": [float("nan")] * WIDTH}):
        path.write_bytes(json.dumps(payload | change).encode())
        with pytest.raises(ValueError):
            read_head(path, hashlib.sha256(path.read_bytes()).hexdigest())


def test_pairwise_optimization_improves_margin():
    """Exercise the optimizer when the optional training environment is installed."""
    torch = pytest.importorskip("torch")
    from evaluation.reranking.train_c import optimize

    weights, before, after = optimize(torch.tensor([[1.0, 0.0], [0.0, 1.0]]), torch.zeros(2))
    assert weights[0] > weights[1] and before > after
