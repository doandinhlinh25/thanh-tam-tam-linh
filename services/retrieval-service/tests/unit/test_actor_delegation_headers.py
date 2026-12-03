import pytest

from app.core.actor_delegation import OpaqueActorDelegation
from app.core.actor_delegation_headers import extract_actor_delegation
from app.core.delegated_actor_context import ActorContextVerificationError, VerificationFailure

REFERENCE = "ad1_" + "Ab9_" * 10 + "Ab9"


@pytest.mark.parametrize(
    "name",
    [b"x-actor-delegation", b"X-Actor-Delegation", b"X-ACTOR-DELEGATION"],
)
def test_single_proof_header_is_case_insensitive_and_preserved(name):
    result = extract_actor_delegation([(name, REFERENCE.encode("ascii"))])
    assert isinstance(result, OpaqueActorDelegation)
    assert result.reveal_for_header() == REFERENCE


@pytest.mark.parametrize(
    "headers",
    [
        [],
        [(b"cookie", b"session=synthetic")],
        [(b"x-request-id", b"req-1")],
    ],
)
def test_missing_proof_is_typed(headers):
    with pytest.raises(ActorContextVerificationError) as caught:
        extract_actor_delegation(headers)
    assert caught.value.kind is VerificationFailure.MISSING_PROOF


@pytest.mark.parametrize(
    "headers",
    [
        [(b"x-actor-delegation", REFERENCE.encode()), (b"x-actor-delegation", REFERENCE.encode())],
        [
            (b"x-actor-delegation", REFERENCE.encode()),
            (b"X-Actor-Delegation", REFERENCE.lower().encode()),
        ],
        [(b"x-actor-delegation", REFERENCE.encode()), (b"X-ACTOR-DELEGATION", b"ad1_" + b"B" * 43)],
    ],
)
def test_any_duplicate_proof_is_ambiguous(headers):
    with pytest.raises(ActorContextVerificationError) as caught:
        extract_actor_delegation(headers)
    assert caught.value.kind is VerificationFailure.AMBIGUOUS_PROOF
    assert REFERENCE not in str(caught.value)
    assert REFERENCE not in repr(caught.value)


@pytest.mark.parametrize(
    "value",
    [
        b"",
        b" " + REFERENCE.encode(),
        REFERENCE.encode() + b" ",
        REFERENCE.encode() + b",ad1_" + b"B" * 43,
        REFERENCE.encode() + b"\r\n",
        b"ad2_" + b"A" * 43,
        b"ad1_" + b"A" * 42,
        b"ad1_" + b"A" * 42 + b"\xff",
    ],
)
def test_single_invalid_proof_is_rejected(value):
    with pytest.raises(ActorContextVerificationError) as caught:
        extract_actor_delegation([(b"x-actor-delegation", value)])
    assert caught.value.kind is VerificationFailure.INVALID_PROOF


def test_unrelated_headers_are_ignored_and_order_is_not_mutated():
    headers = [
        (b"x-request-id", b"req-1"),
        (b"accept", b"application/json"),
        (b"X-Actor-Delegation", REFERENCE.encode()),
    ]
    original = list(headers)
    result = extract_actor_delegation(headers)
    assert result.reveal_for_header() == REFERENCE
    assert headers == original


@pytest.mark.parametrize(
    "raw",
    [
        None,
        b"x-actor-delegation",
        "x-actor-delegation",
        iter([(b"x-actor-delegation", REFERENCE.encode())]),
        [None],
        [[b"x-actor-delegation", REFERENCE.encode()]],
        [(b"x-actor-delegation",)],
        [(b"x-actor-delegation", REFERENCE.encode(), b"extra")],
        [(b"\xff", b"unrelated")],
        [(b"", b"value")],
        [(b"accept", "not-bytes")],
    ],
)
def test_malformed_asgi_header_shapes_fail_closed(raw):
    with pytest.raises(ActorContextVerificationError) as caught:
        extract_actor_delegation(raw)
    assert caught.value.kind is VerificationFailure.INVALID_PROOF
