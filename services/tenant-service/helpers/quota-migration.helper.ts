import mongoose from "mongoose";
import { verifyQuotaHistory } from "./chat-quota-history.helper";
import { QUOTA_RECEIPT_RETENTION_SECONDS, CHAT_QUOTA_TIMEZONE, quotaDay } from "./quota-period.helper";
import { QUOTA_MIGRATION_ID, QUOTA_RETENTION_INDEX, isRetentionIndex, isUtcIdentityIndex, isDailyIdentityIndex, isRequestIdentityIndex, hasUnexpectedReceiptTTL, simpleQuotaCollections } from "./quota-index.helper";
import { ServiceError } from "./error.helper";

type Database = NonNullable<typeof mongoose.connection.db>;
async function indexes(db: Database, collection: string) {
  try { return await db.collection(collection).listIndexes().toArray(); }
  catch (error: any) { if (error?.code === 26) return []; throw error; }
}

/** Dry-run by default. Call only while all quota writers are stopped before applying TTL or normalization. */
export async function migrateChatQuota(db: Database, options: { apply?: boolean; writersStopped?: boolean; now?: Date } = {}) {
  if (options.apply && !options.writersStopped)
    throw new ServiceError("Phải dừng toàn bộ quota writers trước khi apply!", 409, "QUOTA_WRITERS_MUST_STOP");
  const now = options.now || new Date();
  if (!(await simpleQuotaCollections(db))) throw new ServiceError("Quota collection cần collation simple và kiểu collection thường!", 409, "QUOTA_INDEX_MISMATCH");
  let tenantsVerified = 0;
  const tenants = db.collection("quota_requests").aggregate([
    { $project: { tenantId: 1 } }, { $unionWith: { coll: "daily_usage", pipeline: [{ $project: { tenantId: 1 } }] } },
    { $group: { _id: "$tenantId" } }, { $sort: { _id: 1 } }
  ], { allowDiskUse: true });
  for await (const row of tenants) {
    if (!(row._id instanceof mongoose.Types.ObjectId)) throw new ServiceError("Định danh tenant cần đối soát!", 503, "QUOTA_HISTORY_INCOMPLETE");
    await verifyQuotaHistory(row._id.toHexString(), now, undefined, db); tenantsVerified++;
  }
  const duplicates = await db.collection("quota_requests").aggregate([
    { $group: { _id: { tenantId: "$tenantId", requestId: { $toLower: "$requestId" } }, count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } }, { $limit: 1 }
  ]).toArray();
  if (duplicates.length) throw new ServiceError("Có requestId trùng sau chuẩn hóa; cần đối soát!", 409, "IDEMPOTENCY_CONFLICT");
  const duplicateCounters = await db.collection("chat_quota_daily").aggregate([
    { $group: { _id: { tenantId: "$tenantId", date: "$date", userId: "$userId" }, count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } }, { $limit: 1 }
  ]).toArray();
  if (duplicateCounters.length) throw new ServiceError("Bộ đếm ngày bị trùng identity!", 503, "QUOTA_HISTORY_INCOMPLETE");
  const duplicateUtcCounters = await db.collection("daily_usage").aggregate([
    { $group: { _id: { tenantId: "$tenantId", date: "$date" }, count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } }, { $limit: 1 }
  ]).toArray();
  if (duplicateUtcCounters.length) throw new ServiceError("Bộ đếm UTC bị trùng identity!", 503, "QUOTA_HISTORY_INCOMPLETE");
  const day = quotaDay(now);
  for await (const counter of db.collection("chat_quota_daily").find({ date: day.date })) {
    if (!(counter.tenantId instanceof mongoose.Types.ObjectId) || !Object.hasOwn(counter, "userId") ||
        (counter.userId !== null && !(counter.userId instanceof mongoose.Types.ObjectId)) ||
        !Number.isSafeInteger(counter.chatCount) || counter.chatCount < 0)
      throw new ServiceError("Bộ đếm ngày không hợp lệ!", 503, "QUOTA_HISTORY_INCOMPLETE");
    const expected = await db.collection("quota_requests").countDocuments({ tenantId: counter.tenantId,
      createdAt: { $gte: day.start, $lt: day.end }, ...(counter.userId === null ? {} : { userId: counter.userId }) });
    if (expected !== counter.chatCount) throw new ServiceError("Bộ đếm ngày không khớp receipt!", 503, "QUOTA_HISTORY_INCOMPLETE");
  }
  let requestIndexes = await indexes(db, "quota_requests"), dailyIndexes = await indexes(db, "chat_quota_daily"), utcIndexes = await indexes(db, "daily_usage");
  const retention = requestIndexes.filter(index => JSON.stringify(index.key) === JSON.stringify({ createdAt: 1 }));
  if (hasUnexpectedReceiptTTL(requestIndexes))
    throw new ServiceError("TTL hiện có không đúng; không tự sửa index dữ liệu thật!", 409, "QUOTA_INDEX_MISMATCH");
  const requestIdentity = requestIndexes.filter(index => JSON.stringify(index.key) === JSON.stringify({ tenantId: 1, requestId: 1 }));
  const dailyIdentity = dailyIndexes.filter(index => JSON.stringify(index.key) === JSON.stringify({ tenantId: 1, date: 1, userId: 1 }));
  const utcIdentity = utcIndexes.filter(index => JSON.stringify(index.key) === JSON.stringify({ tenantId: 1, date: 1 }));
  const history = requestIndexes.filter(index => JSON.stringify(index.key) === JSON.stringify({ tenantId: 1, createdAt: 1, userId: 1 }));
  if (requestIdentity.some(index => !isRequestIdentityIndex(index)) || dailyIdentity.some(index => !isDailyIdentityIndex(index)) || utcIdentity.some(index => !isUtcIdentityIndex(index)))
    throw new ServiceError("Unique index hiện có cần đối soát!", 409, "QUOTA_INDEX_MISMATCH");
  if (history.some(index => index.unique || index.sparse || index.hidden || index.partialFilterExpression || (index.collation && index.collation.locale !== "simple")))
    throw new ServiceError("History index hiện có cần đối soát!", 409, "QUOTA_INDEX_MISMATCH");
  if (options.apply) {
    await db.collection("quota_requests").updateMany({}, [{ $set: { requestId: { $toLower: "$requestId" } } }]);
    if (!requestIdentity.some(isRequestIdentityIndex)) await db.collection("quota_requests").createIndex({ tenantId: 1, requestId: 1 }, { unique: true });
    if (!history.length) await db.collection("quota_requests").createIndex({ tenantId: 1, createdAt: 1, userId: 1 }, { name: "quota_receipts_history" });
    if (!dailyIdentity.some(isDailyIdentityIndex)) await db.collection("chat_quota_daily").createIndex({ tenantId: 1, date: 1, userId: 1 }, { unique: true, name: "chat_quota_daily_identity" });
    if (!utcIdentity.some(isUtcIdentityIndex)) await db.collection("daily_usage").createIndex({ tenantId: 1, date: 1 }, { unique: true, name: "quota_utc_daily_identity" });
    // Destructive expiry is the final DDL step, after history and uniqueness have been verified.
    if (!retention.some(isRetentionIndex)) await db.collection("quota_requests").createIndex({ createdAt: 1 }, { name: QUOTA_RETENTION_INDEX, expireAfterSeconds: QUOTA_RECEIPT_RETENTION_SECONDS });
    await db.collection("quota_policy_migrations").updateOne({ _id: QUOTA_MIGRATION_ID as any }, { $set: {
      policyVersion: 1, timezone: CHAT_QUOTA_TIMEZONE, canonicalRequestIds: true, writersStopped: true, verifiedAt: now
    } }, { upsert: true });
    requestIndexes = await indexes(db, "quota_requests"); dailyIndexes = await indexes(db, "chat_quota_daily"); utcIndexes = await indexes(db, "daily_usage");
  }
  const marker = await db.collection("quota_policy_migrations").findOne({ _id: QUOTA_MIGRATION_ID as any, policyVersion: 1,
    timezone: CHAT_QUOTA_TIMEZONE, canonicalRequestIds: true, writersStopped: true });
  return { applied: Boolean(options.apply), ready: Boolean(marker) && requestIndexes.some(isRetentionIndex) &&
    requestIndexes.some(isRequestIdentityIndex) && dailyIndexes.some(isDailyIdentityIndex) && utcIndexes.some(isUtcIdentityIndex), tenantsVerified,
    timezone: CHAT_QUOTA_TIMEZONE, retentionSeconds: QUOTA_RECEIPT_RETENTION_SECONDS };
}
