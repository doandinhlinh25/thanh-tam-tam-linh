"""Durable, content-free facts for one paid inference attempt."""

from dataclasses import dataclass, field
from datetime import UTC, datetime


@dataclass(frozen=True)
class InferenceUsage:
    tenant_id: str
    operation_id: str
    inference_attempt_id: str
    correlation_request_id: str | None
    provider: str
    model: str | None
    prompt_version: str
    usage_status: str
    input_tokens: int | None
    output_tokens: int | None
    total_tokens: int | None
    provider_outcome: str
    cost_status: str = "unknown"
    cost_estimate: float | None = None
    currency: str | None = None
    pricing_version: str | None = None
    created_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    updated_at: datetime = field(default_factory=lambda: datetime.now(UTC))

    def to_document(self) -> dict[str, object]:
        """Serialize only approved usage metadata; never source or answer content."""
        return {
            "_id": f"{self.tenant_id}:{self.operation_id}:{self.inference_attempt_id}",
            "tenantId": self.tenant_id,
            # Preserve the historical unique key while keeping public correlation
            # separate from the durable attempt identity.
            "requestId": self.operation_id,
            "correlationRequestId": self.correlation_request_id,
            "operationId": self.operation_id,
            "inferenceAttemptId": self.inference_attempt_id,
            "provider": self.provider,
            "model": self.model,
            "promptVersion": self.prompt_version,
            "usageStatus": self.usage_status,
            "inputTokens": self.input_tokens,
            "outputTokens": self.output_tokens,
            "totalTokens": self.total_tokens,
            "providerOutcome": self.provider_outcome,
            "costStatus": self.cost_status,
            "costEstimate": self.cost_estimate,
            "currency": self.currency,
            "pricingVersion": self.pricing_version,
            "createdAt": self.created_at,
            "updatedAt": self.updated_at,
        }
