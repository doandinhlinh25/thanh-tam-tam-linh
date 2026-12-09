import mongoose from "mongoose";

/** Separate store keeps management references unusable by the Chat v1 contract. */
const schema = new mongoose.Schema({
  referenceHash: { type: String, required: true, unique: true, select: false },
  issuerBinding: { type: String, required: true, select: false },
  binding: { type: mongoose.Schema.Types.Mixed, required: true, select: false },
  tenantId: { type: String, required: true },
  purpose: { type: String, enum: ["reporting:read"], required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
  revokedAt: { type: Date, default: null }
}, { timestamps: true });
export default mongoose.model("ManagementActor", schema, "management_actors");
