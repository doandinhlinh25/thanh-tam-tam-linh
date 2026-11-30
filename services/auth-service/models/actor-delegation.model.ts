import mongoose from "mongoose";

// These claims are copied only after jwt.verify + getIdentity at issuance; never from a request DTO.
const bindingSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    email: { type: String, required: true },
    isSuperAdmin: { type: Boolean, required: true },
    authVersion: { type: Number, required: true },
    jti: { type: String, required: true },
    exp: { type: Number, required: true },
    superAdminConfigHash: String
  },
  { _id: false }
);

const schema = new mongoose.Schema(
  {
    referenceHash: { type: String, required: true, unique: true, select: false },
    issuerKeyBinding: { type: String, required: true, select: false },
    actorId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    binding: { type: bindingSchema, required: true, select: false },
    tenantId: { type: mongoose.Schema.Types.ObjectId, required: true },
    courseId: { type: mongoose.Schema.Types.ObjectId, required: true },
    action: { type: String, enum: ["chat:ask"], required: true },
    audiences: { type: [String], enum: ["retrieval", "document"], required: true },
    expiresAt: { type: Date, required: true, expires: 0 },
    revokedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

const ActorDelegation = mongoose.model("ActorDelegation", schema, "actor_delegations");
export default ActorDelegation;
