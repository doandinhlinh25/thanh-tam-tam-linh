import mongoose from "mongoose";
import Tenant from "../models/tenant.model";
import Membership from "../models/tenant-membership.model";
import Course from "../models/course.model";
import LecturerAssignment from "../models/lecturer-assignment.model";
import CourseEnrollment from "../models/course-enrollment.model";
import { escapeRegex } from "../helpers/tenant.helper";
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

function coursePipeline(input: PublicReadRequest, actorId: string, role: string): Record<string, unknown>[] {
  // BSON regex patterns cannot contain NUL bytes; a hex escape keeps the search literal.
  const search = input.search ? new RegExp(escapeRegex(input.search).replace(/\0/g, "\\x00"), "i") : undefined;
  const pipeline: Record<string, unknown>[] = [{ $match: {
    tenantId: new mongoose.Types.ObjectId(input.tenantId), deleted: false,
    ...(input.courseId ? { _id: new mongoose.Types.ObjectId(input.courseId) } : {}),
    ...(input.status ? { status: input.status } : {}),
    ...(search ? { $or: [{ name: search }, { code: search }] } : {})
  } }];
  if (!PUBLIC_READ.managers.includes(role as "tenant_owner")) {
    pipeline.push({ $match: { status: "active" } }, { $lookup: {
      from: role === "lecturer" ? LecturerAssignment.collection.collectionName : CourseEnrollment.collection.collectionName,
      let: { course: "$_id" }, pipeline: [
        { $match: { tenantId: new mongoose.Types.ObjectId(input.tenantId), userId: new mongoose.Types.ObjectId(actorId),
          ...(role === "student" ? { status: "active" } : {}), $expr: { $eq: ["$courseId", "$$course"] } } },
        { $project: { _id: 1 } }, { $limit: 1 }
      ], as: "access" }
    }, { $match: { "access.0": { $exists: true } } });
  }
  pipeline.push({ $project: { ...metadata, tenantId: 1 } });
  return pipeline;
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
        const aggregate = async (collection: string, stages: Record<string, unknown>[]) => {
          const cursor = db.collection(collection).aggregate(stages,
            { session, signal: budget.signal, maxTimeMS: budget.remaining(), allowDiskUse: false });
          try { return await cursor.toArray(); } finally { await cursor.close(); }
        };
        const records = await aggregate(Tenant.collection.collectionName,
          input.operation === "tenantList" ? paginated(pipeline, input) : [...pipeline, { $limit: 1 }]);
        if (input.operation === "tenantList") return { rows: records[0]?.rows || [], total: records[0]?.total[0]?.value || 0 };
        if (!records.length) throw new PublicReadError("RESOURCE_NOT_FOUND");
        if (input.operation === "tenantDetail") return { rows: records, total: records.length };
        const courses = coursePipeline(input, actorId, records[0].role);
        const result = await aggregate(Course.collection.collectionName,
          input.operation === "courseList" ? paginated(courses, input) : [...courses, { $limit: 1 }]);
        budget.remaining();
        if (input.operation === "courseList") return { rows: result[0]?.rows || [], total: result[0]?.total[0]?.value || 0 };
        if (!result.length) throw new PublicReadError("RESOURCE_NOT_FOUND");
        return { rows: result, total: result.length };
      }, { readConcern: { level: "snapshot" }, readPreference: "primary", timeoutMS: budget.remaining() });
    } catch (error) {
      if (error instanceof PublicReadError) throw error;
      throw new PublicReadError("DEPENDENCY_UNAVAILABLE");
    } finally { await session.endSession(); }
  }
}
