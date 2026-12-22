import mongoose from "mongoose";
import { DailyUsage, QuotaRequest, ChatDailyUsage } from "../models/quota-usage.model";
import { CourseService } from "./course.service";
import { withTenant } from "../helpers/tenant.helper";
import { ServiceError } from "../helpers/error.helper";
import { effectiveQuota } from "../configs/quota-policy.config";
import { quotaDay } from "../helpers/quota-period.helper";
import { verifyQuotaHistory } from "../helpers/chat-quota-history.helper";
import { assertQuotaIndexesReady } from "../helpers/quota-index.helper";

const counterValue = (value: unknown) => {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw new ServiceError("Bộ đếm quota cần đối soát!", 503, "QUOTA_HISTORY_INCOMPLETE");
  return value;
};
const replayResult = (receipt: { policyVersion?: number | null; result?: any }) => {
  if (receipt.policyVersion === undefined) return {};
  const result = receipt.result;
  if (receipt.policyVersion !== 1 || !result || typeof result !== "object" || Array.isArray(result) ||
      typeof result.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(result.date) ||
      result.timezone !== "Asia/Ho_Chi_Minh" || typeof result.resetAt !== "string" || !Number.isFinite(Date.parse(result.resetAt)))
    throw new ServiceError("Receipt quota cần đối soát!", 503, "QUOTA_HISTORY_INCOMPLETE");
  const projected: Record<string, number | string> = { date: result.date, timezone: result.timezone, resetAt: result.resetAt };
  for (const key of ["limit", "used", "remaining", "userLimit", "userUsed", "userRemaining"]) projected[key] = counterValue(result[key]);
  const stamp = new Date(result.date + "T00:00:00+07:00");
  if (!Number.isFinite(stamp.getTime()) || quotaDay(stamp).date !== result.date || quotaDay(stamp).resetAt !== result.resetAt ||
      result.used > result.limit || result.remaining !== result.limit - result.used ||
      result.userUsed > result.userLimit || result.userRemaining !== result.userLimit - result.userUsed)
    throw new ServiceError("Snapshot quota không khớp!", 503, "QUOTA_HISTORY_INCOMPLETE");
  return projected;
};

export class QuotaService {
  /** Atomic tenant/user allowances, Vietnam midnight and seven-day logical-request idempotency. */
  static async consumeChat(tenantId: string, courseId: string, userId: string, requestId: string) {
    if (![tenantId, courseId, userId].every(id => typeof id === "string" && /^[a-fA-F0-9]{24}$/.test(id)) ||
        typeof requestId !== "string" || !/^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-4[a-fA-F0-9]{3}-[89aAbB][a-fA-F0-9]{3}-[a-fA-F0-9]{12}$/.test(requestId))
      throw new ServiceError("Định danh quota không hợp lệ!", 400, "VALIDATION_FAILED");
    tenantId = new mongoose.Types.ObjectId(tenantId).toHexString();
    courseId = new mongoose.Types.ObjectId(courseId).toHexString();
    userId = new mongoose.Types.ObjectId(userId).toHexString();
    requestId = requestId.toLowerCase();
    return withTenant(tenantId, userId, [], async (tenant, session) => {
      if (!(await CourseService.canAccessCourse(tenantId, courseId, userId, "chat:ask", session))) {
        throw new ServiceError("Không có quyền chat trong môn học này!", 403, "ACCESS_DENIED");
      }
      await assertQuotaIndexesReady();
      const existing = await QuotaRequest.findOne({ tenantId, requestId }).session(session).lean();
      if (existing) {
        if (String(existing.userId) !== userId || String(existing.courseId) !== courseId) {
          throw new ServiceError("requestId đã được sử dụng cho yêu cầu khác!", 409, "IDEMPOTENCY_CONFLICT");
        }
        return { ...replayResult(existing), consumed: false as const, requestId };
      }
      const now = new Date(), day = quotaDay(now), quota = effectiveQuota(tenant);
      let total = await ChatDailyUsage.findOne({ tenantId, date: day.date, userId: null }).session(session).lean();
      if (!total) {
        await verifyQuotaHistory(tenantId, now, session);
        const count = await QuotaRequest.countDocuments({ tenantId, createdAt: { $gte: day.start, $lt: day.end } }).session(session);
        const [created] = await ChatDailyUsage.create([{ tenantId, date: day.date, userId: null, chatCount: count }], { session });
        total = created.toObject();
      }
      let user = await ChatDailyUsage.findOne({ tenantId, date: day.date, userId }).session(session).lean();
      if (!user) {
        const count = await QuotaRequest.countDocuments({ tenantId, userId, createdAt: { $gte: day.start, $lt: day.end } }).session(session);
        const [created] = await ChatDailyUsage.create([{ tenantId, date: day.date, userId, chatCount: count }], { session });
        user = created.toObject();
      }
      const used = counterValue(total!.chatCount), userUsed = counterValue(user!.chatCount);
      if (used >= quota.maxDailyChats)
        throw new ServiceError("Tenant đã đạt quota chat hôm nay!", 429, "QUOTA_TENANT_DAILY_CHAT_EXCEEDED", { limit: quota.maxDailyChats, used, resetAt: day.resetAt });
      if (userUsed >= quota.maxDailyChatsPerUser)
        throw new ServiceError("User đã đạt quota chat hôm nay!", 429, "QUOTA_USER_DAILY_CHAT_EXCEEDED", { limit: quota.maxDailyChatsPerUser, used: userUsed, resetAt: day.resetAt });
      await ChatDailyUsage.updateOne({ _id: total!._id }, { $inc: { chatCount: 1 } }, { session });
      await ChatDailyUsage.updateOne({ _id: user!._id }, { $inc: { chatCount: 1 } }, { session });
      // Reporting projection only: UTC readers keep their contract; allowance is never enforced here.
      await DailyUsage.updateOne({ tenantId, date: now.toISOString().slice(0, 10) }, { $inc: { chatCount: 1 } }, { upsert: true, session });
      const result = { date: day.date, timezone: day.timezone, resetAt: day.resetAt,
        limit: quota.maxDailyChats, used: used + 1, remaining: quota.maxDailyChats - used - 1,
        userLimit: quota.maxDailyChatsPerUser, userUsed: userUsed + 1, userRemaining: quota.maxDailyChatsPerUser - userUsed - 1 };
      await QuotaRequest.create([{ tenantId, courseId, userId, requestId, date: day.date, policyVersion: 1, result, createdAt: now }], { session });
      return { ...result, consumed: true as const, requestId };
    }).catch(error => {
      if (error instanceof ServiceError && error.status === 403 && !error.reasonCode) error.reasonCode = "ACCESS_DENIED";
      if (error instanceof ServiceError && error.status === 404 && !error.reasonCode) error.reasonCode = "QUOTA_CONTEXT_NOT_FOUND";
      throw error;
    });
  }
}
