"""Typed boundary for a Document-owned, current exact-source check.

This repository does not implement the external verification operation. Production
Chat must fail closed until an approved provider adapter is supplied.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Protocol

from app.domain.value_objects.tenant_context import TenantContext
from app.integrations.auth_actor_delegation.context import DelegationIssueContext


@dataclass(frozen=True)
class ExposedSourceRef:
    """Minimal identity tuple; source text is deliberately not passed."""

    document_id: str
    document_version: int
    evidence_id: str


class FinalAuthorityVerifier(Protocol):
    async def verify_current_sources(
        self,
        *,
        context: TenantContext,
        delegation_context: DelegationIssueContext,
        sources: Sequence[ExposedSourceRef],
        deadline: float,
    ) -> bool:
        """Verify current visibility for every exact source exposed to the LLM."""
