import { Router } from "express";
import Joi from "joi";
import { verifyService } from "../../middlewares/security.middleware";
import { ManagementActorService } from "../../services/management-actor.service";
import { errorResponse, ServiceError } from "../../helpers/error.helper";
import { compareSecret } from "../../helpers/token.helper";

const router = Router();
const tenant = Joi.string().hex().length(24).lowercase().required();
const reference = Joi.string().pattern(/^ad1_[A-Za-z0-9_-]{43}$/).required();
router.use((_req, res, next) => {
  if (process.env.MANAGEMENT_ACTOR_ENABLED !== "true") {
    res.status(403).json({ code: "error", reasonCode: "FEATURE_DISABLED", message: "Chức năng đang đóng!" });
    return;
  }
  next();
});
router.post("/issue", verifyService("AUTH_TENANT_TOKEN"), async (req, res) => {
  try {
    const { value, error } = Joi.object({ tenantId: tenant }).required().validate(req.body);
    if (error) throw new ServiceError("Scope không hợp lệ!", 400, "VALIDATION_FAILED");
    const matches = (req.get("cookie") || "").split(";").map((item) => item.trim()).filter((item) => item.startsWith("tokenAdmin="));
    if (matches.length !== 1) throw new ServiceError("Phiên không hợp lệ!", 401, "SESSION_INVALID");
    res.json({ code: "success", data: await ManagementActorService.issue(matches[0].slice(11), value.tenantId) });
  } catch (error) { errorResponse(res, error); }
});
router.post("/introspect", async (req, res) => {
  try {
    const allowed = ["AUTH_TENANT_TOKEN", "CHAT_REPORTING_TOKEN", "DOCUMENT_REPORTING_TOKEN"].some((name) => {
      const key = process.env[name];
      return key && key.length >= 32 && compareSecret(req.get("authorization") || "", "Bearer " + key);
    });
    if (!allowed) throw new ServiceError("Service chưa xác thực!", 401, "SERVICE_CREDENTIAL_INVALID");
    const { value, error } = Joi.object({ tenantId: tenant, actorDelegation: reference }).required().validate(req.body);
    if (error) throw new ServiceError("Scope không hợp lệ!", 400, "VALIDATION_FAILED");
    res.json({ code: "success", data: await ManagementActorService.introspect(value.actorDelegation, value.tenantId) });
  } catch (error) { errorResponse(res, error); }
});
router.post("/revoke", verifyService("AUTH_TENANT_TOKEN"), async (req, res) => {
  try {
    const { value, error } = Joi.object({ actorDelegation: reference }).required().validate(req.body);
    if (error) throw new ServiceError("Reference không hợp lệ!", 400);
    await ManagementActorService.revoke(value.actorDelegation);
    res.json({ code: "success" });
  } catch (error) { errorResponse(res, error); }
});
export default router;
