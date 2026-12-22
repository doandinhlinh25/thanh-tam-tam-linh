import mongoose from "mongoose";

const dailySchema = new mongoose.Schema({
  tenantId: { type: mongoose.Schema.Types.ObjectId, required: true },
  date: { type: String, required: true },
  chatCount: { type: Number, default: 0 }
}, { autoIndex: false });
dailySchema.index({ tenantId: 1, date: 1 }, { unique: true });

const requestSchema = new mongoose.Schema(
  {
    tenantId: { type: mongoose.Schema.Types.ObjectId, required: true },
    courseId: { type: mongoose.Schema.Types.ObjectId, required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, required: true },
    requestId: { type: String, required: true },
    date: { type: String, required: true },
    policyVersion: { type: Number, enum: [1] },
    result: { type: mongoose.Schema.Types.Mixed }
  },
  { timestamps: true, autoIndex: false }
);
requestSchema.index({ tenantId: 1, requestId: 1 }, { unique: true });
requestSchema.index({ tenantId: 1, createdAt: 1, userId: 1 }, { name: "quota_receipts_history" });

const chatDailySchema = new mongoose.Schema({
  tenantId: { type: mongoose.Schema.Types.ObjectId, required: true },
  date: { type: String, required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, default: null },
  chatCount: { type: Number, required: true, min: 0 }
}, { autoIndex: false });
chatDailySchema.index({ tenantId: 1, date: 1, userId: 1 }, { unique: true, name: "chat_quota_daily_identity" });

export const DailyUsage = mongoose.model("DailyUsage", dailySchema, "daily_usage");
export const QuotaRequest = mongoose.model("QuotaRequest", requestSchema, "quota_requests");
export const ChatDailyUsage = mongoose.model("ChatDailyUsage", chatDailySchema, "chat_quota_daily");
