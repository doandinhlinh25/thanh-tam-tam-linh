import mongoose from "mongoose";
import Tenant from "../models/tenant.model";
import Membership from "../models/tenant-membership.model";
import Audit from "../models/tenant-audit.model";
import { ActivityQuery } from "../dto/request/activity.request";
import { activityLimits } from "../configs/activity.config";
import { ServiceError } from "../helpers/error.helper";
import { escapeRegex } from "../helpers/tenant.helper";

const fields = "_id tenantId userId action version courseId resourceType resourceId targetUserId createdAt";
function view(row: any) {
  const optionalId = (value: unknown) => value != null && /^[a-f0-9]{24}$/.test(String(value)) ? String(value) : null;
  return { id: String(row._id), tenantId: String(row.tenantId), userId: String(row.userId), action: row.action,
    version: row.version === 2 ? 2 : 1, source: "tenant", outcome: "committed",
    courseId: optionalId(row.courseId), resourceType: ["tenant", "course", "member", "invitation"].includes(row.resourceType) ? row.resourceType : null,
    resourceId: optionalId(row.resourceId), targetUserId: optionalId(row.targetUserId),
    createdAt: row.createdAt.toISOString() };
}
export class ActivityService {
  static async scope(tenantId: string, userId: string) {
    const [tenant, member] = await Promise.all([
      Tenant.exists({ _id: tenantId, deleted: false, status: "active" }).maxTimeMS(activityLimits.queryMs),
      Membership.findOne({ tenantId, userId, deleted: false, status: "active" }).select("role").lean().maxTimeMS(activityLimits.queryMs)
    ]);
    if (!tenant || !member || !["tenant_owner", "tenant_admin"].includes(member.role))
      throw new ServiceError("Không có quyền xem nhật ký tenant!", 403, "ACCESS_DENIED");
    return member.role;
  }
  static filter(tenantId: string, query: ActivityQuery): Record<string, any> {
    const id = (value: string) => new mongoose.Types.ObjectId(value);
    const match: Record<string, any> = { _id: { $type: "objectId" }, userId: { $type: "objectId" }, tenantId: id(tenantId), createdAt: { $gte: query.from, $lt: query.to } };
    for (const field of ["userId", "targetUserId", "courseId"] as const) if (query[field]) match[field] = id(query[field]!);
    match.action = { $type: "string", ...(query.action ? { $eq: query.action } : {}), ...(query.q ? { $regex: escapeRegex(query.q), $options: "i" } : {}) };
    return match;
  }
  static async list(tenantId: string, query: ActivityQuery) {
    const projection = Object.fromEntries(fields.split(" ").map(field => [field, 1]));
    const [data] = await Audit.aggregate([{ $match: this.filter(tenantId, query) }, { $sort: { createdAt: -1, _id: -1 } },
      { $facet: { items: [{ $skip: (query.page - 1) * query.pageSize }, { $limit: query.pageSize }, { $project: projection }], count: [{ $count: "total" }] } }])
      .option({ maxTimeMS: activityLimits.queryMs });
    const total = data?.count[0]?.total || 0;
    return { items: (data?.items || []).map(view), total, page: query.page, pageSize: query.pageSize,
      totalPages: Math.ceil(total / query.pageSize), window: { from: query.from.toISOString(), to: query.to.toISOString() },
      coverage: { sources: ["tenant"], includesFailedAttempts: false, legacyCourseAttribution: "unavailable" } };
  }
  static async detail(tenantId: string, eventId: string) {
    const row = await Audit.findOne({ _id: eventId, tenantId, userId: { $type: "objectId" }, action: { $type: "string" }, createdAt: { $type: "date" } }).select(fields).lean().maxTimeMS(activityLimits.queryMs);
    if (!row) throw new ServiceError("Không tìm thấy nhật ký!", 404, "RESOURCE_NOT_FOUND");
    return view(row);
  }
  static async export(tenantId: string, query: ActivityQuery) {
    const rows = await Audit.find(this.filter(tenantId, query)).select(fields).sort({ createdAt: -1, _id: -1 })
      .limit(activityLimits.exportRows + 1).lean().maxTimeMS(activityLimits.queryMs);
    if (rows.length > activityLimits.exportRows) throw new ServiceError("Thu hẹp bộ lọc trước khi xuất!", 413, "EXPORT_TOO_LARGE");
    const items = rows.map(view);
    const data = { tenantId, items, count: items.length, window: { from: query.from.toISOString(), to: query.to.toISOString() },
      coverage: { sources: ["tenant"], includesFailedAttempts: false, legacyCourseAttribution: "unavailable" } };
    const csvCell = (value: unknown) => {
      let text = value == null ? "" : String(value);
      if (/^[\t\r\n]/.test(text) || /^[\s]*[=+\-@]/.test(text)) text = "'" + text;
      return '"' + text.replace(/"/g, '""') + '"';
    };
    const columns = ["id", "tenantId", "userId", "action", "version", "source", "outcome", "courseId", "resourceType", "resourceId", "targetUserId", "createdAt"] as const;
    const text = query.format === "json" ? JSON.stringify(data) : "\uFEFF" + [columns.join(","), ...items.map(item => columns.map(column => csvCell(item[column])).join(","))].join("\r\n");
    const bytes = Buffer.from(text, "utf8");
    if (bytes.length > activityLimits.exportBytes) throw new ServiceError("Dữ liệu xuất vượt giới hạn!", 413, "EXPORT_TOO_LARGE");
    return bytes;
  }
}
