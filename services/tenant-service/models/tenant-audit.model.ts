import mongoose from "mongoose";
import { activityActions } from "../configs/activity.config";

const schema = new mongoose.Schema(
  {
    tenantId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, required: true },
    action: { type: String, required: true, enum: activityActions },
    version: { type: Number, enum: [1, 2], default: 1 },
    courseId: { type: mongoose.Schema.Types.ObjectId, default: null },
    resourceType: { type: String, enum: ["tenant", "course", "member", "invitation"], default: null },
    resourceId: { type: mongoose.Schema.Types.ObjectId, default: null },
    targetUserId: { type: mongoose.Schema.Types.ObjectId, default: null }
  },
  { timestamps: true }
);
schema.index({ tenantId: 1, createdAt: -1, _id: -1 }, { name: "activity_tenant_time", collation: { locale: "simple" } });
schema.index({ tenantId: 1, userId: 1, createdAt: -1, _id: -1 }, { name: "activity_actor_time", collation: { locale: "simple" } });
schema.index({ tenantId: 1, courseId: 1, createdAt: -1, _id: -1 }, { name: "activity_course_time", collation: { locale: "simple" } });

// Audit chỉ lưu metadata; không ghi token, email hoặc nội dung tài liệu.
const TenantAudit = mongoose.model("TenantAudit", schema, "tenant_audit_logs");
export default TenantAudit;
