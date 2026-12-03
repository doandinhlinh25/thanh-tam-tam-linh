import hashlib
from pathlib import Path

import yaml


def test_actor_contract_is_pinned_and_proof_addendum_is_non_active():
    root = Path(__file__).resolve().parents[4] / "contracts/openapi"
    actor = (root / "actor-delegation.v1.yaml").read_bytes()
    assert (
        hashlib.sha256(actor).hexdigest()
        == "8fe22b35664f59a60bde9b6ed624a41c67b8a867e4a32abcf5628a02e3a085d7"
    )
    contract = yaml.safe_load((root / "chat-retrieval-actor-proof.v1.yaml").read_text())
    assert contract["info"]["version"].endswith("proposed")
    assert (
        contract["paths"]["/internal/v1/retrieval/search"]["post"][
            "x-owner-acceptance-required"
        ]
        is True
    )
