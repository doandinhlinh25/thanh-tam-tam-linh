"""Typed boundary for a Document-owned, current exact-source check.

Document owns publication state; Chat supplies exact source identities only.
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
    chunk_id: str = ""
    page_from: int = 0
    page_to: int = 0
    index_version: str = ""
    text_sha256: str = ""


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
