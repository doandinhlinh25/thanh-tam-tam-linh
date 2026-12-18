import { Router } from "express";
import Joi from "joi";
import Tenant from "../models/tenant.model";
import Membership from "../models/tenant-membership.model";
import { verifyService } from "../middlewares/security.middleware";
import { AuthClient } from "../helpers/auth.helper";
import { ServiceError, errorResponse } from "../helpers/error.helper";
import { effectiveQuota } from "../configs/quota-policy.config";

const router = Router();
const selector = Joi.object({ tenantId: Joi.string().pattern(/^[a-f0-9]{24}$/).required() }).required();

// Policy only: Document owns usage and byte reservations; no shared database access.
router.post("/internal/storage/policy", verifyService("DOCUMENT_SERVICE_TOKEN"), async (req, res) => {
  try {
    const { value, error } = selector.validate(req.body, { convert: false });
    if (error) throw new ServiceError("Tenant không hợp lệ!", 400, "VALIDATION_FAILED");
    const tenant = await Tenant.findOne({ _id: value.tenantId, deleted: false, status: "active" }).lean();
    if (!tenant) throw new ServiceError("Tenant không khả dụng!", 403, "TENANT_ACCESS_DENIED");
    const maxStorageMB = effectiveQuota(tenant).maxStorageMB;
    if (!Number.isSafeInteger(maxStorageMB) || maxStorageMB < 0 || !Number.isSafeInteger(maxStorageMB * 1048576))
      throw new ServiceError("Hạn mức chưa hợp lệ!", 503, "DEPENDENCY_UNAVAILABLE");
    res.set("Cache-Control", "no-store").json({ code: "success", data: { tenantId: value.tenantId, limitBytes: maxStorageMB * 1048576 } });
  } catch (error) { errorResponse(res, error); }
});

router.post("/internal/storage/authorize", verifyService("DOCUMENT_SERVICE_TOKEN"), async (req, res) => {
  try {
    const { value, error } = selector.validate(req.body, { convert: false });
    if (error) throw new ServiceError("Tenant không hợp lệ!", 400, "VALIDATION_FAILED");
    const actor = await AuthClient.getIdentity(req.get("cookie") || "");
    const [tenant, member] = await Promise.all([
      Tenant.exists({ _id: value.tenantId, deleted: false, status: "active" }),
      Membership.findOne({ tenantId: value.tenantId, userId: actor.id, deleted: false, status: "active" }).lean()
    ]);
    if (!tenant || !member || !["tenant_owner", "tenant_admin"].includes(member.role))
      throw new ServiceError("Không có quyền xem dung lượng tenant!", 403, "ACCESS_DENIED");
    res.set("Cache-Control", "no-store").json({ code: "success", data: { tenantId: value.tenantId, actorId: actor.id, role: member.role } });
  } catch (error) { errorResponse(res, error); }
});
export default router;
