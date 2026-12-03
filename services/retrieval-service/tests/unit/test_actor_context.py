import pytest

from app.core.actor_context import ActorContextClaims, UnavailableActorContextVerifier
from app.core.errors import ActorVerificationUnavailableError


def test_default_actor_verifier_is_not_available():
    assert UnavailableActorContextVerifier().is_available is False


@pytest.mark.asyncio
async def test_default_actor_verifier_never_trusts_plain_claims():
    verifier = UnavailableActorContextVerifier()
    claims = ActorContextClaims(
        tenant_id="forged-tenant",
        course_id="forged-course",
        actor_user_id="forged-user",
        action="chat:ask",
    )
    with pytest.raises(ActorVerificationUnavailableError):
        await verifier.verify(claims)
