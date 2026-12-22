"""Borrow app-owned clients to run the real pipeline; no synthetic CLI adapters."""

import asyncio
import time

from app.ai.llm.fallback import FallbackProvider
from app.ai.pipeline import AIPipeline
from app.domain.value_objects.tenant_context import TenantContext
from app.integrations.auth_actor_delegation.context import DelegationIssueContext
from app.services.feedback_review_service import ReportingUnavailable


def source_view(source) -> dict:
    def get(name, default=None):
        return (
            source.get(name, default)
            if isinstance(source, dict)
            else getattr(source, name, default)
        )

    return {
        "documentId": get("document_id", ""),
        "chunkId": get("chunk_id", get("evidence_id", "")),
        "documentName": str(get("document_name", ""))[:512],
        "pageFrom": get("page_from"),
        "pageTo": get("page_to"),
    }


class CapturingRetrieval:
    def __init__(self, client):
        self.client, self.sources = client, []

    async def retrieve(self, search, reference):
        batch = await self.client.retrieve(search, reference)
        self.sources = [source_view(c) for c in batch.candidates]
        return batch


class LiveEvaluationRuntime:
    def __init__(self, state):
        self.state = state

    def ready(self):
        if not all(
            getattr(self.state, name, None) is not None
            for name in (
                "retrieval_client",
                "llm_provider",
                "auth_actor_delegation_client",
            )
        ):
            raise ReportingUnavailable("Live evaluation dependencies are unavailable")

    async def run(
        self, question, context: TenantContext, delegation: DelegationIssueContext
    ):
        self.ready()
        capture = CapturingRetrieval(self.state.retrieval_client)
        provider = self.state.llm_provider
        if isinstance(provider, FallbackProvider):
            # Results from two models would not be comparable.
            provider = provider.primary
        pipeline = AIPipeline(
            retrieval_client=capture,
            llm_provider=provider,
            auth_delegation_client=self.state.auth_actor_delegation_client,
        )
        started = time.perf_counter()
        try:
            async with asyncio.timeout(30):
                answer = await pipeline.run(
                    question["question"], context, delegation_context=delegation
                )
            if (
                answer.result_state not in {"answered", "insufficient_evidence"}
                or len(answer.answer) > 16000
            ):
                raise ReportingUnavailable(
                    "Live evaluation answer exceeds its bounded contract"
                )
            return {
                "status": answer.result_state,
                "answer": answer.answer,
                "citations": [source_view(c) for c in answer.citations],
                "retrievedSources": capture.sources,
                "latencyMs": round((time.perf_counter() - started) * 1000),
                "runtime": {
                    key: answer.metadata.get(key)
                    for key in (
                        "variant",
                        "llm_model",
                        "prompt_version",
                        "retriever_version",
                        "index_version",
                        "embedding_model_version",
                        "prompt_tokens",
                        "completion_tokens",
                        "total_tokens",
                    )
                },
            }
        finally:
            await pipeline.close()
