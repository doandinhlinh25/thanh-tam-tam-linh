import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { ACTOR_DELEGATION } from "../../configs/actor-delegation.config";
import { ActorDelegationError } from "../../exceptions/actor-delegation.exception";

const id = Joi.string().hex().length(24).lowercase().required();
const scope = {
  tenantId: id,
  courseId: id,
  action: Joi.string().valid(ACTOR_DELEGATION.action).required()
};

/** Exact scope; caller-supplied actor/user/role/audience/TTL fields cannot affect issuance. */
export interface DelegationScope {
  tenantId: string;
  courseId: string;
  action: "chat:ask";
}

/** Strict schemas reject user IDs and future unsupported actions instead of silently trusting them. */
export const delegationSchemas = {
  issue: Joi.object(scope).required(),
  introspect: Joi.object({
    ...scope,
    audience: Joi.string()
      .valid(...ACTOR_DELEGATION.audiences)
      .required()
  }).required(),
  revoke: Joi.object({}).default({})
};

/** @returns Body validation middleware using the shared failure contract. */
export const validateDelegation =
  (schema: Joi.ObjectSchema) => (req: Request, _res: Response, next: NextFunction) => {
    const { value, error } = schema.validate(req.body, { abortEarly: false, allowUnknown: false });
    if (error)
      return next(
        new ActorDelegationError(
          "VALIDATION_FAILED",
          "Dữ liệu không hợp lệ!",
          400,
          Object.fromEntries(
            error.details.map((detail) => [
              detail.path.join(".") || "body",
              "Giá trị không hợp lệ!"
            ])
          )
        )
      );
    req.body = value;
    next();
  };

/** Require the opaque reference in a dedicated header, never in Authorization or a cookie. */
export const validateDelegationReference = (req: Request, _res: Response, next: NextFunction) => {
  if (!ACTOR_DELEGATION.referencePattern.test(req.get(ACTOR_DELEGATION.referenceHeader) || "")) {
    return next(
      new ActorDelegationError("VALIDATION_FAILED", "Thiếu Actor Delegation hợp lệ!", 400, {
        actorDelegation: "Cần opaque reference ad1 hợp lệ!"
      })
    );
  }
  next();
};
