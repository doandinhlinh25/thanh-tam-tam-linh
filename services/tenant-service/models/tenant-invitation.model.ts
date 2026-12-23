import mongoose, { Schema, Document } from "mongoose";
import { TenantRole } from "./tenant-membership.model";

export type InvitationStatus = "pending" | "accepted" | "rejected" | "expired" | "revoked";

export interface ITenantInvitation extends Document {
  recipientUserId?: mongoose.Types.ObjectId;
  tenantId: mongoose.Types.ObjectId;
  email: string;
  role: TenantRole;
  tokenHash: string;
  invitedBy?: mongoose.Types.ObjectId;
  status: InvitationStatus;
  expiresAt: Date;
  acceptedAt?: Date;
  acceptedBy?: mongoose.Types.ObjectId;
  platformIssued?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const tenantInvitationSchema = new Schema<ITenantInvitation>(
  {
    recipientUserId: { type: Schema.Types.ObjectId, default: null },
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
      index: true
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true
    },
    role: {
      type: String,
      enum: ["tenant_owner", "tenant_admin", "lecturer", "student"],
      required: true,
      default: "student"
    },
    tokenHash: {
      type: String,
      required: true,
      unique: true,
      select: false
    },
    invitedBy: {
      type: Schema.Types.ObjectId,
      default: null
    },
    status: {
      type: String,
      enum: ["pending", "accepted", "rejected", "expired", "revoked"],
      default: "pending"
    },
    expiresAt: {
      type: Date,
      required: true
    },
    acceptedAt: {
      type: Date,
      default: null
    },
    acceptedBy: {
      type: Schema.Types.ObjectId,
      default: null
    },
    // Owner invitation issued by a platform admin while creating the tenant (no inviting member).
    platformIssued: {
      type: Boolean,
      default: false
    }
  },
  {
    timestamps: true
  }
);

tenantInvitationSchema.index({ tenantId: 1, email: 1 });

const TenantInvitation = mongoose.model<ITenantInvitation>(
  "TenantInvitation",
  tenantInvitationSchema,
  "tenant_invitations"
);

export default TenantInvitation;
