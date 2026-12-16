"""Feedback domain entity."""

from dataclasses import dataclass
from datetime import datetime

# Feedback reason a student sends when an answer cites the wrong source.
WRONG_SOURCE_REASON = "wrong_source"


def needs_review(rating: str | int, reason: str | None) -> bool:
    """Negative wrong-source feedback is queued for lecturer review."""
    return (
        str(rating) == "negative"
        and isinstance(reason, str)
        and reason.strip().lower() == WRONG_SOURCE_REASON
    )


@dataclass
class Feedback:
    id: str
    message_id: str
    user_id: str
    rating: str | int
    comment: str | None = None
    reason: str | None = None
    tenant_id: str | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None
    share_for_review: bool | None = None
