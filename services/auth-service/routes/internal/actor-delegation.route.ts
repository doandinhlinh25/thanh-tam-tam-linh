import { Router } from "express";
import * as controller from "../../controllers/internal/actor-delegation.controller";
import {
  delegationSchemas,
  validateDelegation,
  validateDelegationReference
} from "../../dto/request/actor-delegation.request";
import {
  verifyDelegationService,
  delegationErrorResponse
} from "../../helpers/actor-delegation.helper";
import { ActorDelegationError } from "../../exceptions/actor-delegation.exception";

const router = Router();
router.post(
  "/",
  verifyDelegationService("CHAT_SERVICE_TOKEN"),
  validateDelegation(delegationSchemas.issue),
  controller.issueDelegation
);
router.post(
  "/introspect",
  verifyDelegationService("AUTH_TENANT_TOKEN"),
  validateDelegationReference,
  validateDelegation(delegationSchemas.introspect),
  controller.introspectDelegation
);
router.post(
  "/revoke",
  verifyDelegationService("CHAT_SERVICE_TOKEN"),
  validateDelegationReference,
  validateDelegation(delegationSchemas.revoke),
  controller.revokeDelegation
);
router.use((_req, _res, next) =>
  next(new ActorDelegationError("RESOURCE_NOT_FOUND", "Không tìm thấy đường dẫn!", 404))
);
router.use(delegationErrorResponse);
export default router;
