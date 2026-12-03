import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { ACTOR_DELEGATION } from "../../configs/actor-delegation.config";
import { ActorDelegationError } from "../../exceptions/actor-delegation.exception";

/** Selectors are not authorization evidence; trusted actor is resolved by Auth reference only. */
export interface DelegatedCourseRequest {
  tenantId: string;
  courseId: string;
  action: "chat:ask";
}

const id = Joi.string().hex().length(24).lowercase().required();
const schema = Joi.object({
  tenantId: id,
  courseId: id,
  action: Joi.string().valid(ACTOR_DELEGATION.action).required()
}).required();

/** Reject unknown identity/action/audience fields and require a dedicated opaque-reference header. */
export const validateDelegatedCourse = (req: Request, _res: Response, next: NextFunction) => {
  if (!ACTOR_DELEGATION.referencePattern.test(req.get(ACTOR_DELEGATION.referenceHeader) || "")) {
    return next(
      new ActorDelegationError("VALIDATION_FAILED", "Thiếu Actor Delegation hợp lệ!", 400, {
        actorDelegation: "Cần opaque reference ad1 hợp lệ!"
      })
    );
  }
  const { error, value } = schema.validate(req.body, { abortEarly: false, allowUnknown: false });
  if (error)
    return next(
      new ActorDelegationError(
        "VALIDATION_FAILED",
        "Dữ liệu không hợp lệ!",
        400,
        Object.fromEntries(
          error.details.map((detail) => [detail.path.join(".") || "body", "Giá trị không hợp lệ!"])
        )
      )
    );
  req.body = value;
  next();
};
