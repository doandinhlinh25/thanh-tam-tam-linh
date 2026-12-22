import { Router } from "express";
import Joi from "joi";
import mongoose from "mongoose";
import { verifyService, verifyContextCsrf } from "../middlewares/security.middleware";
import { verifyToken } from "../middlewares/admin/auth.middleware";
import { AccountRequest } from "../interfaces/request.interface";
import Tenant from "../models/tenant.model";
import TenantMembership from "../models/tenant-membership.model";
import TenantInvitation from "../models/tenant-invitation.model";
import { CourseService } from "../services/course.service";
import { ServiceError } from "../helpers/error.helper";

const objectId = Joi.string().pattern(/^[a-f0-9]{24}$/).required();
const COURSE_DELETED = "document.deleted";
const resource = Joi.object({
  id: Joi.string().pattern(/^[a-f0-9]{64}$/).required(),
  kind: Joi.string().valid("document.completed", "document.failed", COURSE_DELETED, "tenant.invitation").required(),
  tenantId: objectId, courseId: Joi.string().pattern(/^[a-f0-9]{24}$/).allow(null).required(),
  resourceId: Joi.string().pattern(/^[A-Za-z0-9_:-]{1,128}$/).required()
}).unknown(false);
const contextSchema = Joi.object({ resources: Joi.array().items(resource).max(50).required() }).unknown(false);

/** Notification-only authority and outbox feed; no browser/public gateway exposure. */
export const notificationInternalRouter = Router();
notificationInternalRouter.use("/notifications", verifyService("NOTIFICATION_SERVICE_TOKEN"));
notificationInternalRouter.post("/notifications/context", verifyToken, verifyContextCsrf, async (req: AccountRequest, res) => {
  const { error, value } = contextSchema.validate(req.body, { convert: false });
  if (error) throw new ServiceError("Context thông báo không hợp lệ", 400, "VALIDATION_FAILED");
  const allowedIds: string[] = [];
  for (const item of value.resources) {
    const tenant = await Tenant.exists({ _id: item.tenantId, status: "active", deleted: false });
    if (!tenant || (item.kind === COURSE_DELETED && item.courseId === null)) continue;
    if (item.kind === "tenant.invitation") {
      if (!/^[a-f0-9]{24}$/.test(item.resourceId)) continue;
      if (await TenantInvitation.exists({ _id: item.resourceId, tenantId: item.tenantId, recipientUserId: req.adminId, status: "pending", expiresAt: { $gt: new Date() } })) allowedIds.push(item.id);
    } else if (item.courseId !== null) {
      if (await CourseService.canAccessCourse(item.tenantId, item.courseId, req.adminId!, "course:read")) allowedIds.push(item.id);
    } else if (await TenantMembership.exists({ tenantId: item.tenantId, userId: req.adminId, status: "active", deleted: false })) {
      allowedIds.push(item.id);
    }
  }
  res.json({ code: "success", data: { userId: req.adminId, csrfVerified: res.locals.csrfVerified === true, allowedIds } });
});
notificationInternalRouter.post("/notifications/pending", async (req, res) => {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body) || Object.keys(req.body).length) throw new ServiceError("Request không hợp lệ", 400, "VALIDATION_FAILED");
  const rows = process.env.NOTIFICATION_EVENTS_ENABLED === "true" ? await mongoose.connection.collection("notification_outbox").find({ sent: false }).sort({ createdAt: 1, _id: 1 }).limit(10).maxTimeMS(2500).toArray() : [];
  res.json({ code: "success", data: { items: rows.map((row) => row.event) } });
});
notificationInternalRouter.post("/notifications/ack", async (req, res) => {
  const { error } = Joi.object({ id: Joi.string().pattern(/^invitation:[a-f0-9]{24}$/).required() }).unknown(false).validate(req.body, { convert: false });
  if (error) throw new ServiceError("Ack không hợp lệ", 400, "VALIDATION_FAILED");
  await mongoose.connection.collection("notification_outbox").updateOne({ _id: req.body.id, sent: false }, { $set: { sent: true, sentAt: new Date() } });
  res.json({ code: "success", data: { accepted: true } });
});
