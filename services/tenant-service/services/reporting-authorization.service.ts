import Tenant from "../models/tenant.model";
import Membership from "../models/tenant-membership.model";
import Course from "../models/course.model";
import { CourseService } from "./course.service";
import { ServiceError } from "../helpers/error.helper";
import { hashToken } from "../helpers/token.helper";
import { currentUsageQuota } from "./ai-usage-quota.service";

/** Reuses current course authorization; a reporting role never bypasses membership. */
export class ReportingAuthorizationService {
  static async resolve(tenantId: string, actorId: string, action: string, courseId?: string) {
    const [tenant, member] = await Promise.all([
      Tenant.exists({ _id: tenantId, deleted: false, status: "active" }),
      Membership.findOne({ tenantId, userId: actorId, deleted: false, status: "active" }).lean()
    ]);
    if (!tenant || !member) throw new ServiceError("Không có quyền trong tenant!", 403, "ACCESS_DENIED");
    const management = ["dashboard:read", "feedback:read", "evaluation:read", "evaluation:write", "usage:read"].includes(action);
    if (management && !["tenant_owner", "tenant_admin", "lecturer"].includes(member.role))
      throw new ServiceError("Không có quyền đọc báo cáo!", 403, "ACCESS_DENIED");
    const candidates = await Course.find({ tenantId, deleted: false, ...(courseId ? { _id: courseId } : {}) }).select("_id name code").limit(5001).lean();
    if (candidates.length > 5000) throw new ServiceError("Scope báo cáo quá lớn!", 503, "REPORT_SCOPE_TOO_LARGE");
    const courses: { id: string; name: string; code: string }[] = [];
    for (let offset = 0; offset < candidates.length; offset += 25) {
      const checked = await Promise.all(candidates.slice(offset, offset + 25).map(async (course) => ({
        course, allowed: await CourseService.canAccessCourse(tenantId, String(course._id), actorId,
          management ? "course:read" : action)
      })));
      for (const item of checked) if (item.allowed) courses.push({ id: String(item.course._id), name: item.course.name, code: item.course.code });
    }
    if (courseId && courses.length !== 1) throw new ServiceError("Không tìm thấy tài nguyên!", 404, "RESOURCE_NOT_FOUND");
    courses.sort((a, b) => a.id.localeCompare(b.id));
    return { actorId, tenantId, action, role: member.role, courses,
      scopeFingerprint: hashToken(JSON.stringify([actorId, tenantId, member.role, courses.map((course) => course.id)])),
      ...(action === "usage:read" ? { quota: ["tenant_owner", "tenant_admin"].includes(member.role)
        ? await currentUsageQuota(tenantId) : null } : {}) };
  }
}
