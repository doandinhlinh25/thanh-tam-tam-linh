"""Strict Auth Actor Delegation request and response envelopes."""

import re
from datetime import UTC, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.integrations.auth_actor_delegation.context import OpaqueActorDelegation

_REFERENCE = re.compile(r"^ad1_[A-Za-z0-9_-]{43}$")
_OBJECT_ID = re.compile(r"^[a-fA-F0-9]{24}$")


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class IssueRequest(StrictModel):
    tenantId: str = Field(min_length=1)
    courseId: str = Field(min_length=1)
    action: Literal["chat:ask"]

    @field_validator("tenantId", "courseId")
    @classmethod
    def object_ids(cls, value: str) -> str:
        if not _OBJECT_ID.fullmatch(value):
            raise ValueError("invalid scope identifier")
        return value.lower()


class BoundScope(StrictModel):
    tenantId: str
    courseId: str
    action: Literal["chat:ask"]


class IssueData(BoundScope):
    actorDelegation: str
    actorId: str
    audiences: list[Literal["retrieval", "document"]] = Field(
        min_length=2, max_length=2
    )
    expiresAt: datetime

    @field_validator("actorId")
    @classmethod
    def actor_object_id(cls, value: str) -> str:
        if not _OBJECT_ID.fullmatch(value):
            raise ValueError("invalid actor identifier")
        return value.lower()

    @field_validator("actorDelegation")
    @classmethod
    def reference_format(cls, value: str) -> str:
        if not _REFERENCE.fullmatch(value):
            raise ValueError("invalid delegation reference")
        return value

    @field_validator("expiresAt")
    @classmethod
    def aware_expiry(cls, value: datetime) -> datetime:
        if value.tzinfo is None:
            raise ValueError("expiry must be timezone aware")
        return value.astimezone(UTC)

    @model_validator(mode="after")
    def unique_audiences(self) -> "IssueData":
        if set(self.audiences) != {"retrieval", "document"}:
            raise ValueError("audiences must match exactly")
        return self


class IssueSuccess(StrictModel):
    successful: Literal[True]
    data: IssueData
    error: None

    def validate_binding(
        self, request: IssueRequest, actor_id: str
    ) -> OpaqueActorDelegation:
        data = self.data
        if (
            data.tenantId != request.tenantId
            or data.courseId != request.courseId
            or data.action != request.action
            or data.actorId != actor_id
            or data.expiresAt <= datetime.now(UTC)
        ):
            raise ValueError("delegation binding invalid")
        return OpaqueActorDelegation(data.actorDelegation)


class RevokeData(StrictModel):
    revoked: Literal[True]


class RevokeSuccess(StrictModel):
    successful: Literal[True]
    data: RevokeData
    error: None
