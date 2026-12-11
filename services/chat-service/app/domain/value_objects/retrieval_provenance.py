"""Safe, durable metadata describing a canonical Retrieval batch."""

from dataclasses import asdict, dataclass
from typing import Any


@dataclass(frozen=True)
class RetrievalProvenance:
    pipeline_variant: str
    retriever_version: str
    index_version: str
    embedding_model_version: str
    scope: str = "course_only"
    action: str = "chat:ask"

    def to_dict(self) -> dict[str, str]:
        return asdict(self)

    @classmethod
    def from_dict(cls, value: dict[str, Any] | None) -> "RetrievalProvenance | None":
        if not value:
            return None
        try:
            return cls(
                **{
                    key: str(value[key])
                    for key in (
                        "pipeline_variant",
                        "retriever_version",
                        "index_version",
                        "embedding_model_version",
                    )
                },
                scope=str(value.get("scope", "course_only")),
                action=str(value.get("action", "chat:ask")),
            )
        except (KeyError, TypeError, ValueError):
            return None
