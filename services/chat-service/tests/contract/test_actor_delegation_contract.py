import hashlib
from pathlib import Path

import yaml


def test_actor_contract_is_pinned_and_proof_addendum_is_non_active():
    root = Path(__file__).resolve().parents[4] / "contracts/openapi"
    # Pin existing Actor/Session 1.0.1; normalize Windows checkout EOL without changing its contract.
    actor = (root / "actor-delegation.v1.yaml").read_bytes().replace(b"\r\n", b"\n")
    assert (
        hashlib.sha256(actor).hexdigest()
        == "e2d673338f7363422db55b295582304b5abd1cfeac9a785a60a901437154c7f8"
    )
    contract = yaml.safe_load((root / "chat-retrieval-actor-proof.v1.yaml").read_text())
    assert contract["info"]["version"].endswith("proposed")
    assert (
        contract["paths"]["/internal/v1/retrieval/search"]["post"][
            "x-owner-acceptance-required"
        ]
        is True
    )
