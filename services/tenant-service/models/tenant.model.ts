import mongoose, { Schema, Document } from "mongoose";
import { planQuota, TenantQuota } from "../configs/quota-policy.config";

export interface ITenant extends Document {
  revision: number;
  name: string;
  code: string;
  domain?: string;
  description?: string;
  logo?: string;
  status: "active" | "inactive" | "suspended";
  plan: "free" | "pro" | "enterprise";
  quota: {
    maxUsers: number;
    maxStorageMB: number;
    maxCourses: number;
    maxDailyChats: number;
    maxDailyChatsPerUser: number;
  };
  quotaPolicyVersion?: number;
  quotaOverrides?: Partial<TenantQuota>;
  createdBy?: mongoose.Types.ObjectId;
  search?: string;
  deleted: boolean;
  deletedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const tenantSchema = new Schema<ITenant>(
  {
    revision: { type: Number, default: 0 },
    name: {
      type: String,
      required: true,
      trim: true
    },
    code: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true
    },
    domain: {
      type: String,
      trim: true,
      default: null
    },
    description: {
      type: String,
      default: ""
    },
    logo: {
      type: String,
      default: null
    },
    status: {
      type: String,
      enum: ["active", "inactive", "suspended"],
      default: "active"
    },
    plan: {
      type: String,
      enum: ["free", "pro", "enterprise"],
      default: "free"
    },
    quota: {
      maxUsers: {
        type: Number,
        default: function(this: ITenant) { return planQuota(this.plan).maxUsers; },
        min: 0
      },
      maxStorageMB: {
        type: Number,
        default: function(this: ITenant) { return planQuota(this.plan).maxStorageMB; },
        min: 0
      },
      maxCourses: {
        type: Number,
        default: function(this: ITenant) { return planQuota(this.plan).maxCourses; },
        min: 0
      },
      maxDailyChats: {
        type: Number,
        default: function(this: ITenant) { return planQuota(this.plan).maxDailyChats; },
        min: 0
      },
      maxDailyChatsPerUser: {
        type: Number,
        default: function(this: ITenant) { return planQuota(this.plan).maxDailyChatsPerUser; },
        min: 0
      }
    },
    quotaPolicyVersion: { type: Number, enum: [1] },
    quotaOverrides: { type: new Schema({
      maxUsers: Number, maxCourses: Number, maxStorageMB: Number,
      maxDailyChats: Number, maxDailyChatsPerUser: Number
    }, { _id: false }), default: undefined },
    createdBy: {
      type: Schema.Types.ObjectId,
      default: null
    },
    search: {
      type: String,
      default: ""
    },
    deleted: {
      type: Boolean,
      default: false
    },
    deletedAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true
  }
);

tenantSchema.index({ code: 1, deleted: 1 });
tenantSchema.index({ search: "text" });

const Tenant = mongoose.model<ITenant>("Tenant", tenantSchema, "tenants");

export default Tenant;
