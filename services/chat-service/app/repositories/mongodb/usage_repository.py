"""Idempotent Mongo persistence for per-attempt usage facts."""

from app.domain.entities.inference_usage import InferenceUsage
from app.domain.repositories.usage_repository import IUsageRepository


class MongoUsageRepository(IUsageRepository):
    def __init__(self, unit_of_work):
        self.uow = unit_of_work

    async def save(self, usage: InferenceUsage) -> None:
        document = usage.to_document()
        created_at = document.pop("createdAt")
        await self.uow.database["model_usage"].update_one(
            {"_id": document["_id"]},
            {
                "$setOnInsert": {"createdAt": created_at},
                "$set": {key: value for key, value in document.items() if key != "_id"},
            },
            upsert=True,
        )
