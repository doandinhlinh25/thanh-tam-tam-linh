import { withTenant, recordActivity } from "../helpers/tenant.helper";
import mongoose from "mongoose";
import slugify from "slugify";
import Tenant from "../models/tenant.model";
import TenantMembership from "../models/tenant-membership.model";
import TenantInvitation from "../models/tenant-invitation.model";
import Course from "../models/course.model";
import CourseEnrollment from "../models/course-enrollment.model";
import { AuthClient } from "../helpers/auth.helper";
import { ServiceError } from "../helpers/error.helper";
import { escapeRegex } from "../helpers/tenant.helper";
import { effectiveQuota, planQuota, planRank, TenantQuota, TenantPlan, QUOTA_KEYS } from "../configs/quota-policy.config";
import { receiptUsage } from "../helpers/chat-quota-history.helper";

interface TenantInput {
  name: string;
  code?: string;
  domain?: string;
  description?: string;
  logo?: string;
  plan?: "free" | "pro" | "enterprise";
  quota?: Partial<TenantQuota>;
  resetQuotaOverrides?: boolean;
  ownerId?: string;
  createdBy?: string;
}

export class TenantService {
  /** Danh sách tenant của user, không cấp quyền từ tenantId do client tự khai. */
  static async getMyTenants(userId: string, page = 1, limit = 20) {
    const memberships = await TenantMembership.find({
      userId,
      status: "active",
      deleted: false
    }).lean();
    const filter = { _id: { $in: memberships.map((member) => member.tenantId) }, deleted: false };
    const [records, total] = await Promise.all([
      Tenant.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Tenant.countDocuments(filter)
    ]);
    const roles = new Map(memberships.map((member) => [String(member.tenantId), member.role]));
    return {
      tenants: records.map((tenant) => ({ ...tenant, quota: effectiveQuota(tenant), role: roles.get(String(tenant._id)) })),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) }
    };
  }

  /** Owner chỉ sửa thông tin tổ chức, không tự nâng quota hoặc đổi plan. */
  static async updateSettings(
    tenantId: string,
    actorId: string,
    data: { name?: string; domain?: string; description?: string; logo?: string }
  ) {
    return withTenant(tenantId, actorId, ["tenant_owner"], async (tenant, session) => {
      if (data.name !== undefined) tenant.name = data.name;
      if (data.domain !== undefined) tenant.domain = data.domain;
      if (data.description !== undefined) tenant.description = data.description;
      if (data.logo !== undefined) tenant.logo = data.logo;
      tenant.search = slugify([tenant.name, tenant.code, tenant.domain || ""].join(" "), {
        lower: true,
        replacement: " "
      });
      await tenant.save({ session });
      return tenant;
    }, { action: "tenant:settings:update", resourceType: "tenant", resourceId: tenantId });
  }

  /** Tạo tenant và owner trong cùng transaction. */
  static async createTenant(data: TenantInput) {
    if (!data.createdBy || !mongoose.Types.ObjectId.isValid(data.createdBy))
      throw new ServiceError("Cần actor để ghi nhật ký tạo tenant!", 400, "VALIDATION_FAILED");
    const ownerId = data.ownerId || data.createdBy;
    if (!ownerId || !mongoose.Types.ObjectId.isValid(ownerId))
      throw new ServiceError("Owner không hợp lệ!");
    await AuthClient.getAccount(ownerId);
    const code = (data.code || slugify(data.name, { lower: true, strict: true }))
      .trim()
      .toLowerCase();
    if (!code) throw new ServiceError("Mã Tenant không hợp lệ!");

    return mongoose.connection.transaction(async (session) => {
      const quota = effectiveQuota({ plan: data.plan || "free", quota: data.quota });
      if (quota.maxUsers < 1) throw new ServiceError("Cần một chỗ cho owner của tenant!", 409, "QUOTA_USERS_EXCEEDED", { limit: quota.maxUsers, used: 1 });
      const tenant = new Tenant({
        name: data.name,
        code,
        domain: data.domain || null,
        description: data.description || "",
        logo: data.logo || null,
        plan: data.plan || "free",
        quota,
        quotaPolicyVersion: 1,
        quotaOverrides: data.quota || {},
        createdBy: data.createdBy,
        search: slugify([data.name, code, data.domain || ""].join(" "), {
          lower: true,
          replacement: " "
        })
      });
      await tenant.save({ session });
      await TenantMembership.create(
        [{ tenantId: tenant._id, userId: ownerId, role: "tenant_owner", status: "active" }],
        { session }
      );
      if (data.createdBy) await recordActivity(String(tenant._id), data.createdBy,
        { action: "tenant:create", resourceType: "tenant", resourceId: String(tenant._id), targetUserId: ownerId }, session);
      return tenant;
    });
  }

  static async getTenants(params: {
    search?: string;
    status?: string;
    plan?: string;
    page?: number;
    limit?: number;
  }) {
    const page = Math.max(1, Number(params.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(params.limit) || 10));
    const filter: Record<string, unknown> = { deleted: false };
    if (params.status) filter.status = params.status;
    if (params.plan) filter.plan = params.plan;
    if (params.search) {
      const keyword = new RegExp(escapeRegex(params.search.trim()), "i");
      filter.$or = [{ name: keyword }, { code: keyword }, { domain: keyword }];
    }
    const [tenants, total] = await Promise.all([
      Tenant.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Tenant.countDocuments(filter)
    ]);
    return { tenants: tenants.map(tenant => ({ ...tenant, quota: effectiveQuota(tenant) })), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  }

  static async getTenantById(tenantId: string) {
    if (!mongoose.Types.ObjectId.isValid(tenantId))
      throw new ServiceError("ID Tenant không hợp lệ!");
    const tenant = await Tenant.findOne({ _id: tenantId, deleted: false }).lean();
    if (!tenant) throw new ServiceError("Không tìm thấy Tenant!", 404);
    return { ...tenant, quota: effectiveQuota(tenant) };
  }

  static async updateTenant(tenantId: string, data: Partial<TenantInput>, actorId?: string) {
    if (!mongoose.Types.ObjectId.isValid(tenantId))
      throw new ServiceError("ID Tenant không hợp lệ!");
    return mongoose.connection.transaction(async (session) => {
      const tenant = await Tenant.findOneAndUpdate(
        { _id: tenantId, deleted: false },
        { $inc: { revision: 1 } },
        { new: true, session }
      );
      if (!tenant) throw new ServiceError("Không tìm thấy Tenant!", 404);
      // Read the stored quota before Mongoose fills missing defaults on hydrated documents.
      const stored = await Tenant.collection.findOne({ _id: tenant._id }, { session });
      if (!stored) throw new ServiceError("Không tìm thấy Tenant!", 404);
      if (data.name !== undefined) tenant.name = data.name;
      if (data.domain !== undefined) tenant.domain = data.domain;
      if (data.description !== undefined) tenant.description = data.description;
      if (data.logo !== undefined) tenant.logo = data.logo;
      if (data.plan !== undefined || data.quota || data.resetQuotaOverrides) {
        if (!actorId) throw new ServiceError("Cần actor để ghi nhật ký quota!", 400, "VALIDATION_FAILED");
        const current = effectiveQuota(stored as { plan?: string; quota?: Partial<TenantQuota> });
        const oldPlan = (stored.plan || "free") as TenantPlan, nextPlan = data.plan || oldPlan;
        planQuota(nextPlan);
        let overrides: Partial<TenantQuota> = data.resetQuotaOverrides ? {} :
          { ...(stored.quotaPolicyVersion === 1 ? stored.quotaOverrides || {} : stored.quota || {}) };
        // A downgrade retains all current limits until an explicit administrative override/reset.
        if (planRank(nextPlan) < planRank(oldPlan) && !data.resetQuotaOverrides) overrides = { ...current, ...overrides };
        overrides = { ...overrides, ...(data.quota || {}) };
        const next = effectiveQuota({ plan: nextPlan, quota: overrides });
        const memberCount = await TenantMembership.countDocuments({
          tenantId,
          status: "active",
          deleted: false
        }).session(session);
        const pendingCount = await TenantInvitation.countDocuments({ tenantId, status: "pending", expiresAt: { $gt: new Date() } }).session(session);
        const courseCount = await Course.countDocuments({ tenantId, deleted: false }).session(
          session
        );
        if (next.maxUsers < memberCount + pendingCount)
          throw new ServiceError("Quota nhỏ hơn số thành viên và lời mời đang dùng!", 409, "QUOTA_USERS_EXCEEDED", { limit: next.maxUsers, used: memberCount + pendingCount });
        if (next.maxCourses < courseCount)
          throw new ServiceError("Quota nhỏ hơn số môn học đang dùng!", 409, "QUOTA_COURSES_EXCEEDED", { limit: next.maxCourses, used: courseCount });
        if (next.maxStorageMB < current.maxStorageMB)
          throw new ServiceError("Cần đối soát và fence reservation tại Document trước khi giảm dung lượng!", 409, "QUOTA_STORAGE_REDUCTION_REQUIRES_RECONCILIATION");
        if (next.maxDailyChats < current.maxDailyChats || next.maxDailyChatsPerUser < current.maxDailyChatsPerUser) {
          const used = await receiptUsage(tenantId, new Date(), session);
          if (next.maxDailyChats < used.total)
            throw new ServiceError("Quota nhỏ hơn lượt hỏi đã dùng hôm nay!", 409, "QUOTA_TENANT_DAILY_CHAT_EXCEEDED", { limit: next.maxDailyChats, used: used.total, resetAt: used.resetAt });
          if (next.maxDailyChatsPerUser < used.maxUser)
            throw new ServiceError("Quota nhỏ hơn lượt hỏi của user đã dùng hôm nay!", 409, "QUOTA_USER_DAILY_CHAT_EXCEEDED", { limit: next.maxDailyChatsPerUser, used: used.maxUser, resetAt: used.resetAt });
        }
        tenant.plan = nextPlan;
        tenant.quota = next;
        tenant.quotaPolicyVersion = 1;
        tenant.quotaOverrides = Object.fromEntries(QUOTA_KEYS.filter(key => overrides[key] !== undefined).map(key => [key, overrides[key]]));
      }
      tenant.search = slugify([tenant.name, tenant.code, tenant.domain || ""].join(" "), {
        lower: true,
        replacement: " "
      });
      await tenant.save({ session });
      if (actorId) await recordActivity(tenantId, actorId, { action: data.plan !== undefined || data.quota || data.resetQuotaOverrides ? "tenant:quota:update" : "tenant:update", resourceType: "tenant", resourceId: tenantId }, session);
      return tenant;
    });
  }

  static async changeStatus(tenantId: string, status: "active" | "inactive" | "suspended", actorId?: string) {
    await this.getTenantById(tenantId);
    return mongoose.connection.transaction(async (session) => {
      const tenant = await Tenant.findOneAndUpdate(
      { _id: tenantId, deleted: false },
      { $set: { status }, $inc: { revision: 1 } },
      { new: true, runValidators: true, session }
      );
      if (!tenant) throw new ServiceError("Không tìm thấy Tenant!", 404);
      if (actorId) await recordActivity(tenantId, actorId, { action: "tenant:status", resourceType: "tenant", resourceId: tenantId }, session);
      return tenant;
    });
  }

  static async deleteTenant(tenantId: string, actorId?: string) {
    await this.getTenantById(tenantId);
    await mongoose.connection.transaction(async (session) => {
      await Tenant.updateOne(
        { _id: tenantId },
        { $set: { deleted: true, deletedAt: new Date() }, $inc: { revision: 1 } },
        { session }
      );
      await TenantMembership.updateMany(
        { tenantId },
        { deleted: true, status: "revoked", deletedAt: new Date() },
        { session }
      );
      await TenantInvitation.updateMany(
        { tenantId, status: "pending" },
        { status: "revoked" },
        { session }
      );
      if (actorId) await recordActivity(tenantId, actorId, { action: "tenant:delete", resourceType: "tenant", resourceId: tenantId }, session);
    });
  }

  static async getTenantStats(tenantId: string) {
    const tenant = await this.getTenantById(tenantId);
    const [membersByRole, courseStats, enrollmentCount] = await Promise.all([
      TenantMembership.aggregate([
        {
          $match: {
            tenantId: new mongoose.Types.ObjectId(tenantId),
            deleted: false,
            status: "active"
          }
        },
        { $group: { _id: "$role", count: { $sum: 1 } } }
      ]),
      Course.aggregate([
        { $match: { tenantId: new mongoose.Types.ObjectId(tenantId), deleted: false } },
        { $group: { _id: "$status", count: { $sum: 1 } } }
      ]),
      CourseEnrollment.countDocuments({ tenantId, status: "active" })
    ]);
    const totalMembers = membersByRole.reduce((total, item) => total + item.count, 0);
    const totalCourses = courseStats.reduce((total, item) => total + item.count, 0);
    return {
      tenant,
      members: {
        total: totalMembers,
        byRole: membersByRole,
        quotaRemaining: Math.max(0, tenant.quota.maxUsers - totalMembers)
      },
      courses: {
        total: totalCourses,
        byStatus: courseStats,
        quotaRemaining: Math.max(0, tenant.quota.maxCourses - totalCourses)
      },
      enrollments: { active: enrollmentCount }
    };
  }
}
