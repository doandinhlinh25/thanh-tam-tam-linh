"""Owner-controlled conversation organization; never accept identity or scope."""

from typing import Annotated, Self

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

LibraryId = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{1,128}$")]


class ConversationLibraryPatch(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    revision: int = Field(ge=0, le=9007199254740990, strict=True)
    title: str | None = Field(default=None, min_length=1, max_length=120)
    pinned: bool | None = Field(default=None, strict=True)
    archived: bool | None = Field(default=None, strict=True)

    @model_validator(mode="after")
    def require_changes(self) -> Self:
        changes = self.model_fields_set - {"revision"}
        if not changes or any(getattr(self, name) is None for name in changes):
            raise ValueError("Supply a non-null title, pinned or archived change")
        if self.title and any(
            ord(character) < 32 or ord(character) == 127 for character in self.title
        ):
            raise ValueError("Title cannot contain control characters")
        return self
