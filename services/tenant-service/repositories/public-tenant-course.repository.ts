import mongoose from "mongoose";
import Tenant from "../models/tenant.model";
import Membership from "../models/tenant-membership.model";
import { PUBLIC_READ } from "../configs/public-tenant-course.config";
import { PublicReadRequest } from "../dto/request/public-tenant-course.request";
import { PublicReadError } from "../exceptions/public-tenant-course.exception";
import { PublicReadBudget } from "../helpers/public-tenant-course.helper";

/** Raw allowlisted query result, projected into public DTOs by the service. */
export interface PublicReadSnapshot { rows: Record<string, unknown>[]; total: number }
const metadata = { _id: 1, code: 1, name: 1, description: 1, status: 1, createdAt: 1, updatedAt: 1 };

function tenantPipeline(actorId: string, tenantId?: string): Record<string, unknown>[] {
  return [
    { $match: { ...(tenantId ? { _id: new mongoose.Types.ObjectId(tenantId) } : {}), status: "active", deleted: false } },
    { $lookup: { from: Membership.collection.collectionName, let: { tenant: "$_id" }, pipeline: [
      { $match: { userId: new mongoose.Types.ObjectId(actorId), status: "active", deleted: false,
        role: { $in: [...PUBLIC_READ.roles] }, $expr: { $eq: ["$tenantId", "$$tenant"] } } },
      { $project: { _id: 0, role: 1 } }, { $limit: 1 }
    ], as: "membership" } },
    { $unwind: "$membership" },
    { $project: { ...metadata, role: "$membership.role" } }
  ];
}
function paginated(pipeline: Record<string, unknown>[], input: PublicReadRequest) {
  return [...pipeline, { $sort: { createdAt: -1, _id: -1 } }, { $facet: {
    rows: [{ $skip: (input.page - 1) * input.limit }, { $limit: input.limit }], total: [{ $count: "value" }]
  } }];
}

/** Read-only, bounded snapshots of the Tenant-owned data. Never touches Auth DB. */
export class PublicTenantCourseRepository {
  /**
   * @param input Validated selectors. @param actorId Verified Auth identity.
   * @param budget Request-local deadline. @returns One consistent rows/count snapshot.
   * @throws PublicReadError for unavailable scope or database failure.
   */
  static async read(input: PublicReadRequest, actorId: string, budget: PublicReadBudget): Promise<PublicReadSnapshot> {
    budget.remaining();
    const db = mongoose.connection.db;
    if (!db || mongoose.connection.readyState !== 1) throw new PublicReadError("DEPENDENCY_UNAVAILABLE");
    const session = mongoose.connection.getClient().startSession();
    try {
      return await session.withTransaction(async () => {
        const pipeline = tenantPipeline(actorId, input.tenantId);
        const cursor = db.collection(Tenant.collection.collectionName).aggregate(
          input.operation === "tenantList" ? paginated(pipeline, input) : [...pipeline, { $limit: 1 }],
          { session, signal: budget.signal, maxTimeMS: budget.remaining(), allowDiskUse: false });
        let records;
        try { records = await cursor.toArray(); } finally { await cursor.close(); }
        budget.remaining();
        if (input.operation === "tenantList") return { rows: records[0]?.rows || [], total: records[0]?.total[0]?.value || 0 };
        if (!records.length) throw new PublicReadError("RESOURCE_NOT_FOUND");
        return { rows: records, total: records.length };
      }, { readConcern: { level: "snapshot" }, readPreference: "primary", timeoutMS: budget.remaining() });
    } catch (error) {
      if (error instanceof PublicReadError) throw error;
      throw new PublicReadError("DEPENDENCY_UNAVAILABLE");
    } finally { await session.endSession(); }
  }
}
