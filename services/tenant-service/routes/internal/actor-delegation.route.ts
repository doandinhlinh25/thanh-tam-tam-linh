import { Router } from "express";
import { authorizeDelegatedCourse } from "../../controllers/internal/actor-delegation.controller";
import { validateDelegatedCourse } from "../../dto/request/actor-delegation.request";
import {
  verifyDelegationConsumer,
  delegationErrorResponse
} from "../../helpers/actor-delegation.helper";
import { ActorDelegationError } from "../../exceptions/actor-delegation.exception";

const router = Router();
router.post(
  "/authorization/actor-delegation",
  verifyDelegationConsumer,
  validateDelegatedCourse,
  authorizeDelegatedCourse
);
router.all("/authorization/actor-delegation", (_req, res, next) => {
  res.setHeader("Allow", "POST");
  next(new ActorDelegationError("METHOD_NOT_ALLOWED", "Phương thức không được hỗ trợ!", 405));
});
router.use(delegationErrorResponse);
export default router;
