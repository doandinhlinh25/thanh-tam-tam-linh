import pytest

from app.core.actor_delegation import (
    ActorDelegationValueError,
    OpaqueActorDelegation,
    ServiceBearerCredential,
    normalize_object_id,
)

REF = "ad1_" + "A" * 43


@pytest.mark.parametrize(
    "value, expected",
    [
        ("507F1F77BCF86CD799439011", "507f1f77bcf86cd799439011"),
        ("507f1f77bcf86cd799439011", "507f1f77bcf86cd799439011"),
    ],
)
def test_object_id_is_ascii_hex_and_normalized(value, expected):
    assert normalize_object_id(value) == expected


@pytest.mark.parametrize(
    "value",
    [
        "",
        " 507f1f77bcf86cd799439011",
        "507f1f77bcf86cd799439011 ",
        "507f1f77bcf86cd79943901",
        "507f1f77bcf86cd79943901g",
        "507f1f77bcf86cd79943901\n",
        1,
        True,
        b"507f1f77bcf86cd799439011",
        None,
        "５０７f1f77bcf86cd799439011",
    ],
)
def test_invalid_object_id_is_rejected_without_coercion(value):
    with pytest.raises(ActorDelegationValueError):
        normalize_object_id(value)


def test_opaque_reference_preserves_value_and_redacts_repr_and_string():
    ref = OpaqueActorDelegation(REF)
    assert ref.reveal_for_header() == REF
    assert REF not in repr(ref)
    assert REF not in str(ref)


@pytest.mark.parametrize(
    "value",
    [
        "",
        "ad2_" + "A" * 43,
        "ad1_" + "A" * 42,
        "ad1_" + "A" * 43 + "=",
        " ad1_" + "A" * 43,
        "ad1_" + "A" * 42 + ",A",
        "ad1_" + "A" * 42 + "\r",
        "ad1_" + "A" * 42 + "é",
        None,
        12,
    ],
)
def test_invalid_opaque_reference_is_rejected(value):
    with pytest.raises(ActorDelegationValueError):
        OpaqueActorDelegation(value)


def test_credential_is_token68_minimum_length_and_secret_safe():
    token = "S" * 40
    credential = ServiceBearerCredential(token)
    assert credential.reveal_for_header() == token
    assert token not in repr(credential)
    assert token not in str(credential)


@pytest.mark.parametrize("value", ["", " " * 40, "x" * 31, "x" * 32 + "\n", "x" * 32 + " é", 42])
def test_invalid_credential_is_rejected(value):
    with pytest.raises(ActorDelegationValueError):
        ServiceBearerCredential(value)
