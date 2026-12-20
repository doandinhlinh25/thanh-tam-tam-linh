"""Ask one question through Chat's real pipeline and print the outcome as JSON.

Runs in its own process because Chat and Retrieval both use the package name ``app``.
Only the LLM is synthetic. The parent test supplies the service URLs and Chat's path.
"""

import asyncio
import json
import sys

from app.ai.llm.schemas import LLMResponse
from app.ai.pipeline import AIPipeline
from app.ai.retrieval.client import RetrievalClient
from app.core.exceptions import AppBaseException
from app.domain.value_objects.tenant_context import TenantContext
from app.integrations.auth_actor_delegation.client import AuthActorDelegationClient
from app.integrations.auth_actor_delegation.context import DelegationIssueContext


class SyntheticLLM:
    def __init__(self, answer: str) -> None:
        self.answer = answer
        self.calls = 0

    async def generate(self, _request):
        self.calls += 1
        return LLMResponse(content=self.answer, model="synthetic-model")


async def ask(config: dict[str, str]) -> dict[str, object]:
    ids = (config["tenant"], config["course"], config["actor"], config["request_id"])
    llm = SyntheticLLM(config["answer"])
    auth = AuthActorDelegationClient(config["auth_url"], "synthetic-chat-to-auth-token")
    retrieval = RetrievalClient(
        base_url=config["retrieval_url"], service_token=config["retrieval_token"]
    )
    pipeline = AIPipeline(retrieval_client=retrieval, llm_provider=llm, auth_delegation_client=auth)
    try:
        result = await pipeline.run(
            config["question"],
            TenantContext(ids[0], ids[2], ids[1], ids[3]),
            DelegationIssueContext(*ids, "tokenAdmin=synthetic-session", "synthetic-csrf"),
        )
        outcome = {"status": result.status, "answer": result.answer}
        outcome["citations"] = [citation.__dict__ for citation in result.citations]
        outcome["index_version"] = result.retrieval_provenance.index_version
    except AppBaseException as error:
        outcome = {"status": error.status_code, "error_code": error.error_code}
    finally:
        await retrieval.close()
        await auth.close()
    return {**outcome, "llm_calls": llm.calls}


if __name__ == "__main__":
    print(json.dumps(asyncio.run(ask(json.loads(sys.argv[1])))))
