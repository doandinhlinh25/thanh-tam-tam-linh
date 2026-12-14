"""Bounded management inputs; never accept actor, prompt or provider credentials."""

from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

Id = Annotated[str, StringConstraints(pattern=r"^[a-f0-9]{24}$")]
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class ExpectedSource(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    documentId: str = Field(min_length=1, max_length=128)
    chunkId: str | None = Field(default=None, min_length=1, max_length=128)


class QuestionInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    id: str | None = Field(default=None, pattern=r"^evq-[a-f0-9]{32}$")
    question: Text = Field(max_length=4000)
    referenceAnswer: Text = Field(max_length=8000)
    evidence: str = Field(default="", max_length=2000)
    answerable: bool = Field(strict=True)
    expectedSources: list[ExpectedSource] = Field(default_factory=list, max_length=20)


class CreateSet(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: Text = Field(max_length=120)
    courseId: Id
    questions: list[QuestionInput] = Field(default_factory=list, max_length=50)


class UpdateSet(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    revision: int = Field(ge=1, strict=True)
    name: Text = Field(max_length=120)
    questions: list[QuestionInput] = Field(max_length=50)


class StartRun(BaseModel):
    model_config = ConfigDict(extra="forbid")
    setRevision: int = Field(ge=1, strict=True)


class AdvanceRun(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expectedIndex: int = Field(ge=0, le=49, strict=True)
