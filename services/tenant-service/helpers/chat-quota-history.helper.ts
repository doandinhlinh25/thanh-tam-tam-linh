import mongoose, { ClientSession } from "mongoose";
import { quotaDay } from "./quota-period.helper";
import { ServiceError } from "./error.helper";

const incomplete = () => new ServiceError("Lịch sử quota cần đối soát trước khi chuyển ngày!", 503, "QUOTA_HISTORY_INCOMPLETE");

/** Prove both UTC buckets before seeding a Vietnam day; never infer unused quota from missing evidence. */
export async function verifyQuotaHistory(tenantId: string, now: Date, session?: ClientSession, db = mongoose.connection.db!) {
  const tenant = new mongoose.Types.ObjectId(tenantId);
  const requests = db.collection("quota_requests");
  for await (const row of db.collection("daily_usage").find({ tenantId: tenant }, { session, projection: { date: 1, chatCount: 1 } })) {
    if (typeof row.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(row.date) ||
        !Number.isSafeInteger(row.chatCount) || row.chatCount < 0) throw incomplete();
    const parsed = new Date(row.date + "T00:00:00Z");
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== row.date) throw incomplete();
  }
  const invalid = await requests.findOne({ tenantId: tenant,
    $or: [{ createdAt: { $not: { $type: "date" } } }, { date: { $not: { $type: "string" } } },
      { userId: { $not: { $type: "objectId" } } }, { courseId: { $not: { $type: "objectId" } } },
      { requestId: { $not: /^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-4[a-fA-F0-9]{3}-[89aAbB][a-fA-F0-9]{3}-[a-fA-F0-9]{12}$/ } },
      { policyVersion: { $exists: true, $ne: 1 } }]
  }, { session, projection: { _id: 1 } });
  if (invalid) throw incomplete();
  const window = quotaDay(now);
  const utcDates = [...new Set([window.start.toISOString().slice(0, 10), new Date(window.end.getTime() - 1).toISOString().slice(0, 10)])];
  for (const date of utcDates) {
    const start = new Date(date + "T00:00:00Z"), end = new Date(start.getTime() + 86400000);
    const count = await requests.countDocuments({ tenantId: tenant, createdAt: { $gte: start, $lt: end } }, { session });
    const legacy = await db.collection("daily_usage").findOne({ tenantId: tenant, date }, { session });
    if (legacy && (!Number.isSafeInteger(legacy.chatCount) || legacy.chatCount < 0)) throw incomplete();
    if ((legacy?.chatCount ?? 0) !== count) throw incomplete();
  }
  const mismatch = await requests.findOne({ tenantId: tenant,
    createdAt: { $gte: new Date(utcDates[0] + "T00:00:00Z"), $lt: new Date(new Date(utcDates[utcDates.length - 1] + "T00:00:00Z").getTime() + 86400000) },
    $expr: { $ne: ["$date", { $dateToString: { date: "$createdAt", format: "%Y-%m-%d",
      timezone: { $cond: [{ $eq: ["$policyVersion", 1] }, "Asia/Ho_Chi_Minh", "UTC"] } } }] }
  }, { session, projection: { _id: 1 } });
  if (mismatch) throw incomplete();
  return window;
}

export async function receiptUsage(tenantId: string, now: Date, session: ClientSession) {
  const window = await verifyQuotaHistory(tenantId, now, session);
  const scope = { tenantId: new mongoose.Types.ObjectId(tenantId), createdAt: { $gte: window.start, $lt: window.end } };
  const requests = mongoose.connection.collection("quota_requests");
  const total = await requests.countDocuments(scope, { session });
  const grouped = await requests.aggregate([
    { $match: scope }, { $group: { _id: "$userId", used: { $sum: 1 } } },
    { $group: { _id: null, used: { $max: "$used" } } }
  ], { session }).toArray();
  return { total, maxUser: grouped[0]?.used ?? 0, ...window };
}
