import mongoose from "mongoose";
import { ServiceError } from "./error.helper";
import { QUOTA_RECEIPT_RETENTION_SECONDS } from "./quota-period.helper";

export const QUOTA_RETENTION_INDEX = "quota_requests_retention_7d";
export const QUOTA_MIGRATION_ID = "tenant-chat-quota-v1";
const sameKey = (actual: unknown, expected: Record<string, number>) => JSON.stringify(actual) === JSON.stringify(expected);
const fullIndex = (index: any) => !index.partialFilterExpression && !index.sparse && !index.hidden &&
  (!index.collation || index.collation.locale === "simple");
export const isRetentionIndex = (index: any) => sameKey(index.key, { createdAt: 1 }) &&
  index.expireAfterSeconds === QUOTA_RECEIPT_RETENTION_SECONDS && !index.unique && fullIndex(index);
export const isRequestIdentityIndex = (index: any) => sameKey(index.key, { tenantId: 1, requestId: 1 }) && index.unique === true && fullIndex(index);
export const isDailyIdentityIndex = (index: any) => sameKey(index.key, { tenantId: 1, date: 1, userId: 1 }) && index.unique === true && fullIndex(index);
export const isUtcIdentityIndex = (index: any) => sameKey(index.key, { tenantId: 1, date: 1 }) && index.unique === true && fullIndex(index);
export const hasUnexpectedReceiptTTL = (indexes: any[]) => indexes.some(index => Object.hasOwn(index, "expireAfterSeconds") && !isRetentionIndex(index));
export async function simpleQuotaCollections(db: NonNullable<typeof mongoose.connection.db>) {
  const collections = await db.listCollections({ name: { $in: ["quota_requests", "daily_usage", "chat_quota_daily", "quota_policy_migrations"] } }, { nameOnly: false }).toArray();
  return collections.every(collection => collection.type === "collection" && !collection.options?.capped &&
    !collection.options?.timeseries && (!collection.options?.collation || collection.options.collation.locale === "simple"));
}

/** Validate actual keys/options; TTL creation belongs to the explicit migration, never startup. */
export async function assertQuotaIndexesReady() {
  try {
    // Native metadata reads deliberately do not use the caller's transaction session.
    const db = mongoose.connection.db!;
    const requests = await db.collection("quota_requests").listIndexes().toArray();
    const daily = await db.collection("chat_quota_daily").listIndexes().toArray();
    const utc = await db.collection("daily_usage").listIndexes().toArray();
    const marker = await db.collection("quota_policy_migrations").findOne({ _id: QUOTA_MIGRATION_ID as any,
      policyVersion: 1, timezone: "Asia/Ho_Chi_Minh", canonicalRequestIds: true, writersStopped: true });
    if (marker && !hasUnexpectedReceiptTTL(requests) && await simpleQuotaCollections(db) &&
        requests.some(isRetentionIndex) && requests.some(isRequestIdentityIndex) && daily.some(isDailyIdentityIndex) && utc.some(isUtcIdentityIndex)) return;
  } catch { /* Missing namespace, failed inspection and wrong options all fail closed. */ }
  throw new ServiceError("Cần hoàn tất migration quota trước khi bật consume v1!", 503, "QUOTA_MIGRATION_REQUIRED");
}
