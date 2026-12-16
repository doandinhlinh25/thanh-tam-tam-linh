"""Content-free durable state for a logical chat operation."""

from dataclasses import dataclass, field
from datetime import UTC, datetime


@dataclass(frozen=True)
class ChatOperation:
    tenant_id: str
    user_id: str
    course_id: str
    operation_id: str
    correlation_request_id: str | None
    payload_fingerprint: str | None
    fingerprint_key_version: str | None
    key_hash: str | None
    state: str = "CLAIMED"
    state_version: int = 1
    conversation_id: str | None = None
    message_id: str | None = None
    inference_attempt_id: str | None = None
    created_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    updated_at: datetime = field(default_factory=lambda: datetime.now(UTC))

    def to_document(self) -> dict[str, object]:
        return {
            "_id": f"{self.tenant_id}:{self.operation_id}",
            "tenantId": self.tenant_id,
            "userId": self.user_id,
            "courseId": self.course_id,
            "operationId": self.operation_id,
            "correlationRequestId": self.correlation_request_id,
            "keyHash": self.key_hash,
            "payloadFingerprint": self.payload_fingerprint,
            "fingerprintKeyVersion": self.fingerprint_key_version,
            "state": self.state,
            "stateVersion": self.state_version,
            "conversationId": self.conversation_id,
            "messageId": self.message_id,
            "inferenceAttemptId": self.inference_attempt_id,
            "createdAt": self.created_at,
            "updatedAt": self.updated_at,
        }
