import { Router } from "express";
import { verifyService, verifyContextCsrf, verifyOrigin, verifyCsrf } from "../middlewares/security.middleware";
import { verifyToken } from "../middlewares/admin/auth.middleware";
import * as internalController from "../controllers/internal.controller";
import * as internalValidate from "../validates/internal.validate";
import { notificationInternalRouter } from "./notification.route";

const router = Router();
router.use(notificationInternalRouter);
router.post(
  "/authorization/gateway-document-upload",
  verifyService("GATEWAY_TENANT_TOKEN"),
  verifyOrigin,
  verifyToken,
  verifyCsrf,
  internalValidate.gatewayUploadAuthorization,
  internalController.authorizeGatewayUpload
);
router.post(
  "/authorization/personal-documents",
  verifyService("DOCUMENT_SERVICE_TOKEN"),
  verifyToken,
  internalValidate.personalDocumentContext,
  verifyContextCsrf,
  internalController.personalDocumentContext
);
router.post(
  "/authorization/context",
  verifyService("CHAT_SERVICE_TOKEN"),
  verifyToken,
  internalValidate.authorizationContext,
  verifyContextCsrf,
  internalController.authorizationContext
);
// Credential Document không được gọi API quota hoặc giả mạo danh tính người dùng.
router.post(
  "/authorization/course",
  verifyService("DOCUMENT_SERVICE_TOKEN"),
  verifyToken,
  internalValidate.courseAuthorization,
  internalController.authorizeUpload
);
router.post(
  "/authorization/check",
  verifyService("CHAT_SERVICE_TOKEN"),
  verifyToken,
  internalValidate.checkAuthorization,
  internalController.checkAuthorization
);
router.post(
  "/quota/chat/consume",
  (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); },
  verifyService("CHAT_SERVICE_TOKEN"),
  verifyToken,
  internalValidate.consumeQuota,
  internalController.consumeChatQuota
);
export default router;
