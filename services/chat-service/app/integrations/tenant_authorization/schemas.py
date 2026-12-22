"""Wire models matching the Tenant authorization OpenAPI contract."""

from datetime import UTC, date, datetime, timedelta, timezone
from enum import StrEnum
from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    StrictInt,
    StringConstraints,
    field_validator,
    model_validator,
)

ObjectId = Annotated[str, StringConstraints(pattern=r"^[a-fA-F0-9]{24}$")]
UUIDv4String = Annotated[
    str,
    StringConstraints(
        pattern=r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89aAbB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$"
    ),
]
AuthorizationAction = Literal[
    "course:read",
    "document:read",
    "chat:ask",
    "feedback:write",
]


class AuthorizationReason(StrEnum):
    """Known reason codes returned by Auth and Tenant authorization services."""

    SESSION_INVALID = "SESSION_INVALID"
    SERVICE_CREDENTIAL_INVALID = "SERVICE_CREDENTIAL_INVALID"
    TENANT_ACCESS_DENIED = "TENANT_ACCESS_DENIED"
    COURSE_ACCESS_DENIED = "COURSE_ACCESS_DENIED"
    CSRF_INVALID = "CSRF_INVALID"
    AUTH_SERVICE_CREDENTIAL_INVALID = "AUTH_SERVICE_CREDENTIAL_INVALID"
    AUTH_SERVICE_UNAVAILABLE = "AUTH_SERVICE_UNAVAILABLE"
    AUTH_RESPONSE_INVALID = "AUTH_RESPONSE_INVALID"


class ContextRequest(BaseModel):
    """Exact request body for resolving Auth-verified tenant context."""

    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    tenant_id: ObjectId = Field(alias="tenantId")


class CourseAuthorizationRequest(BaseModel):
    """Exact request body for an existing Tenant course permission check."""

    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    tenant_id: ObjectId = Field(alias="tenantId")
    course_id: ObjectId = Field(alias="courseId")
    action: AuthorizationAction


class ContextData(BaseModel):
    """Verified identity, membership, and CSRF state returned by Tenant."""

    model_config = ConfigDict(extra="ignore", populate_by_name=True)

    allowed: StrictBool
    user_id: ObjectId = Field(alias="userId")
    tenant_id: ObjectId = Field(alias="tenantId")
    role: Literal["tenant_owner", "tenant_admin", "lecturer", "student"]
    csrf_verified: StrictBool = Field(alias="csrfVerified")

    @field_validator("allowed")
    @classmethod
    def must_be_allowed(cls, value: bool) -> bool:
        if value is not True:
            raise ValueError("Tenant context did not allow the request")
        return value


class ContextSuccess(BaseModel):
    """Success envelope returned by POST /authorization/context."""

    model_config = ConfigDict(extra="ignore")

    code: Literal["success"]
    successful: StrictBool
    data: ContextData

    @field_validator("successful")
    @classmethod
    def must_be_successful(cls, value: bool) -> bool:
        if value is not True:
            raise ValueError("Tenant context envelope was not successful")
        return value


class CourseAuthorizationData(BaseModel):
    """Allowed user and tenant returned by a course permission check."""

    model_config = ConfigDict(extra="ignore", populate_by_name=True)

    allowed: StrictBool
    user_id: ObjectId = Field(alias="userId")
    tenant_id: ObjectId = Field(alias="tenantId")

    @field_validator("allowed")
    @classmethod
    def must_be_allowed(cls, value: bool) -> bool:
        if value is not True:
            raise ValueError("Tenant course check did not allow the request")
        return value


class CourseAuthorizationSuccess(BaseModel):
    """Success envelope returned by POST /authorization/check."""

    model_config = ConfigDict(extra="ignore")

    code: Literal["success"]
    successful: StrictBool
    data: CourseAuthorizationData

    @field_validator("successful")
    @classmethod
    def must_be_successful(cls, value: bool) -> bool:
        if value is not True:
            raise ValueError("Tenant course envelope was not successful")
        return value


class ChatQuotaConsumeRequest(BaseModel):
    """As-is request shape for Tenant's existing internal quota consumer."""

    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    tenant_id: ObjectId = Field(alias="tenantId")
    course_id: ObjectId = Field(alias="courseId")
    request_id: UUIDv4String = Field(alias="requestId")


QuotaCounter = Annotated[StrictInt, Field(ge=0, le=9007199254740991)]


class ChatQuotaConsumeSuccess(BaseModel):
    """Validated acceptance snapshot, with minimal legacy receipt replay support."""

    model_config = ConfigDict(extra="ignore", populate_by_name=True)

    code: Literal["success"]
    consumed: StrictBool
    request_id: UUIDv4String = Field(alias="requestId")
    date: str | None = None
    timezone: Literal["Asia/Ho_Chi_Minh"] | None = None
    reset_at: str | None = Field(default=None, alias="resetAt")
    limit: QuotaCounter | None = None
    used: QuotaCounter | None = None
    remaining: QuotaCounter | None = None
    user_limit: QuotaCounter | None = Field(default=None, alias="userLimit")
    user_used: QuotaCounter | None = Field(default=None, alias="userUsed")
    user_remaining: QuotaCounter | None = Field(default=None, alias="userRemaining")

    @model_validator(mode="after")
    def validate_snapshot(self) -> "ChatQuotaConsumeSuccess":
        fields = (
            "date",
            "timezone",
            "reset_at",
            "limit",
            "used",
            "remaining",
            "user_limit",
            "user_used",
            "user_remaining",
        )
        # Only old replay receipts may omit the entire snapshot, never acceptance.
        if not self.consumed and not self.model_fields_set.intersection(fields):
            return self
        if any(getattr(self, key) is None for key in fields):
            raise ValueError("Quota snapshot is incomplete")
        day = date.fromisoformat(self.date)
        if day.isoformat() != self.date:
            raise ValueError("Quota day is not canonical")
        reset = datetime.fromisoformat(self.reset_at)
        try:
            expected = datetime.combine(
                day + timedelta(days=1),
                datetime.min.time(),
                tzinfo=timezone(timedelta(hours=7)),
            )
            if reset.tzinfo is None or reset.astimezone(UTC) != expected.astimezone(
                UTC
            ):
                raise ValueError("Quota reset is not Vietnam midnight")
        except OverflowError:
            raise ValueError("Quota timestamp is outside the supported range") from None
        if (
            self.used > self.limit
            or self.remaining != self.limit - self.used
            or self.user_used > self.user_limit
            or self.user_remaining != self.user_limit - self.user_used
            or self.user_used > self.used
            or (self.consumed and (self.used < 1 or self.user_used < 1))
        ):
            raise ValueError("Quota counters are inconsistent")
        return self


class FailureEnvelope(BaseModel):
    """Sanitized failure fields accepted from the internal contract."""

    model_config = ConfigDict(extra="ignore")

    code: Literal["error"]
    message: str
    reasonCode: AuthorizationReason | None = None
